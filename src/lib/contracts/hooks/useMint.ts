"use client";

import { useState } from "react";
import {
  useWriteContract,
  usePublicClient,
  useChainId,
  useAccount,
  useReadContract,
} from "wagmi";
import { erc20Abi, erc721Abi, isAddressEqual, parseEventLogs, verifyTypedData, zeroAddress, type Address, type TransactionReceipt } from "viem";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts } from "@/lib/contracts/addresses";
import { createGuardedWrite } from "@/lib/contracts/guardedWrite";
import { usePublicMintTerms } from "@/lib/contracts/hooks/usePublicMintTerms";
import type { TraitSet } from "@/types/nft";
import { MINT_ABI } from "@/lib/contracts/abis/MintAuthorization";
import { mintTypedData, traitsToOnchain, type MintAuthorization } from "@/lib/contracts/mintAuthorization";

export type MintPhase =
  | "idle"
  | "approving"
  | "approved"
  | "minting"
  | "done"
  | "error";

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

// Streme's stGNRM receipt token (Base mainnet) — mirrors the STGNRM constant
// checked on-chain by GunplaCard.mintCardAutoVip.
const STGNRM_ADDRESS = "0x7EFDd2724910eD0e0614FA0c084eABD30c644C1D" as const;

export function useMint() {
  const [phase, setPhase] = useState<MintPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [approval, setApproval] = useState<{
    address: `0x${string}`;
    chainId: number;
    amount: bigint;
  } | null>(null);

  const chainId = useChainId();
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
  const { mintPrice, currentPhase, publicTermsError, offerActive } = usePublicMintTerms(chainId);

  const { data: usdcAddress, isError: usdcError } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
    functionName: "usdc",
  });

  const { data: wlMintCount } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
    functionName: "whitelistMintCount",
    args: account.address ? [account.address] : undefined,
  });

  const { data: mintCap } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
    functionName: "whitelistMintCap",
  });

  const { data: vipPrice, isError: vipPriceError } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
    functionName: "tierPrice",
    args: [1],
    query: { refetchInterval: 30_000 },
  });

  const { data: wlPrice, isError: wlPriceError } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
    functionName: "tierPrice",
    args: [2],
    query: { refetchInterval: 30_000 },
  });

  const { data: ownedCardCount } = useReadContract({
    address: contracts?.gunplaCard,
    abi: GUNPLA_CARD_ABI,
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

  const approveMint = async (amount: bigint, permit: MintAuthorization, uri: string, traits: TraitSet) => {
    if (!account.address || !contracts || !publicClient || !usdcAddress) return;
    setApproval(null);
    try {
      setError(null);
      setPhase("approving");
      const contract = contracts.gunplaCard;
      const [signer, used] = await Promise.all([
        publicClient.readContract({ address: contract, abi: MINT_ABI, functionName: "mintSigner" }),
        publicClient.readContract({ address: contract, abi: MINT_ABI, functionName: "redeemed", args: [permit.id] }),
      ]);
      if (used || permit.chainId !== chainId || !isAddressEqual(account.address, permit.recipient) ||
          permit.deadline * 1000 <= Date.now() || amount <= 0n ||
          (chainId === 8453 && !isAddressEqual(usdcAddress, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")) ||
          !await verifyTypedData({ ...mintTypedData(contract, uri, traits, permit), address: signer, signature: permit.signature })) {
        throw new Error("Mint verification failed. No approval was requested.");
      }
      const hash = await guardedWrite({
        account: account.address,
        chainId,
        address: usdcAddress,
        abi: erc20Abi,
        functionName: "approve",
        args: [contracts.gunplaCard, amount],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      // waitForTransactionReceipt resolves normally on a revert too — it
      // doesn't throw. Without this check a reverted approve() still
      // showed "approved", letting the mint step proceed against an
      // allowance that was never actually granted.
      if (receipt.status === "reverted") {
        setError("Approval transaction reverted on-chain — please try again");
        setPhase("error");
        return;
      }
      setApproval({ address: account.address, chainId, amount });
      setPhase("approved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Approval failed");
      setPhase("error");
    }
  };

  async function executeMint(tokenUri: string, traits: TraitSet, authorization: MintAuthorization,
    route: "public" | "whitelist" | "autoVip", price: bigint, tier = 0, proof: `0x${string}`[] = []) {
    if (!account.address || !contracts || !publicClient) return null;
    try {
      setPhase("minting");
      setError(null);
      if (authorization.chainId !== chainId || !isAddressEqual(authorization.recipient, account.address) ||
          authorization.deadline * 1000 <= Date.now() || approval?.amount !== price ||
          approval.address !== account.address || approval.chainId !== chainId) {
        throw new Error("Check your wallet, mint authorization and quote before minting.");
      }
      const permit = { id: authorization.id, deadline: BigInt(authorization.deadline), signature: authorization.signature };
      const call = {
        account: account.address,
        address: contracts.gunplaCard,
        abi: MINT_ABI,
        functionName: "mintAuthorized",
        args: [tokenUri, traitsToOnchain(traits), permit, { public:0, whitelist:1, autoVip:2 }[route], tier, proof, price],
      } as const;
      await publicClient.simulateContract(call);
      const hash = await guardedWrite({ ...call, chainId });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const mint = confirmedMintFromReceipt(receipt, contracts.gunplaCard, account.address);
      setPhase("done");
      return mint;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mint failed");
      setPhase("error");
      return null;
    }
  }

  return {
    phase,
    error,
    mintPrice,
    offerActive,
    publicTermsError,
    usdcAddress,
    usdcError,
    approval,
    approveMint,
    executeMint,
    isAutoVipEligible,
    currentPhase,
    whitelistMintCount: wlMintCount as bigint | undefined,
    whitelistMintCap: mintCap as bigint | undefined,
    vipPrice,
    vipPriceError,
    wlPrice,
    wlPriceError,
  };
}
