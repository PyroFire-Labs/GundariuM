export const YEAR_END_MINT_PRICE = 1_000_000n;
export const YEAR_END_MINT_OFFER_END = Date.parse("2027-01-01T06:00:00Z");

export function isYearEndMintOffer(
  chainId: number,
  phase: number | undefined,
  publicPrice: bigint | undefined,
  now: number,
) {
  return chainId === 8453 && phase === 2 && publicPrice === YEAR_END_MINT_PRICE && now < YEAR_END_MINT_OFFER_END;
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

  if (tierQuote && (!offerActive || (tierQuote.price !== undefined && tierQuote.price <= YEAR_END_MINT_PRICE))) {
    return tierQuote;
  }

  if (phase === 2) {
    return { route: "public" as const, price: publicPrice, label: offerActive ? "Year-end offer" : "Public" };
  }
}
