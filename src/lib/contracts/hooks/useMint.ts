"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getConnection } from "wagmi/actions";
import {
  useWriteContract,
  usePublicClient,
  useConfig,
  useSwitchChain,
  useAccount,
  useReadContract,
} from "wagmi";
import {
  BaseError, erc20Abi, erc721Abi, isAddressEqual, parseAbiItem, parseEventLogs,
  verifyTypedData, zeroAddress, TransactionReceiptNotFoundError, WaitForTransactionReceiptTimeoutError,
  type Address, type Hash, type TransactionReceipt,
} from "viem";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts } from "@/lib/contracts/addresses";
import { createGuardedWrite, WalletRequestTimeoutError } from "@/lib/contracts/guardedWrite";
import { TARGET_CHAIN, TARGET_CHAIN_ID } from "@/lib/targetChain";
import { queueModelGeneration } from "@/lib/queueModelGeneration";
import { useMintStore, type PendingMintTransaction } from "@/store/useMintStore";
import { usePublicMintTerms } from "@/lib/contracts/hooks/usePublicMintTerms";
import type { TraitSet } from "@/types/nft";
import { MINT_ABI } from "@/lib/contracts/abis/MintAuthorization";
import { mintTypedData, traitsToOnchain, type MintAuthorization } from "@/lib/contracts/mintAuthorization";

const TRANSFER = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);
const LOG_RANGE = 1_900n;
type MintClient = NonNullable<ReturnType<typeof usePublicClient>>;
type MintResult = ReturnType<typeof confirmedMintFromReceipt>;
type Recovery =
  | { kind: "pending"; nextBlock?: string; canCancel?: boolean }
  | { kind: "approved" }
  | { kind: "minted"; mint: MintResult }
  | { kind: "failed"; message: string };

function confirmedMintFromReceipt(receipt: TransactionReceipt, card: Address, recipient: Address) {
  if (receipt.status === "reverted") {
    throw new Error("Mint transaction reverted on-chain. Please try again.");
  }
  const transfer = parseEventLogs({ abi: erc721Abi, eventName: "Transfer", logs: receipt.logs }).find(
    ({ address, args }) => isAddressEqual(address, card) && args.from === zeroAddress && isAddressEqual(args.to, recipient)
  );
  if (!transfer) {
    throw new Error(`Check transaction ${receipt.transactionHash} in your wallet before minting again.`);
  }
  return { tokenId: transfer.args.tokenId, hash: receipt.transactionHash };
}

function readAllowance(client: MintClient, usdc: Address, owner: Address, card: Address) {
  return client.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [owner, card] });
}

async function findMintReceipt(client: MintClient, hash: Hash, wait: boolean) {
  try {
    return wait
      ? await client.waitForTransactionReceipt({ hash, timeout: 3_500 })
      : await client.getTransactionReceipt({ hash });
  } catch (error) {
    if (error instanceof WaitForTransactionReceiptTimeoutError || error instanceof TransactionReceiptNotFoundError) {
      return null;
    }
    throw error;
  }
}

