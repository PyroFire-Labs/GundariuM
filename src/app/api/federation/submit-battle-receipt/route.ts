import type { NextRequest } from "next/server";
import { ARENA_PLAYTEST_HOST, submitPrivateKeeperReceipt } from "@/lib/federation/privateKeeperReceipt";
import { replayBattle } from "@/lib/battle/deterministicSim";
import { computeProofHash } from "@/lib/federation/proofHash";
import { submitBattleReceipt } from "@/lib/federation/warperKeeperClient";
import { handleBattleReceiptRequest } from "@/lib/federation/battleReceiptHandler";

export const maxDuration = 10;

/**
 * Private playtest admission and legacy paper-only artifact construction.
 * Arena fires this request after battle completion and ignores its response.
 * The handler derives the result with the unchanged simulator and proof hash.
 */
export async function POST(req: NextRequest): Promise<Response> {
  if (process.env.GUNDARIUM_PUBLIC_DEMO === "1") {
    return Response.json({ submitted: false, deliveryStatus: "not_configured" }, { status: 503 });
  }

  const signingConfig = process.env.ARENA_PLAYTEST_ADMISSION_SIGN;
  if (process.env.GUNDARIUM_PRIVATE_PLAYTEST === "1") {
    if (!signingConfig) {
      return Response.json({ submitted: false, deliveryStatus: "not_configured" }, { status: 503 });
    }
    const { getPlaytestSessionAddress, SESSION_COOKIE_NAME } = await import("@/lib/auth");
    return submitPrivateKeeperReceipt(req, {
      signingConfig,
      sessionId: req.cookies.get(SESSION_COOKIE_NAME)?.value,
      getSessionAddress: id => getPlaytestSessionAddress(id, ARENA_PLAYTEST_HOST),
    });
  }
  return handleBattleReceiptRequest(req, {
    replayBattle,
    computeProofHash,
    submitBattleReceipt,
    // Do not initialize Redis when the worker configuration gate is closed.
    checkRateLimit: async (key, limit, windowMs) => {
      const { checkRateLimit } = await import("@/lib/rateLimit");
      return checkRateLimit(key, limit, windowMs);
    },
  });
}
