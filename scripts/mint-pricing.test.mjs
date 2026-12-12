import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getMintQuote,
  isYearEndMintOffer,
  YEAR_END_MINT_OFFER_END,
  YEAR_END_MINT_PRICE,
} from "../src/lib/contracts/mintPricing.ts";

const liveOffer = {
  phase: 2,
  publicPrice: YEAR_END_MINT_PRICE,
  whitelistTier: undefined,
  whitelistPrice: undefined,
  autoVipEligible: false,
  vipPrice: 1_000_000n,
  offerActive: true,
};

test("year-end offer requires the live $1 public price on Base mainnet and ends at midnight Central", () => {
  assert.equal(new Date(YEAR_END_MINT_OFFER_END).toISOString(), "2027-01-01T06:00:00.000Z");
  const beforeEnd = YEAR_END_MINT_OFFER_END - 1;
  assert.equal(isYearEndMintOffer(8453, 2, 1_000_000n, beforeEnd), true);
  assert.equal(isYearEndMintOffer(8453, 2, 1_000_000n, YEAR_END_MINT_OFFER_END), false);
  assert.equal(isYearEndMintOffer(8453, 2, 2_000_000n, beforeEnd), false);
  assert.equal(isYearEndMintOffer(8453, 2, undefined, beforeEnd), false);
  assert.equal(isYearEndMintOffer(84532, 2, 1_000_000n, beforeEnd), false);
  assert.equal(isYearEndMintOffer(8453, 1, 1_000_000n, beforeEnd), false);
});

test("the public $1 quote takes precedence over a higher whitelist rate", () => {
  const whitelistUser = { ...liveOffer, whitelistTier: 2, whitelistPrice: 1_500_000n };
  assert.deepEqual(getMintQuote(whitelistUser), {
    route: "public",
    price: 1_000_000n,
    label: "Year-end offer",
  });
  assert.equal(getMintQuote({ ...whitelistUser, offerActive: false, publicPrice: 2_000_000n }).route, "whitelist");
});

test("equal and lower eligible tiers remain available during the offer", () => {
  assert.equal(getMintQuote({ ...liveOffer, whitelistTier: 1, whitelistPrice: 500_000n }).price, 500_000n);
  assert.equal(getMintQuote({ ...liveOffer, autoVipEligible: true }).route, "autoVip");
});

test("closed and unreadable prices do not produce a payable quote", () => {
  assert.equal(getMintQuote({ ...liveOffer, phase: 0, offerActive: false }), undefined);
  assert.equal(getMintQuote({ ...liveOffer, phase: 1, offerActive: false }), undefined);
  const readingPrice = getMintQuote({ ...liveOffer, publicPrice: undefined, offerActive: false });
  assert.equal(readingPrice.price, undefined);
});
