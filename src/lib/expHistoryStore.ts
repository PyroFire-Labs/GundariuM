/**
 * Per-wallet EXP-history cache — server-side only.
 *
 * Backs /api/exp-history. Each record accumulates raw per-day/per-week
 * on-chain totals plus the last block scanned, so every request after
 * the first only needs to scan the delta since lastScannedBlock instead
 * of replaying a wallet's entire history — the mistake that tripped the
 * public RPC's rate limit when useExpHistory did the scan client-side.
 */

import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

export interface ExpHistoryRecord {
  revision?: string;
  lastScannedBlock: string;
  /** Latest Base block scanned for shares under the relaunch cutoff. */
  lastLegacyShareBlock?: string;
  legacyShareTrim?: {
    throughBlock: string;
    dossierShares: number;
    arenaShares: number;
  };
  /** UTC day (as string) -> total pool-sourced GNRM bought that day (bigint as string) */
  gnrmBuyTotalsByDay: Record<string, string>;
  /** UTC day (as string) -> net stGNRM minted minus burned that day (bigint as string, can be negative) */
  stakeNetByDay: Record<string, string>;
  dossierShareCount: number;
  arenaShareCount: number;
  /** rolling week (day/7, as string) -> distinct UTC days checked in that week */
  checkedInDaysByWeek: Record<string, string[]>;
}

function keys(address: string): [current: string, legacy: string] {
  return [`expHistory:v2:${address}`, `expHistory:${address}`];
}

export async function getExpHistoryRecord(address: string): Promise<ExpHistoryRecord | null> {
  try {
    const [current, legacy] = await redis.mget<[ExpHistoryRecord | null, ExpHistoryRecord | null]>(...keys(address));
    return current ?? legacy;
  } catch (err) {
    console.error("getExpHistoryRecord failed:", err);
    return null;
  }
}

export async function setExpHistoryRecord(address: string, record: ExpHistoryRecord): Promise<boolean> {
  const [current] = keys(address);
  const updated = await redis.eval<[string, string], number>(
    `local current = redis.call("GET", KEYS[1])
     local revision = current and cjson.decode(current).revision or ""
     if revision ~= ARGV[1] then return 0 end
     redis.call("SET", KEYS[1], ARGV[2])
     return 1`,
    [current],
    [record.revision ?? "", JSON.stringify({ ...record, revision: randomUUID() })]
  );
  return updated === 1;
}
