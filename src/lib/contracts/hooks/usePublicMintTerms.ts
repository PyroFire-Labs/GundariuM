"use client";

import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { CONTRACT_ADDRESSES } from "@/lib/contracts/addresses";
import { isYearEndMintOffer, YEAR_END_MINT_OFFER_END } from "@/lib/contracts/mintPricing";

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

  const [observedAt, setObservedAt] = useState<number>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const now = Date.now();
      const timeRemaining = YEAR_END_MINT_OFFER_END - now;
      setObservedAt(now);
      if (timeRemaining > 0) timer = setTimeout(update, Math.min(timeRemaining, 2_147_483_647));
    };
    update();
    return () => clearTimeout(timer);
  }, []);

  return {
    mintPrice,
    currentPhase,
    publicTermsError: mintPriceError || mintPhaseError,
    offerActive: observedAt !== undefined && !mintPriceError && !mintPhaseError &&
      isYearEndMintOffer(chainId, currentPhase, mintPrice, observedAt),
  };
}
