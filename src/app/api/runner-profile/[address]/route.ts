import { NextResponse } from "next/server";
import { lookupRunnerIdentity } from "@/lib/runnerIdentity";
import { getLineup } from "@/lib/lineupStore";
import { emptyRunnerProfile } from "@/types/runner";

export const revalidate = 1800; // 30 minutes

function isValidAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(addr);
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  if (!isValidAddress(address)) {
    return NextResponse.json(
      { error: "Invalid address format" },
      { status: 400 }
    );
  }

  const normalized = address.toLowerCase();
  const [identity, lineup] = await Promise.all([
    lookupRunnerIdentity(normalized),
    getLineup(normalized),
  ]);
  return NextResponse.json(
    { ...emptyRunnerProfile(normalized), ...identity, lineup },
    { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } },
  );
}
