"use client";

import { useState } from "react";
import {
  useWriteContract,
  usePublicClient,
  useChainId,
  useAccount,
  useReadContract,
} from "wagmi";
import { erc20Abi, erc721Abi, isAddressEqual, parseEventLogs, zeroAddress, type Address, type TransactionReceipt } from "viem";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts } from "@/lib/contracts/addresses";
import { createGuardedWrite } from "@/lib/contracts/guardedWrite";
import { usePublicMintTerms } from "@/lib/contracts/hooks/usePublicMintTerms";
import type { TraitSet, ArmorType } from "@/types/nft";
import { rarityToIndex } from "@/types/nft";

export type MintPhase =
  | "idle"
  | "approving"
  | "approved"
  | "minting"
  | "done"
  | "error";

const ARMOR_TYPE_MAP: Record<ArmorType, number> = {
  Standard: 0,
  Gundanium: 1,
  "Phase Shift": 2,
  "I-Field": 3,
  "GN Particle": 4,
  "Luna Titanium": 5,
};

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

  const approveMint = async (amount: bigint) => {
    if (!account.address || !contracts || !publicClient || !usdcAddress) return;
    setApproval(null);
    try {
      setError(null);
      setPhase("approving");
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

  const executeMint = async (
    tokenUri: string,
    traits: TraitSet
  ) => {
    if (!account.address || !contracts || !publicClient) return null;
    try {
      setPhase("minting");
      const hash = await guardedWrite({
        account: account.address,
        chainId,
        address: contracts.gunplaCard,
        abi: GUNPLA_CARD_ABI,
        functionName: "mintCard",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        args: [account.address, tokenUri, traitsToOnchain(traits) as any],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const mint = confirmedMintFromReceipt(receipt, contracts.gunplaCard, account.address);
      setPhase("done");
      return mint;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mint failed");
      setPhase("error");
      return null;
    }
  };

  async function executeWhitelistMint(
    tokenUri: string,
    traits: TraitSet,
    tier: number,
    proof: `0x${string}`[]
  ) {
    if (!account.address || !contracts || !publicClient) return null;
    setPhase("minting");
    setError(null);
    try {
      const onchainTraits = traitsToOnchain(traits);
      const hash = await guardedWrite({
        account: account.address,
        chainId,
        address: contracts.gunplaCard,
        abi: GUNPLA_CARD_ABI,
        functionName: "mintCardWhitelist",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        args: [account.address, tokenUri, onchainTraits as any, tier, proof],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const mint = confirmedMintFromReceipt(receipt, contracts.gunplaCard, account.address);
      setPhase("done");
      return mint;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Mint failed";
      setError(msg);
      setPhase("error");
      return null;
    }
  }

  const executeAutoVipMint = async (
    tokenUri: string,
    traits: TraitSet
  ) => {
    if (!account.address || !contracts) return null;
    try {
      setPhase("minting");
      setError(null);
      const hash = await guardedWrite({
        account: account.address,
        chainId,
        address: contracts.gunplaCard,
        abi: GUNPLA_CARD_ABI,
        functionName: "mintCardAutoVip",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        args: [account.address, tokenUri, traitsToOnchain(traits) as any],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      const mint = confirmedMintFromReceipt(receipt, contracts.gunplaCard, account.address);
      setPhase("done");
      return mint;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mint failed");
      setPhase("error");
      return null;
    }
  };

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
    executeWhitelistMint,
    executeAutoVipMint,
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
