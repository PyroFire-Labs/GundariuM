/**
 * GET /api/exp-history?address=0x...
 *
 * Thin wrapper around updateExpHistory (src/lib/expHistoryScan.ts), the
 * incrementally-cached scan shared with refresh-leaderboard so both
 * surfaces agree on the same EXP total for a given wallet.
 */

import { NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { base, baseSepolia } from "viem/chains";
import type { Address } from "viem";
import { expHistoryPublicClient, getSavedExpHistory, updateExpHistory } from "@/lib/expHistoryScan";
import { DAILY_CHECKIN_ABI } from "@/lib/contracts/abis/DailyCheckIn";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts, isPlaceholder } from "@/lib/contracts/addresses";
import { summarizeWalletExp } from "@/lib/contracts/expSnapshot";
import { TARGET_CHAIN_ID } from "@/lib/targetChain";

const sepolia = createPublicClient({
  chain: baseSepolia,
  transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC || undefined),
});

function clientFor(network: number) {
  return network === base.id ? expHistoryPublicClient : sepolia;
}

export const maxDuration = 60;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const addressParam = searchParams.get("address");
  if (!addressParam || !/^0x[a-fA-F0-9]{40}$/.test(addressParam)) {
    return NextResponse.json({ error: "invalid address" }, { status: 400 });
  }
  const address = addressParam.toLowerCase() as Address;
  const network = Number(searchParams.get("network") ?? TARGET_CHAIN_ID);
  if (network !== base.id && network !== baseSepolia.id) {
    return NextResponse.json({ error: "unsupported network" }, { status: 400 });
  }
  const { gunplaCard } = getContracts(network);
  const { dailyCheckIn } = getContracts(TARGET_CHAIN_ID);

  try {
    const cachedOnly = searchParams.get("cached") === "1";
    const historyRequest = cachedOnly
      ? getSavedExpHistory(address).then((saved) => ({ ...saved, bonusExp: saved?.bonusExp ?? null, syncing: true }))
      : updateExpHistory(address);
    const [streak, cards, history] = await Promise.all([
      isPlaceholder(dailyCheckIn) ? [0n, 0n, 0n, 0n, 0n] as const : clientFor(TARGET_CHAIN_ID).readContract({
        address: dailyCheckIn,
        abi: DAILY_CHECKIN_ABI,
        functionName: "getStreak",
        args: [address],
      }),
      clientFor(network).readContract({
        address: gunplaCard,
        abi: GUNPLA_CARD_ABI,
        functionName: "balanceOf",
        args: [address],
      }),
      historyRequest,
    ]);
    return NextResponse.json({
      ...history,
      ...summarizeWalletExp(streak, cards, history.bonusExp, history.syncing),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("EXP snapshot unavailable", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: "Couldn’t load EXP. Try again shortly." }, { status: 503 });
  }
}
