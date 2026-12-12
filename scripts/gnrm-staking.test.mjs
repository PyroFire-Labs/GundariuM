import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, formatUnits, maxUint256 } from "viem";
import {
  GNRM_ADDRESS, STGNRM_ADDRESS, gnrmStakingAbi, isGnrmUnlocked, matchesGnrmReceipt, parseGnrmAmount,
} from "../src/lib/contracts/gnrmStaking.ts";

const wallet = "0x1000000000000000000000000000000000000001";
const otherWallet = "0x1000000000000000000000000000000000000002";

test("GNRM amounts preserve 18-decimal precision and reject values the wallet could round", () => {
  assert.equal(parseGnrmAmount("  .000000000000000001 "), 1n);
  assert.equal(parseGnrmAmount("10.125"), 10_125_000_000_000_000_000n);
  assert.equal(parseGnrmAmount(formatUnits(maxUint256, 18)), maxUint256);
  for (const input of ["", "0.00", "-1", "1e2", "1,000", "0.0000000000000000001", formatUnits(maxUint256 + 1n, 18)]) {
    assert.equal(parseGnrmAmount(input), null, input);
  }
});

test("withdrawal becomes available only after the contract's unlock timestamp", () => {
  assert.equal(isGnrmUnlocked(24n, 23n), false);
  assert.equal(isGnrmUnlocked(24n, 24n), false);
  assert.equal(isGnrmUnlocked(24n, 25n), true);
});

test("a mined replacement only counts if the expected staking event is present", () => {
  const amount = 32n;
  const logs = [{
    address: STGNRM_ADDRESS,
    topics: encodeEventTopics({ abi: gnrmStakingAbi, eventName: "Withdraw", args: { account: wallet } }),
    data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [20n, amount]),
  }];
  assert.equal(matchesGnrmReceipt({ status: "success", logs }, "unstake", wallet, amount), true);
  assert.equal(matchesGnrmReceipt({ status: "success", logs }, "stake", wallet, amount), false);
  assert.equal(matchesGnrmReceipt({ status: "success", logs }, "unstake", otherWallet, amount), false);
  assert.equal(matchesGnrmReceipt({ status: "success", logs }, "unstake", wallet, amount - 1n), false);
  assert.equal(matchesGnrmReceipt({ status: "reverted", logs }, "unstake", wallet, amount), false);
});

test("approval confirmations match the exact GNRM token, spender and amount", () => {
  const amount = 32n;
  const log = (spender, address = GNRM_ADDRESS) => ({
    address,
    topics: encodeEventTopics({ abi: gnrmStakingAbi, eventName: "Approval", args: { owner: wallet, spender } }),
    data: encodeAbiParameters([{ type: "uint256" }], [amount]),
  });
  assert.equal(matchesGnrmReceipt({ status: "success", logs: [log(STGNRM_ADDRESS)] }, "approve", wallet, amount), true);
  assert.equal(matchesGnrmReceipt({ status: "success", logs: [log(otherWallet)] }, "approve", wallet, amount), false);
  assert.equal(matchesGnrmReceipt({ status: "success", logs: [log(STGNRM_ADDRESS, otherWallet)] }, "approve", wallet, amount), false);
});

