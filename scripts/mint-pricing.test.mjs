import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getMintQuote,
  isPrelaunchMintOffer,
  PRELAUNCH_MINT_PRICE,
} from "../src/lib/contracts/mintPricing.ts";

const liveOffer = {
  phase: 2,
  publicPrice: PRELAUNCH_MINT_PRICE,
  whitelistTier: undefined,
  whitelistPrice: undefined,
  autoVipEligible: false,
  vipPrice: 1_000_000n,
  offerActive: true,
};

test("the prelaunch offer follows the live Base public price across New Year", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T05:59:59Z") });
  assert.equal(isPrelaunchMintOffer(8453, 2, 1_000_000n), true);
  t.mock.timers.tick(2_000);
  assert.equal(isPrelaunchMintOffer(8453, 2, 1_000_000n), true);
  assert.equal(isPrelaunchMintOffer(8453, 2, 2_000_000n), false);
  assert.equal(isPrelaunchMintOffer(8453, 2, undefined), false);
  assert.equal(isPrelaunchMintOffer(84532, 2, 1_000_000n), false);
  assert.equal(isPrelaunchMintOffer(8453, 1, 1_000_000n), false);
  assert.equal(isPrelaunchMintOffer(8453, 0, 1_000_000n), false);
});

test("the public $1 quote takes precedence over a higher whitelist rate", () => {
  const whitelistUser = { ...liveOffer, whitelistTier: 2, whitelistPrice: 1_500_000n };
  assert.deepEqual(getMintQuote(whitelistUser), {
    route: "public",
    price: 1_000_000n,
    label: "2.0 prelaunch offer",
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
