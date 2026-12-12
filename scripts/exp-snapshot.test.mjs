import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeWalletExp } from "../src/lib/contracts/expSnapshot.ts";

const streak = [1n, 12n, 31n, 20_795n, 1n];

test("EXP includes lifetime bonuses as well as the streak, check-ins, and owned cards", () => {
  assert.deepEqual(summarizeWalletExp(streak, 23n, 1_366, false), {
    currentStreak: 1,
    mintedCount: 23,
    lastCheckInDay: 20_795,
    totalExp: 2_106,
    syncing: false,
  });
});

test("loading distinguishes an unknown history from a saved score that is still syncing", () => {
  const initial = summarizeWalletExp(streak, 23n, null, true);
  assert.equal(initial.totalExp, null);
  assert.equal(initial.syncing, true);
  const saved = summarizeWalletExp(streak, 23n, 1_366, true);
  assert.equal(saved.totalExp, 2_106);
  assert.equal(saved.syncing, true);
  assert.equal(summarizeWalletExp([0n, 0n, 0n, 0n, 0n], 0n, 0, false).totalExp, 0);
});

test("a confirmed check-in changes the total using the updated streak snapshot", () => {
  const next = summarizeWalletExp([2n, 12n, 32n, 20_796n, 2n], 23n, 1_366, false);
  assert.equal(next.totalExp, 2_121);
});
