import { strict as assert } from "node:assert";
import { test } from "node:test";
import { keccak256, pad, toHex, zeroAddress } from "viem";
import { firstBlockOfUtcDay, scanDailyTaskTransfers } from "../src/lib/contracts/dailyTaskChecks.ts";

const wallet = "0x1111111111111111111111111111111111111111";
const card = "0x2222222222222222222222222222222222222222";
const gnrm = "0x271b01cc11032a4e23f0200f8f57eb45176ab491";
const stake = "0x7efdd2724910ed0e0614fa0c084eabd30c644c1d";
const pool = "0x72d3338600cf47766e4f9e435be4879593870181";
const transfer = keccak256(toHex("Transfer(address,address,uint256)"));
const hash = "0x1234";
const midnight = 86_400n;
const log = (address, from, amount = 0n, transactionHash = hash) => ({
  address, transactionHash, topics: [transfer, pad(from), pad(wallet)], data: toHex(amount, { size: 32 }),
});
const client = (overrides = {}) => ({
  getBlock: async ({ blockNumber = 19n }) => ({
    number: blockNumber, timestamp: midnight + (blockNumber - 10n) * 2n,
  }),
  getTransactionReceipt: async () => ({ logs: [] }),
  request: async () => [],
  ...overrides,
});

test("finds the exact UTC boundary even when the block-time guess is wrong", async () => {
  const clocks = client({ getBlock: async ({ blockNumber }) => ({ timestamp: midnight + (blockNumber - 10n) * 3n }) });
  assert.equal(await firstBlockOfUtcDay(clocks, 19n, midnight + 27n), 10n);
  assert.equal(await firstBlockOfUtcDay(clocks, 10n, midnight), 10n);
});

test("combines the transfer filters and ignores purchases without the pool in the receipt", async () => {
  const receipts = [];
  const rpc = client({
    async request({ params: [filter] }) {
      assert.deepEqual(filter.address, [card, gnrm, stake]);
      assert.deepEqual(filter.topics, [transfer, null, pad(wallet)]);
      assert.equal(BigInt(filter.fromBlock), 10n);
      return [
        log(card, zeroAddress),
        log(stake, zeroAddress),
        log(gnrm, card, 40_000n * 10n ** 18n, "0x0001"),
        log(gnrm, card, 16_000n * 10n ** 18n),
        log(gnrm, card, 14_000n * 10n ** 18n),
      ];
    },
    async getTransactionReceipt({ hash: requested }) {
      receipts.push(requested);
      return { logs: requested === hash ? [log(gnrm, pool)] : [log(gnrm, card)] };
    },
  });
  assert.deepEqual(await scanDailyTaskTransfers(rpc, wallet, card, true, 10n), {
    minted: "verified", staked: "verified", bought: "verified",
  });
  assert.deepEqual(receipts, ["0x0001", hash]);
});

test("retries a request-limit response and never leaves a gap when shrinking the log range", async () => {
  const scanned = [];
  let limited = false;
  const rpc = client({
    async request({ params: [{ fromBlock, toBlock, address }] }) {
      assert.deepEqual(address, [card]);
      const from = BigInt(fromBlock), to = BigInt(toBlock);
      if (to - from >= 5n) throw new Error("Block range exceeds provider limit");
      if (!limited) {
        limited = true;
        throw new Error("request limit reached");
      }
      scanned.push([from, to]);
      return to === 19n ? [log(card, zeroAddress)] : [];
    },
  });
  assert.equal((await scanDailyTaskTransfers(rpc, wallet, card, false, 10n)).minted, "verified");
  assert.deepEqual(scanned, [[10n, 14n], [15n, 19n]]);
});
