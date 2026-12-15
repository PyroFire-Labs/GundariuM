"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getConnection } from "@wagmi/core";
import {
  useWriteContract,
  usePublicClient,
  useAccount,
  useConfig,
  useReadContract,
  useSwitchChain,
} from "wagmi";
import {
  BaseError,
  erc20Abi,
  isAddressEqual,
  parseAbiItem,
  parseEventLogs,
  TransactionReceiptNotFoundError,
  WaitForTransactionReceiptTimeoutError,
  zeroAddress,
  type Address,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { base, baseSepolia } from "viem/chains";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts } from "@/lib/contracts/addresses";
import { createGuardedWrite, WalletRequestTimeoutError } from "@/lib/contracts/guardedWrite";
import { ipfsToHttp } from "@/lib/ipfs";
import { queueModelGeneration } from "@/lib/queueModelGeneration";
import { useMintStore, type PendingMintTransaction } from "@/store/useMintStore";
import type { TraitSet, ArmorType } from "@/types/nft";
import { rarityToIndex } from "@/types/nft";

const MINT_CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? baseSepolia.id);
const NETWORK_LABEL = MINT_CHAIN_ID === base.id
  ? base.name
  : MINT_CHAIN_ID === baseSepolia.id ? baseSepolia.name : `Chain ${MINT_CHAIN_ID}`;
const USDC = process.env.NEXT_PUBLIC_USDC_ADDRESS as Address;
const MINT_LOG_RANGE = 1_900n;

const ARMOR_TYPE_MAP: Record<ArmorType, number> = {
  Standard: 0,
  Gundanium: 1,
  "Phase Shift": 2,
  "I-Field": 3,
  "GN Particle": 4,
  "Luna Titanium": 5,
};

const MINT_TRANSFER = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);

// Streme's stGNRM receipt token (Base mainnet) — mirrors the STGNRM constant
// checked on-chain by GunplaCard.mintCardAutoVip.
const STGNRM_ADDRESS = "0x7EFDd2724910eD0e0614FA0c084eABD30c644C1D" as const;

function traitsToOnchain(traits: TraitSet) {
  return {
    name: traits.name,
    series: traits.series,
    faction: traits.faction,
    pilotName: traits.pilotName,
    rarity: rarityToIndex(traits.rarity),
    armorType: ARMOR_TYPE_MAP[traits.armorType],
    hp: traits.hp,
    primaryWeapon: traits.primaryWeapon,
    primaryDamage: traits.primaryDamage,
    secondaryWeapon: traits.secondaryWeapon,
    secondaryDamage: traits.secondaryDamage,
    tertiaryWeapon: traits.tertiaryWeapon,
    tertiaryDamage: traits.tertiaryDamage,
    specialAttack: traits.specialAttack,
    specialDamage: traits.specialDamage,
    repaintColor: traits.repaintColor ?? "",
    decalId: traits.decalId ?? "",
    frameId: 0,
    colorShift: 0,
    repaintStyle: 0,
  };
}

type MintClient = NonNullable<ReturnType<typeof usePublicClient>>;
type MintMethod =
  | { kind: "public" }
  | { kind: "whitelist"; tier: number; proof: Hash[] }
  | { kind: "auto-vip" };
type MintRecovery =
  | { kind: "pending"; fromBlock?: string }
  | { kind: "approved" }
  | { kind: "minted"; tokenId: bigint }
  | { kind: "failed"; message: string };

function readAllowance(client: MintClient, owner: Address, spender: Address) {
  return client.readContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender],
  });
}

async function readReceipt(client: MintClient, hash: Hash) {
  try {
    return await client.getTransactionReceipt({ hash });
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  }
}

async function waitForPendingReceipt(client: MintClient, hash: Hash) {
  try {
    return await client.waitForTransactionReceipt({ hash, timeout: 3_500 });
  } catch (error) {
    if (error instanceof WaitForTransactionReceiptTimeoutError) return null;
    throw error;
  }
}

function mintedCardId(receipt: TransactionReceipt, card: Address, recipient: Address) {
  if (receipt.status !== "success") return undefined;
  return parseEventLogs({
    abi: [MINT_TRANSFER],
    logs: receipt.logs.filter((log) => isAddressEqual(log.address, card)),
    eventName: "Transfer",
  }).find(({ args }) =>
    isAddressEqual(args.from, zeroAddress) && isAddressEqual(args.to, recipient)
  )?.args.tokenId;
}

