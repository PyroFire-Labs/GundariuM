import type { NextRequest } from "next/server";
import type { Address } from "viem";
import { getSessionAddress, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hasLegacyDossierShare } from "@/lib/expHistoryScan";
import { checkRateLimit } from "@/lib/rateLimit";
import { dossierShareUrl, X_DOSSIER_PUBLISH_TEXT_LIMIT, X_DOSSIER_SHARE_EXP, utcShareDay, verifyDossierPost, xPostId } from "@/lib/xDossierShare";
import { loadPublicXPost, loadRecentXPosts, xAuthorization, xDossierConfig } from "@/lib/xDossierProvider";
import { awardXShare, getDossierShareCode, getOrCreateDossierShareCode, getXIdentity, hasXShareToday, saveXLinkAttempt, unbondXIdentity } from "@/lib/xDossierShareStore";

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function walletSession(request: NextRequest, activeWallet: unknown) {
  const sessionId = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId || typeof activeWallet !== "string" || !/^0x[a-fA-F0-9]{40}$/.test(activeWallet)) return null;
  const wallet = activeWallet.toLowerCase() as Address;
  return (await getSessionAddress(sessionId))?.toLowerCase() === wallet ? { wallet, sessionId } : null;
}

async function alreadyEarned(wallet: Address, day: string) {
  return await hasXShareToday(wallet, day) || await hasLegacyDossierShare(wallet, day);
}

async function verifyShare(
  config: NonNullable<ReturnType<typeof xDossierConfig>>,
  authorId: string,
  wallet: Address,
  postId?: string,
  since?: number,
) {
  const shareCode = await getDossierShareCode(wallet);
  if (postId) {
    const post = await loadPublicXPost(config, postId);
    return post
      ? verifyDossierPost(post, postId, authorId, wallet, new Date(), shareCode)
      : { error: "X couldn’t find that public post." };
  }

  for (const post of await loadRecentXPosts(config, authorId, since)) {
    if (!post?.id) continue;
    const proof = verifyDossierPost(post, post.id, authorId, wallet, new Date(), shareCode);
    if ("postId" in proof) return proof;
  }
  return { error: "No eligible X post found yet. Try the direct post link." };
}

export async function GET(request: NextRequest) {
  const config = xDossierConfig(request);
  if (!config) return json({ enabled: false });
  const session = await walletSession(request, request.nextUrl.searchParams.get("wallet"));
  if (!session) return json({ enabled: true, requiresSignIn: true });

  try {
    const [identity, earned] = await Promise.all([
      getXIdentity(session.wallet),
      alreadyEarned(session.wallet, utcShareDay()),
    ]);
    return json({
      enabled: true, username: identity?.username ?? null, earned,
      ...(config.publishEnabled ? { publishEnabled: true } : {}),
    });
  } catch {
    return json({ error: "Couldn’t load your X sharing status. Try again." }, 503);
  }
}

export async function POST(request: NextRequest) {
  const config = xDossierConfig(request);
  if (!config) return json({ error: "X sharing EXP is unavailable on this site." }, 503);
  if (request.headers.get("origin") !== config.origin) {
    return json({ error: "Open GundariuM to manage your X connection." }, 403);
  }
  const body = await request.json().catch(() => null);
  const session = await walletSession(request, body?.wallet);
  if (!session) return json({ error: "Sign in with your connected wallet first." }, 401);
  const { wallet, sessionId } = session;

  try {
    if (body.action === "link") {
      const limit = await checkRateLimit(`x-dossier-link:${wallet}`, 6, 60_000);
      if (!limit.allowed) return json({ error: "Too many link attempts. Try again shortly." }, 429);
      const { state, verifier, url } = xAuthorization(config);
      await saveXLinkAttempt(state, { wallet, sessionId, verifier });
      return json({ url });
    }

    if (body.action === "prepare-share") {
      const limit = await checkRateLimit(`x-dossier-prepare:${wallet}`, 6, 60_000);
      if (!limit.allowed) return json({ error: "Too many share attempts. Try again shortly." }, 429);
      const shareCode = await getOrCreateDossierShareCode(wallet);
      return json({ shareCode, startedAt: Date.now() });
    }

    if (body.action !== "unlink" && body.action !== "claim" && body.action !== "claim-recent" && body.action !== "publish") {
      return json({ error: "Invalid action." }, 400);
    }
    const identity = await getXIdentity(wallet);
    if (!identity) return json({ error: "Connect your X account first." }, 409);
    if (body.action === "unlink") {
      await unbondXIdentity(wallet, identity);
      return json({ unlinked: true });
    }

    if (body.action === "publish") {
      if (!config.publishEnabled) return json({ error: "Publishing from GundariuM is unavailable here." }, 403);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > X_DOSSIER_PUBLISH_TEXT_LIMIT) {
        return json({ error: `Enter between 1 and ${X_DOSSIER_PUBLISH_TEXT_LIMIT} characters for your X post.` }, 400);
      }
      if (await alreadyEarned(wallet, utcShareDay())) {
        return json({ error: "Today’s Dossier share already earned EXP." }, 409);
      }
      const limit = await checkRateLimit(`x-dossier-publish:${wallet}`, 6, 60_000);
      if (!limit.allowed) return json({ error: "Too many publish attempts. Try again shortly." }, 429);
      const identifier = body.useWalletLink === true ? wallet : await getOrCreateDossierShareCode(wallet);
      const { state, verifier, url } = xAuthorization(config, true);
      await saveXLinkAttempt(state, {
        wallet, sessionId, verifier,
        publish: { accountId: identity.id, text: `${text}\n${dossierShareUrl(identifier)}` },
      });
      return json({ url });
    }

    const postId = body.action === "claim" ? xPostId(body.url) : undefined;
    if (postId === null) return json({ error: "Paste the direct link to your public X post." }, 400);
    const dayBeforeLookup = utcShareDay();
    if (await alreadyEarned(wallet, dayBeforeLookup)) return json({ earned: true, awarded: false });
    const limit = await checkRateLimit(`x-dossier-claim:${wallet}`, 6, 60_000);
    if (!limit.allowed) return json({ error: "Too many verification attempts. Try again shortly." }, 429);

    const proof = await verifyShare(config, identity.id, wallet, postId, body.action === "claim-recent" ? body.since : undefined);
    if ("error" in proof) return json(proof, 422);
    if (proof.day !== dayBeforeLookup && await hasLegacyDossierShare(wallet, proof.day)) {
      return json({ earned: true, awarded: false });
    }
    const award = await awardXShare(wallet, identity.id, proof.postId, proof.day);
    if (award === "link-changed") return json({ error: "Your X connection changed. Try again." }, 409);
    if (award === "account-used") return json({ error: "This X account already earned EXP today with another wallet." }, 409);
    if (award === "post-used") return json({ error: "That post has already earned EXP." }, 409);
    return json({ earned: true, awarded: award === "awarded", exp: award === "awarded" ? X_DOSSIER_SHARE_EXP : 0 });
  } catch {
    return json({ error: "Couldn’t complete X verification. Try again shortly." }, 503);
  }
}