async function checkPendingMint(
  client: MintClient, card: Address, usdc: Address, pending: PendingMintTransaction,
): Promise<Recovery> {
  const { wallet, hash } = pending;
  if (pending.kind === "approval") {
    const amount = BigInt(pending.amount);
    if (await readAllowance(client, usdc, wallet, card) >= amount) return { kind: "approved" };
    if (hash && await findMintReceipt(client, hash, true)) {
      return await readAllowance(client, usdc, wallet, card) >= amount
        ? { kind: "approved" }
        : { kind: "failed", message: "The approval did not grant enough USDC allowance. You can try again." };
    }
    return { kind: "pending", canCancel: !hash };
  }

  const receipt = hash ? await findMintReceipt(client, hash, true) : null;
  if (receipt) {
    if (receipt.status === "reverted") {
      return { kind: "failed", message: "The mint reverted onchain. You can try again." };
    }
    let mint: MintResult;
    try {
      mint = confirmedMintFromReceipt(receipt, card, wallet);
    } catch {
      return { kind: "failed", message: "The confirmed transaction has no mint for this draft." };
    }
    const [uri, redeemed] = await Promise.all([
      client.readContract({
        address: card, abi: GUNPLA_CARD_ABI, functionName: "tokenURI", args: [mint.tokenId],
        blockNumber: receipt.blockNumber,
      }),
      client.readContract({
        address: card, abi: MINT_ABI, functionName: "redeemed", args: [pending.authorizationId],
        blockNumber: receipt.blockNumber,
      }),
    ]);
    if (uri !== pending.uri || !redeemed) {
      return { kind: "failed", message: "The confirmed transaction minted a different draft." };
    }
    return { kind: "minted", mint };
  }

  // The signed authorization is single-use. Once consumed, match the
  // recipient and signed metadata URI before accepting a hashless mint.
  const used = await client.readContract({
    address: card, abi: MINT_ABI, functionName: "redeemed", args: [pending.authorizationId],
  });
  if (!used) return { kind: "pending", canCancel: !hash };

  const head = await client.getBlockNumber({ cacheTime: 0 });
  const fromBlock = BigInt(pending.fromBlock);
  if (head < fromBlock) return { kind: "pending" };
  const toBlock = head - fromBlock >= LOG_RANGE ? fromBlock + LOG_RANGE - 1n : head;
  const logs = await client.getLogs({
    address: card, event: TRANSFER, args: { from: zeroAddress, to: wallet },
    fromBlock, toBlock, strict: true,
  });
  for (const log of logs) {
    const uri = await client.readContract({
      address: card, abi: GUNPLA_CARD_ABI, functionName: "tokenURI", args: [log.args.tokenId],
      blockNumber: log.blockNumber,
    });
    if (uri === pending.uri) {
      const confirmed = await findMintReceipt(client, log.transactionHash, false);
      if (!confirmed) return { kind: "pending" };
      const mint = confirmedMintFromReceipt(confirmed, card, wallet);
      if (mint.tokenId === log.args.tokenId) return { kind: "minted", mint };
    }
  }
  // Overlap the newest blocks in case the RPC has not indexed a log yet.
  const next = toBlock < head - 8n ? toBlock + 1n : toBlock - 8n;
  return { kind: "pending", nextBlock: next > fromBlock ? next.toString() : undefined };
}

function submissionIsUncertain(error: unknown) {
  if (error instanceof WalletRequestTimeoutError) return true;
  const isTransportError = (cause: unknown) =>
    cause instanceof Error && ["TimeoutError", "HttpRequestError", "WebSocketRequestError"].includes(cause.name);
  return isTransportError(error) ||
    (error instanceof BaseError && isTransportError(error.walk(isTransportError)));
}

// Streme's stGNRM receipt token (Base mainnet) — mirrors the STGNRM constant
// checked on-chain by GunplaCard.mintCardAutoVip.
const STGNRM_ADDRESS = "0x7EFDd2724910eD0e0614FA0c084eABD30c644C1D" as const;

