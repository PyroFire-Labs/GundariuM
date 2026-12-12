import assert from "node:assert/strict";
import test from "node:test";
import { applyLegacyShareScan, LAST_LEGACY_SHARE_BLOCK as CUTOFF, planLegacyShareScan } from "../src/lib/legacyShareExp.ts";

function history(lastBlock) {
  return {
    lastScannedBlock: String(lastBlock),
    gnrmBuyTotalsByDay: { "20796": "30000000000000000000000" },
    stakeNetByDay: {},
    checkedInDaysByWeek: {},
    dossierShareCount: 12,
    arenaShareCount: 4,
  };
}

test("a legacy share scan accrues through the cutoff and never after it", () => {
  const record = history(CUTOFF - 2n);
  const scan = planLegacyShareScan(record, CUTOFF + 10n, 50_000n);
  assert.deepEqual(scan, { fromBlock: CUTOFF - 1n, toBlock: CUTOFF, mode: "append" });
  applyLegacyShareScan(record, scan, 1, 2);
  assert.equal(record.dossierShareCount, 13);
  assert.equal(record.arenaShareCount, 6);
  assert.equal(record.lastLegacyShareBlock, String(CUTOFF));
  record.lastScannedBlock = String(CUTOFF + 10n);
  assert.equal(planLegacyShareScan(record, CUTOFF + 20n, 50_000n), null);
  assert.equal(planLegacyShareScan(history(CUTOFF), CUTOFF + 20n, 50_000n), null);
});

test("a stale legacy cache subtracts exactly the post-cutoff suffix", () => {
  const record = history(CUTOFF + 5n);
  const scan = planLegacyShareScan(record, CUTOFF + 10n, 50_000n);
  assert.deepEqual(scan, { fromBlock: CUTOFF + 1n, toBlock: CUTOFF + 5n, mode: "trim" });
  applyLegacyShareScan(record, scan, 2, 1);
  assert.equal(record.dossierShareCount, 10);
  assert.equal(record.arenaShareCount, 3);
  assert.equal(record.lastLegacyShareBlock, String(CUTOFF));
  assert.deepEqual(record.gnrmBuyTotalsByDay, history(CUTOFF).gnrmBuyTotalsByDay);
});

test("a multi-batch trim keeps prior totals intact until reconciliation completes", () => {
  const record = history(CUTOFF + 80_000n);
  const first = planLegacyShareScan(record, CUTOFF + 100_000n, 50_000n);
  assert.deepEqual(first, { fromBlock: CUTOFF + 30_001n, toBlock: CUTOFF + 80_000n, mode: "trim" });
  applyLegacyShareScan(record, first, 1, 1);
  assert.equal(record.dossierShareCount, 12);
  assert.equal(record.arenaShareCount, 4);
  record.lastScannedBlock = String(CUTOFF + 100_000n);
  const next = planLegacyShareScan(record, CUTOFF + 100_000n, 50_000n);
  assert.deepEqual(next, { fromBlock: CUTOFF + 1n, toBlock: CUTOFF + 30_000n, mode: "trim" });
  applyLegacyShareScan(record, next, 1, 0);
  assert.equal(record.dossierShareCount, 10);
  assert.equal(record.arenaShareCount, 3);
  assert.equal(record.legacyShareTrim, undefined);
  assert.equal(planLegacyShareScan(record, CUTOFF + 100_000n, 50_000n), null);
});
