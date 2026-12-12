"use client";

import { useReadContract } from "wagmi";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { CONTRACT_ADDRESSES } from "@/lib/contracts/addresses";
import { isPrelaunchMintOffer } from "@/lib/contracts/mintPricing";

export function usePublicMintTerms(chainId: number) {
  const address = CONTRACT_ADDRESSES[chainId]?.gunplaCard;
  const read = {
    address,
    chainId,
    abi: GUNPLA_CARD_ABI,
    query: { enabled: !!address, refetchInterval: 30_000 },
  } as const;

  const { data: mintPrice, isError: mintPriceError } = useReadContract({
    ...read,
    functionName: "mintPriceUsdc",
  });
  const { data: currentPhase, isError: mintPhaseError } = useReadContract({
    ...read,
    functionName: "mintPhase",
  });

  return {
    mintPrice,
    currentPhase,
    publicTermsError: mintPriceError || mintPhaseError,
    offerActive: !mintPriceError && !mintPhaseError &&
      isPrelaunchMintOffer(chainId, currentPhase, mintPrice),
  };
}