async function checkMintTransaction(
  client: MintClient,
  card: Address,
  pending: PendingMintTransaction,
): Promise<MintRecovery> {
  const { walletAddress, hash } = pending;
  if (pending.kind === "approval") {
    // Allowance is the result that matters, even if the wallet never gave us
    // the approval hash or the transaction was sped up.
    const allowance = await readAllowance(client, walletAddress, card);
    if (allowance >= BigInt(pending.amount)) return { kind: "approved" };
    if (hash && await waitForPendingReceipt(client, hash)) {
      if (await readAllowance(client, walletAddress, card) >= BigInt(pending.amount)) {
        return { kind: "approved" };
      }
      return { kind: "failed", message: "USDC approval did not grant enough allowance. You can try again." };
    }
    return { kind: "pending" };
  }

  const receipt = hash ? await waitForPendingReceipt(client, hash) : null;
  if (receipt) {
    if (receipt.status === "reverted") {
      return { kind: "failed", message: "Your mint reverted onchain. You can try again." };
    }
    const tokenId = mintedCardId(receipt, card, walletAddress);
    if (tokenId !== undefined) {
      // A speed-up can change the hash. A replacement can change the call.
      const uri = receipt.transactionHash === hash ? pending.tokenUri : await client.readContract({
        address: card,
        abi: GUNPLA_CARD_ABI,
        functionName: "tokenURI",
        args: [tokenId],
        blockNumber: receipt.blockNumber,
      });
      if (uri === pending.tokenUri) return { kind: "minted", tokenId };
    }
    return { kind: "failed", message: "The transaction confirmed without minting a Gundar-Frame to this wallet." };
  }

  // A wallet bridge may lose the hash entirely. Look for an actual mint to
  // this wallet, match this draft's URI, and confirm its transaction receipt.
  const latestBlock = await client.getBlockNumber({ cacheTime: 0 });
  const fromBlock = BigInt(pending.fromBlock);
  if (latestBlock < fromBlock) return { kind: "pending" };
  const toBlock = latestBlock - fromBlock >= MINT_LOG_RANGE
    ? fromBlock + MINT_LOG_RANGE - 1n
    : latestBlock;
  const logs = await client.getLogs({
    address: card,
    event: MINT_TRANSFER,
    args: { from: zeroAddress, to: walletAddress },
    fromBlock,
    toBlock,
    strict: true,
  });
  for (const log of logs) {
    const uri = await client.readContract({
      address: card,
      abi: GUNPLA_CARD_ABI,
      functionName: "tokenURI",
      args: [log.args.tokenId],
      blockNumber: log.blockNumber,
    });
    if (uri !== pending.tokenUri) continue;
    const recovered = await readReceipt(client, log.transactionHash);
    if (!recovered) return { kind: "pending" };
    if (mintedCardId(recovered, card, walletAddress) === log.args.tokenId) {
      return { kind: "minted", tokenId: log.args.tokenId };
    }
  }
  // Keep an overlap at the chain tip for RPC indexing lag or a short reorg.
  const nextBlock = toBlock < latestBlock - 8n ? toBlock + 1n : toBlock - 8n;
  return { kind: "pending", fromBlock: nextBlock > fromBlock ? nextBlock.toString() : undefined };
}

function walletSubmissionUncertain(error: unknown) {
  if (error instanceof WalletRequestTimeoutError) return true;
  const isTransportError = (cause: unknown) =>
    cause instanceof Error && ["TimeoutError", "HttpRequestError", "WebSocketRequestError"].includes(cause.name);
  return isTransportError(error) || (error instanceof BaseError && isTransportError(error.walk(isTransportError)));
}

