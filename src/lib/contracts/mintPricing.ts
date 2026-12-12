// The owner changes the public rate at the full 2.0 launch. There is no calendar cutoff.
export const PRELAUNCH_MINT_PRICE = 1_000_000n;

export function isPrelaunchMintOffer(
  chainId: number,
  phase: number | undefined,
  publicPrice: bigint | undefined,
) {
  return chainId === 8453 && phase === 2 && publicPrice === PRELAUNCH_MINT_PRICE;
}

export function getMintQuote({
  phase,
  publicPrice,
  whitelistTier,
  whitelistPrice,
  autoVipEligible,
  vipPrice,
  offerActive,
}: {
  phase: number | undefined;
  publicPrice: bigint | undefined;
  whitelistTier: number | undefined;
  whitelistPrice: bigint | undefined;
  autoVipEligible: boolean;
  vipPrice: bigint | undefined;
  offerActive: boolean;
}) {
  if (phase !== 1 && phase !== 2) return;

  const tierQuote = whitelistTier !== undefined && whitelistPrice !== 0n
    ? { route: "whitelist" as const, price: whitelistPrice, label: whitelistTier === 1 ? "VIP" : "Whitelist" }
    : autoVipEligible
      ? { route: "autoVip" as const, price: vipPrice, label: "VIP (staking GNRM)" }
      : undefined;

  if (tierQuote && (!offerActive || (tierQuote.price !== undefined && tierQuote.price <= PRELAUNCH_MINT_PRICE))) {
    return tierQuote;
  }

  if (phase === 2) {
    return { route: "public" as const, price: publicPrice, label: offerActive ? "2.0 prelaunch offer" : "Public" };
  }
}