export function useMint() {
  const [activity, setActivity] = useState<"idle" | "switching" | "approving" | "minting">("idle");
  const busy = useRef(false);
  const pending = useMintStore((state) => state.pendingMintTransaction);
  const metadataUri = useMintStore((state) => state.metadataUri);
  const authorizationId = useMintStore((state) => state.authorization?.id);
  const setError = useMintStore((state) => state.setError);
  const config = useConfig();
  const { mutateAsync: switchChain } = useSwitchChain();
  const chainId = TARGET_CHAIN_ID;
  const publicClient = usePublicClient({ chainId });
  const { writeContractAsync } = useWriteContract();

  let contracts: ReturnType<typeof getContracts> | null = null;
  try {
    contracts = getContracts(chainId);
  } catch {
    // unsupported chain — contracts will be null
  }

  const account = useAccount();
  const guardedWrite = createGuardedWrite(account, chainId, writeContractAsync);
  const card = contracts?.gunplaCard;
  const { mintPrice, currentPhase, publicTermsError, offerActive } = usePublicMintTerms(chainId);

  const { data: usdcAddress, isError: usdcError } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "usdc",
  });

  const { data: wlMintCount } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "whitelistMintCount",
    args: account.address ? [account.address] : undefined,
  });

  const { data: mintCap } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "whitelistMintCap",
  });

  const { data: vipPrice, isError: vipPriceError } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "tierPrice",
    args: [1],
    query: { refetchInterval: 30_000 },
  });

  const { data: wlPrice, isError: wlPriceError } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "tierPrice",
    args: [2],
    query: { refetchInterval: 30_000 },
  });

  const { data: ownedCardCount } = useReadContract({
    address: card,
    abi: GUNPLA_CARD_ABI,
    chainId,
    functionName: "balanceOf",
    args: account.address ? [account.address] : undefined,
    query: { enabled: !!contracts && !!account.address },
  });

  // Only meaningful on Base mainnet — stGNRM doesn't exist on Sepolia, and
  // mintCardAutoVip has only been deployed to the mainnet proxy.
  const { data: stgnrmBalance } = useReadContract({
    address: STGNRM_ADDRESS,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: account.address ? [account.address] : undefined,
    chainId: 8453,
    query: { enabled: chainId === 8453 && !!account.address },
  });

  const isAutoVipEligible =
    (ownedCardCount ?? 0n) > 0n && (stgnrmBalance ?? 0n) > 0n;

  const { data: allowance, refetch: refreshAllowance } = useReadContract({
    address: usdcAddress,
    abi: erc20Abi,
    functionName: "allowance",
    args: account.address && card ? [account.address, card] : undefined,
    chainId,
    query: { enabled: !!account.address && !!card && !!usdcAddress },
  });
  const canRecover = !!(pending && card && publicClient && usdcAddress && account.address &&
    pending.chainId === chainId && pending.uri === metadataUri && pending.authorizationId === authorizationId &&
    isAddressEqual(pending.wallet, account.address));
  const recovery = useQuery({
    queryKey: ["authorized-mint-recovery", pending?.id, pending?.hash],
    enabled: canRecover,
    queryFn: () => checkPendingMint(publicClient!, card!, usdcAddress!, pending!),
    refetchInterval: ({ state }) => !state.data || state.data.kind === "pending" ? 4_000 : false,
    retry: false,
  });
  const { data: outcome, refetch: recheck } = recovery;

  useEffect(() => {
    if (!canRecover || !pending || !outcome) return;
    const draft = useMintStore.getState();
    const current = draft.pendingMintTransaction;
    if (current?.id !== pending.id || current.hash !== pending.hash) return;
    if (outcome.kind === "pending") {
      if (current.kind === "mint" && outcome.nextBlock && current.fromBlock !== outcome.nextBlock) {
        useMintStore.setState({ pendingMintTransaction: { ...current, fromBlock: outcome.nextBlock } });
      }
      return;
    }
    if (outcome.kind === "minted") {
      draft.completeMint({ ...outcome.mint, chainId: pending.chainId });
      if (process.env.NEXT_PUBLIC_GUNDARIUM_MODEL_GENERATION_ENABLED === "1" && draft.traits) {
        queueModelGeneration(
          outcome.mint.tokenId, pending.chainId, draft.kitbashTraits,
          draft.traits.secondaryWeapon, draft.traits.tertiaryWeapon,
        );
      }
      return;
    }
    if (outcome.kind === "approved") void refreshAllowance();
    useMintStore.setState({
      pendingMintTransaction: null,
      error: outcome.kind === "failed" ? outcome.message : null,
    });
  }, [canRecover, outcome, pending, refreshAllowance]);

  function verifyConnectedWallet(wallet: Address) {
    const active = getConnection(config);
    if (!active.address || !isAddressEqual(active.address, wallet) ||
        account.connector?.uid !== active.connector?.uid) {
      throw new Error("Your connected wallet changed. Reconnect to the wallet that requested this draft.");
    }
  }

  async function withWallet(
    phase: "switching" | "approving" | "minting",
    action?: (wallet: Address, client: MintClient, card: Address, usdc: Address) => Promise<void>,
  ) {
    if (busy.current || useMintStore.getState().pendingMintTransaction) return;
    const { address, connector } = account;
    if (!address || !connector) return;
    busy.current = true;
    setActivity(phase);
    setError(null);
    try {
      if (!action || await connector.getChainId() !== chainId) {
        try {
          await switchChain({ chainId, connector });
          if (await connector.getChainId() !== chainId) throw new Error("Network switch did not complete");
        } catch {
          throw new Error(`Select ${TARGET_CHAIN.name} in your wallet and try again.`);
        }
      }
      verifyConnectedWallet(address);
      if (action && publicClient && card && usdcAddress) await action(address, publicClient, card, usdcAddress);
    } catch (error) {
      setError(error instanceof Error ? error.message : "The wallet request failed.");
    } finally {
      busy.current = false;
      setActivity("idle");
    }
  }

  async function submit(transaction: PendingMintTransaction, request: Parameters<typeof guardedWrite>[0]) {
    verifyConnectedWallet(transaction.wallet);
    const draft = useMintStore.getState();
    if (draft.pendingMintTransaction || draft.metadataUri !== transaction.uri ||
        draft.authorization?.id !== transaction.authorizationId) return;
    useMintStore.setState({ pendingMintTransaction: transaction });
    try {
      await guardedWrite({ ...request, chainId, connector: account.connector }, (hash) => {
        const current = useMintStore.getState().pendingMintTransaction;
        if (current?.id === transaction.id) {
          useMintStore.setState({ pendingMintTransaction: { ...current, hash } });
        }
      });
    } catch (error) {
      const current = useMintStore.getState().pendingMintTransaction;
      if (current?.id !== transaction.id || current.hash || submissionIsUncertain(error)) return;
      useMintStore.setState({ pendingMintTransaction: null });
      throw error;
    }
  }

  function approveMint(amount: bigint, permit: MintAuthorization, uri: string, traits: TraitSet) {
    return withWallet("approving", async (wallet, client, card, usdc) => {
      const [signer, used] = await Promise.all([
        client.readContract({ address: card, abi: MINT_ABI, functionName: "mintSigner" }),
        client.readContract({ address: card, abi: MINT_ABI, functionName: "redeemed", args: [permit.id] }),
      ]);
      if (used || permit.chainId !== chainId || !isAddressEqual(wallet, permit.recipient) ||
          permit.deadline * 1000 <= Date.now() || amount <= 0n ||
          (chainId === 8453 && !isAddressEqual(usdc, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")) ||
          !await verifyTypedData({ ...mintTypedData(card, uri, traits, permit), address: signer, signature: permit.signature })) {
        throw new Error("Mint verification failed. No approval was requested.");
      }
      if (await readAllowance(client, usdc, wallet, card) >= amount) {
        await refreshAllowance();
        return;
      }
      await submit({
        id: crypto.randomUUID(), kind: "approval", wallet, chainId, uri,
        authorizationId: permit.id, amount: amount.toString(),
      }, {
        account: wallet, address: usdc, abi: erc20Abi, functionName: "approve", args: [card, amount],
      });
    });
  }

  function executeMint(uri: string, traits: TraitSet, authorization: MintAuthorization,
    route: "public" | "whitelist" | "autoVip", price: bigint, tier = 0, proof: Hash[] = []) {
    return withWallet("minting", async (wallet, client, card, usdc) => {
      if (authorization.chainId !== chainId || !isAddressEqual(authorization.recipient, wallet) ||
          authorization.deadline * 1000 <= Date.now() || price <= 0n ||
          (chainId === 8453 && !isAddressEqual(usdc, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"))) {
        throw new Error("Check your wallet, mint authorization and quote before minting.");
      }
      if (await readAllowance(client, usdc, wallet, card) < price) {
        void refreshAllowance();
        throw new Error("Approve the current USDC mint price before continuing.");
      }
      const permit = { id: authorization.id, deadline: BigInt(authorization.deadline), signature: authorization.signature };
      const call = {
        account: wallet, address: card, abi: MINT_ABI, functionName: "mintAuthorized",
        args: [uri, traitsToOnchain(traits), permit, { public: 0, whitelist: 1, autoVip: 2 }[route], tier, proof, price],
      } as const;
      await client.simulateContract(call);
      const startBlock = await client.getBlockNumber({ cacheTime: 0 }) + 1n;
      await submit({
        id: crypto.randomUUID(), kind: "mint", wallet, chainId, uri,
        authorizationId: authorization.id, fromBlock: startBlock.toString(),
      }, call);
    });
  }

  async function clearCancelledRequest() {
    if (!canRecover || !pending || pending.hash || busy.current) return;
    const check = await recheck({ cancelRefetch: false });
    const current = useMintStore.getState().pendingMintTransaction;
    if (current?.id === pending.id && !current.hash && !check.isError && check.data?.kind === "pending" && check.data.canCancel) {
      useMintStore.setState({ pendingMintTransaction: null, error: null });
    }
  }

  return {
    activity, allowance, pending, canRecover, isChecking: recovery.isFetching,
    canCancel: !pending?.hash && outcome?.kind === "pending" && !!outcome.canCancel,
    recheck, clearCancelledRequest, switchNetwork: () => withWallet("switching"),
    mintPrice, offerActive, publicTermsError, usdcAddress, usdcError,
    approveMint, executeMint, isAutoVipEligible, currentPhase,
    whitelistMintCount: wlMintCount as bigint | undefined,
    whitelistMintCap: mintCap as bigint | undefined,
    vipPrice, vipPriceError, wlPrice, wlPriceError,
  };
}