export function useMint() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const metadataUri = useMintStore((state) => state.metadataUri);
  const pending = useMintStore((state) => state.pendingMintTransaction);
  const setError = useMintStore((state) => state.setError);
  const config = useConfig();
  const account = useAccount();
  const { mutateAsync: switchChain } = useSwitchChain();
  const publicClient = usePublicClient({ chainId: MINT_CHAIN_ID });
  const { writeContractAsync } = useWriteContract();

  let contracts: ReturnType<typeof getContracts> | null = null;
  try {
    contracts = getContracts(MINT_CHAIN_ID);
  } catch {
    // unsupported chain — contracts will be null
  }

  const card = contracts?.gunplaCard;
  const cardRead = { address: card, abi: GUNPLA_CARD_ABI, chainId: MINT_CHAIN_ID };
  const guardedWrite = createGuardedWrite(account, MINT_CHAIN_ID, writeContractAsync);
  const { data: allowance, refetch: refetchAllowance } = useReadContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "allowance",
    args: account.address && card ? [account.address, card] : undefined,
    chainId: MINT_CHAIN_ID,
    query: { enabled: !!account.address && !!card && !!USDC },
  });

  const { data: mintPriceData } = useReadContract({
    ...cardRead,
    functionName: "mintPriceUsdc",
    query: { enabled: !!contracts },
  });

  // Fall back to the known constant (5 USDC, 6 decimals) if the read hasn't resolved yet
  const mintPrice = mintPriceData ?? BigInt(5_000_000);

  const { data: currentPhase } = useReadContract({
    ...cardRead,
    functionName: "mintPhase",
  });

  const { data: wlMintCount } = useReadContract({
    ...cardRead,
    functionName: "whitelistMintCount",
    args: account.address ? [account.address] : undefined,
  });

  const { data: mintCap } = useReadContract({
    ...cardRead,
    functionName: "whitelistMintCap",
  });

  const { data: vipPrice } = useReadContract({
    ...cardRead,
    functionName: "tierPrice",
    args: [1],
  });

  const { data: wlPrice } = useReadContract({
    ...cardRead,
    functionName: "tierPrice",
    args: [2],
  });

  const { data: ownedCardCount } = useReadContract({
    ...cardRead,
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
    query: { enabled: MINT_CHAIN_ID === base.id && !!account.address },
  });

  const isAutoVipEligible =
    (ownedCardCount ?? 0n) > 0n && (stgnrmBalance ?? 0n) > 0n;

  const canRecover = !!(
    pending && publicClient && card && account.address &&
    pending.chainId === MINT_CHAIN_ID && pending.tokenUri === metadataUri &&
    isAddressEqual(pending.walletAddress, account.address)
  );
  const recovery = useQuery({
    queryKey: ["mint-transaction", pending?.id, pending?.hash],
    enabled: canRecover,
    queryFn: () => checkMintTransaction(publicClient!, card!, pending!),
    refetchInterval: (query) =>
      !query.state.data || query.state.data.kind === "pending" ? 4_000 : false,
    retry: false,
  });
  const { data: outcome, refetch: recheck } = recovery;

  useEffect(() => {
    if (!pending || !canRecover || !outcome) return;
    const draft = useMintStore.getState();
    const current = draft.pendingMintTransaction;
    if (current?.id !== pending.id || current.hash !== pending.hash) return;

    if (outcome.kind === "pending") {
      if (current.kind === "mint" && outcome.fromBlock && outcome.fromBlock !== current.fromBlock) {
        useMintStore.setState({ pendingMintTransaction: { ...current, fromBlock: outcome.fromBlock } });
      }
      return;
    }
    if (outcome.kind === "minted") {
      useMintStore.setState({
        pendingMintTransaction: null,
        mintedChainId: pending.chainId,
        mintedTokenId: outcome.tokenId,
        step: "success",
        error: null,
      });
      if (draft.traits) {
        queueModelGeneration(
          outcome.tokenId,
          pending.chainId,
          draft.kitbashTraits,
          draft.traits.secondaryWeapon,
          draft.traits.tertiaryWeapon,
          draft.imageIpfsHash ? ipfsToHttp(`ipfs://${draft.imageIpfsHash}`) : "",
        );
      }
      return;
    }
    if (outcome.kind === "approved") void refetchAllowance();
    useMintStore.setState({
      pendingMintTransaction: null,
      error: outcome.kind === "failed" ? outcome.message : null,
    });
  }, [canRecover, outcome, pending, refetchAllowance]);

  function verifyWallet(walletAddress: Address) {
    const connected = getConnection(config);
    if (
      !connected.address || !isAddressEqual(connected.address, walletAddress) ||
      connected.connector?.uid !== account.connector?.uid
    ) {
      throw new Error("Your connected wallet changed. Try again with the wallet you want to mint from.");
    }
  }

  async function runWalletAction(
    action?: (walletAddress: Address, client: MintClient, card: Address) => Promise<void>,
  ) {
    if (submitting.current || useMintStore.getState().pendingMintTransaction) return;
    const { connector, address } = account;
    if (!address || !connector) {
      setError("Connect a wallet to continue.");
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      // Wagmi's configured chain can still be Base while the wallet is on Ethereum.
      if (!action || await connector.getChainId() !== MINT_CHAIN_ID) {
        try {
          await switchChain({ chainId: MINT_CHAIN_ID, connector });
          if (await connector.getChainId() !== MINT_CHAIN_ID) {
            throw new Error("The wallet did not switch networks.");
          }
        } catch {
          throw new Error(`Select ${NETWORK_LABEL} in your wallet and try again.`);
        }
      }
      verifyWallet(address);
      if (action) {
        if (!metadataUri || !publicClient || !card || !USDC) {
          throw new Error("Minting is unavailable right now. Please try again in a moment.");
        }
        await action(address, publicClient, card);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "The wallet request failed.");
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  async function submit(
    transaction: PendingMintTransaction,
    params: Parameters<typeof guardedWrite>[0],
  ) {
    verifyWallet(transaction.walletAddress);
    const draft = useMintStore.getState();
    if (draft.metadataUri !== transaction.tokenUri || draft.pendingMintTransaction) return;
    useMintStore.setState({ pendingMintTransaction: transaction });

    try {
      await guardedWrite({
        ...params,
        account: transaction.walletAddress,
        chainId: transaction.chainId,
        connector: account.connector,
      }, (hash) => {
        const current = useMintStore.getState().pendingMintTransaction;
        if (current?.id === transaction.id) {
          useMintStore.setState({ pendingMintTransaction: { ...current, hash } });
        }
      });
    } catch (error) {
      const current = useMintStore.getState().pendingMintTransaction;
      if (current?.id !== transaction.id || current.hash || walletSubmissionUncertain(error)) return;
      useMintStore.setState({ pendingMintTransaction: null });
      throw error;
    }
  }

  function approveMint(amount: bigint) {
    return runWalletAction(async (walletAddress, client, card) => {
      if (await readAllowance(client, walletAddress, card) >= amount) {
        await refetchAllowance();
        return;
      }
      await submit({
        id: crypto.randomUUID(),
        kind: "approval",
        chainId: MINT_CHAIN_ID,
        walletAddress,
        tokenUri: metadataUri!,
        amount: amount.toString(),
      }, {
        address: USDC,
        abi: erc20Abi,
        functionName: "approve",
        args: [card, amount],
      });
    });
  }

  function executeMint(traits: TraitSet, amount: bigint, method: MintMethod) {
    return runWalletAction(async (walletAddress, client, card) => {
      const tokenUri = metadataUri!;
      if (await readAllowance(client, walletAddress, card) < amount) {
        void refetchAllowance();
        throw new Error("Approve the current USDC mint price before continuing.");
      }
      const fromBlock = await client.getBlockNumber({ cacheTime: 0 }) + 1n;
      const cardArgs = [walletAddress, tokenUri, traitsToOnchain(traits)] as const;
      const request = method.kind === "whitelist"
        ? { functionName: "mintCardWhitelist", args: [...cardArgs, method.tier, method.proof] as const } as const
        : { functionName: method.kind === "auto-vip" ? "mintCardAutoVip" : "mintCard", args: cardArgs } as const;
      await submit({
        id: crypto.randomUUID(),
        kind: "mint",
        chainId: MINT_CHAIN_ID,
        walletAddress,
        tokenUri,
        fromBlock: fromBlock.toString(),
      }, {
        address: card,
        abi: GUNPLA_CARD_ABI,
        ...request,
      });
    });
  }

  async function clearCancelledRequest() {
    if (!pending || pending.hash || !canRecover || submitting.current) return;
    const check = await recheck({ cancelRefetch: false });
    const current = useMintStore.getState().pendingMintTransaction;
    if (current?.id === pending.id && !current.hash && !check.isError && check.data?.kind === "pending") {
      useMintStore.setState({ pendingMintTransaction: null, error: null });
    }
  }

  return {
    allowance,
    approveMint,
    canRecover,
    currentPhase: currentPhase as number | undefined,
    executeMint,
    isAutoVipEligible,
    isChecking: recovery.isFetching,
    isSubmitting,
    mintPrice,
    networkLabel: NETWORK_LABEL,
    pending,
    clearCancelledRequest,
    recheck,
    switchNetwork: () => runWalletAction(),
    targetChainId: MINT_CHAIN_ID,
    vipPrice: vipPrice as bigint | undefined,
    whitelistMintCount: wlMintCount as bigint | undefined,
    whitelistMintCap: mintCap as bigint | undefined,
    wlPrice: wlPrice as bigint | undefined,
  };
}
