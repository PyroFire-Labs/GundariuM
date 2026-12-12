import type { ExpHistoryRecord } from "@/lib/expHistoryStore";

// Base block 68,306,988 was observed at 2026-12-09 21:29:33 UTC.
// Later legacy contract confirmations cannot earn social sharing EXP.
export const LAST_LEGACY_SHARE_BLOCK = 68_306_988n;
export const LAST_LEGACY_SHARE_DAY = "2026-12-09";

export interface LegacyShareScan {
  fromBlock: bigint;
  toBlock: bigint;
  mode: "append" | "trim";
}

export function planLegacyShareScan(
  record: ExpHistoryRecord,
  chainTip: bigint,
  maxBlocks: bigint
): LegacyShareScan | null {
  const cursor = BigInt(record.lastLegacyShareBlock ?? record.lastScannedBlock);
  if (cursor <= LAST_LEGACY_SHARE_BLOCK) {
    const fromBlock = cursor + 1n;
    const limit = chainTip < LAST_LEGACY_SHARE_BLOCK ? chainTip : LAST_LEGACY_SHARE_BLOCK;
    if (fromBlock > limit) return null;
    const batchEnd = cursor + maxBlocks;
    return { fromBlock, toBlock: batchEnd < limit ? batchEnd : limit, mode: "append" };
  }

  // Old caches that already include blocks above the cutoff can be
  // reconciled by subtracting the suffix instead of replaying all history.
  const toBlock = BigInt(record.legacyShareTrim?.throughBlock ?? record.lastScannedBlock);
  if (toBlock > chainTip) return null;
  const firstExcludedBlock = LAST_LEGACY_SHARE_BLOCK + 1n;
  const batchStart = toBlock - maxBlocks + 1n;
  return {
    fromBlock: batchStart > firstExcludedBlock ? batchStart : firstExcludedBlock,
    toBlock,
    mode: "trim",
  };
}

export function applyLegacyShareScan(
  record: ExpHistoryRecord,
  scan: LegacyShareScan,
  dossierShares: number,
  arenaShares: number
) {
  if (scan.mode === "append") {
    record.dossierShareCount += dossierShares;
    record.arenaShareCount += arenaShares;
    record.lastLegacyShareBlock = scan.toBlock.toString();
    return;
  }

  const dossierTrim = (record.legacyShareTrim?.dossierShares ?? 0) + dossierShares;
  const arenaTrim = (record.legacyShareTrim?.arenaShares ?? 0) + arenaShares;
  if (scan.fromBlock === LAST_LEGACY_SHARE_BLOCK + 1n ||
      (dossierTrim >= record.dossierShareCount && arenaTrim >= record.arenaShareCount)) {
    record.dossierShareCount = Math.max(0, record.dossierShareCount - dossierTrim);
    record.arenaShareCount = Math.max(0, record.arenaShareCount - arenaTrim);
    record.lastLegacyShareBlock = LAST_LEGACY_SHARE_BLOCK.toString();
    delete record.legacyShareTrim;
    return;
  }

  // Publish the reconciled counters together after the entire suffix is checked.
  record.legacyShareTrim = {
    throughBlock: (scan.fromBlock - 1n).toString(),
    dossierShares: dossierTrim,
    arenaShares: arenaTrim,
  };
}
