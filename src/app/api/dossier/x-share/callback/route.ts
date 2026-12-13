import { NextRequest, NextResponse } from "next/server";
import { getSessionAddress, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hasLegacyDossierShare } from "@/lib/expHistoryScan";
import { loadXIdentity, publishXPost, xDossierConfig } from "@/lib/xDossierProvider";
import { utcShareDay, xPostDay } from "@/lib/xDossierShare";
import { awardXShare, bondXIdentity, releaseXPublish, reserveXPublish, takeXLinkAttempt } from "@/lib/xDossierShareStore";

type CallbackResult = "linked" | "cancelled" | "used" | "expired" | "failed" | "published" |
  "publish-cancelled" | "publish-failed" | "publish-account" | "publish-private" | "publish-limited" |
  "publish-credits" | "publish-unknown" | "publish-uncredited";

export async function GET(request: NextRequest) {
  const config = await xDossierConfig(request);
  if (!config) return new Response("X linking is unavailable on this site.", { status: 503 });
  const back = (result: CallbackResult, postId?: string) => {
    const target = new URL("/tasks", config.redirectUri);
    target.searchParams.set("xShare", result);
    if (postId) target.searchParams.set("xPost", postId);
    const response = NextResponse.redirect(target, 303);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };

  const state = request.nextUrl.searchParams.get("state");
  if (!state || !/^[\w-]{43}$/.test(state)) return back("expired");
  let publishing = false;
  try {
    const attempt = await takeXLinkAttempt(state);
    const sessionId = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!attempt || !sessionId || sessionId !== attempt.sessionId ||
        (await getSessionAddress(sessionId))?.toLowerCase() !== attempt.wallet) return back("expired");
    const { wallet, verifier, publish } = attempt;
    publishing = !!publish;
    if (request.nextUrl.searchParams.has("error")) return back(publish ? "publish-cancelled" : "cancelled");
    const code = request.nextUrl.searchParams.get("code");
    if (!code || code.length > 2048 || (publish && !config.publishEnabled)) {
      return back(publish ? "publish-failed" : "failed");
    }
    const { identity, accessToken, isPublic } = await loadXIdentity(config, code, verifier, publishing);
    if (!publish) return back(await bondXIdentity(wallet, identity) ? "linked" : "used");
    if (identity.id !== publish.accountId) return back("publish-account");
    if (!isPublic) return back("publish-private");

    const { accountId, text } = publish;
    const day = utcShareDay();
    if (await hasLegacyDossierShare(wallet, day) || !(await reserveXPublish(wallet, accountId, day, state))) {
      return back("publish-limited");
    }

    let result: Awaited<ReturnType<typeof publishXPost>>;
    try {
      result = await publishXPost(accessToken, text);
    } catch {
      // A transport failure can occur after X has created the post.
      return back("publish-unknown");
    }
    if ("rejection" in result) {
      await releaseXPublish(wallet, accountId, day, state).catch(() => {});
      return back(result.rejection === "credits" ? "publish-credits" : "publish-failed");
    }

    const { postId } = result;
    try {
      const postedDay = xPostDay(postId);
      if (postedDay !== day && await hasLegacyDossierShare(wallet, postedDay)) {
        return back("published", postId);
      }
      const award = await awardXShare(wallet, accountId, postId, postedDay);
      return back(award === "awarded" || award === "already-awarded" ? "published" : "publish-uncredited", postId);
    } catch {
      return back("publish-uncredited", postId);
    }
  } catch {
    return back(publishing ? "publish-failed" : "failed");
  }
}
