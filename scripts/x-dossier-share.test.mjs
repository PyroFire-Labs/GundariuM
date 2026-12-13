import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { NextRequest } from "next/server.js";

const wallet = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const otherWallet = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const origin = "https://preview.example.com";
const endpoint = origin + "/api/dossier/x-share";
const author = { id: "9876543210987654321", username: "pilot" };
const stateStore = new Map();
const links = new Map();
const earnedDays = new Set();
const reservations = new Map();
const shareCodes = new Map();
const shareCode = "s-aabbccddeeff0011";
let legacyShare = false;

globalThis.xShareTest = {
  wallet,
  get legacyShare() { return legacyShare; },
  stateStore,
  links,
  earnedDays,
  reservations,
  shareCodes,
  shareCode,
};
const mocks = {
  "server-only": "export {};",
  "@/lib/auth": `
    export const SESSION_COOKIE_NAME = "session";
    export const getSessionAddress = async (id) => id === "first" || id === "second" ? globalThis.xShareTest.wallet : null;
  `,
  "@/lib/expHistoryScan": `export const hasLegacyDossierShare = async () => globalThis.xShareTest.legacyShare;`,
  "@/lib/rateLimit": `export const checkRateLimit = async () => ({ allowed: true });`,
  "@/lib/xDossierShareStore": `
    const { stateStore, links, earnedDays, reservations, shareCodes, shareCode } = globalThis.xShareTest;
    export async function getDossierShareCode(wallet) { return shareCodes.get(wallet); }
    export async function getOrCreateDossierShareCode(wallet) {
      if (!shareCodes.has(wallet)) shareCodes.set(wallet, shareCode);
      return shareCodes.get(wallet);
    }
    export async function saveXLinkAttempt(key, value) { stateStore.set(key, value); }
    export async function takeXLinkAttempt(key) {
      const state = stateStore.get(key);
      stateStore.delete(key);
      return state;
    }
    export async function bondXIdentity(wallet, account) { links.set(wallet, account); return true; }
    export async function unbondXIdentity(wallet) { links.delete(wallet); }
    export async function getXIdentity(wallet) { return links.get(wallet); }
    export async function hasXShareToday(wallet, day) { return earnedDays.has(wallet + day); }
    export async function reserveXPublish(wallet, accountId, day, nonce) {
      const key = wallet + day;
      if (links.get(wallet)?.id !== accountId || earnedDays.has(key) || reservations.has(key)) return false;
      reservations.set(key, nonce);
      return true;
    }
    export async function releaseXPublish(wallet, _accountId, day, nonce) {
      const key = wallet + day;
      if (reservations.get(key) === nonce) reservations.delete(key);
    }
    export async function awardXShare(wallet, accountId, _postId, day) {
      if (links.get(wallet)?.id !== accountId) return "link-changed";
      const key = wallet + day;
      if (earnedDays.has(key)) return "already-awarded";
      earnedDays.add(key);
      return "awarded";
    }
  `,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(mocks, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    if (specifier.startsWith("@/")) {
      return { url: new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { verifyDossierPost, xPostId, dossierShareUrl, dossierXIntent } = await import("../src/lib/xDossierShare.ts");
const { GET: status, POST: action } = await import("../src/app/api/dossier/x-share/route.ts");
const { GET: callback } = await import("../src/app/api/dossier/x-share/callback/route.ts");

const fixedDate = new Date("2026-12-10T12:00:00.000Z");
const snowflake = (timestamp) => ((BigInt(timestamp) - 1288834974657n) << 22n).toString();
function makePost(now = fixedDate, overrides = {}) {
  const created = new Date(now.getTime() - 1000);
  const id = snowflake(created.getTime());
  return {
    id,
    author_id: author.id,
    created_at: created.toISOString(),
    edit_history_post_ids: [id],
    entities: { urls: [{ expanded_url: dossierShareUrl(wallet) }] },
    ...overrides,
  };
}

test("accepts direct HTTPS post links and rejects lookalike X domains", () => {
  const { id } = makePost();
  assert.equal(xPostId(`https://x.com/Pilot/status/${id}?s=20`), id);
  assert.equal(xPostId(`https://twitter.com/i/web/status/${id}`), id);
  for (const url of [
    `https://x.com.example.org/pilot/status/${id}`,
    `https://user@x.com/pilot/status/${id}`,
    `https://x.com/pilot/status/${id}/photo/1`,
    `http://x.com/pilot/status/${id}`,
  ]) assert.equal(xPostId(url), null);
});

test("requires the bonded author and owned Dossier URL", () => {
  const post = makePost();
  assert.deepEqual(verifyDossierPost(post, post.id, author.id, wallet, fixedDate), {
    postId: post.id, day: "2026-12-10",
  });
  assert.match(verifyDossierPost(post, post.id, "123", wallet, fixedDate).error, /different X account/);
  assert.match(verifyDossierPost(post, post.id, author.id, otherWallet, fixedDate).error, /your own/);
  const misleading = makePost(fixedDate, { entities: { urls: [{ expanded_url: `https://gundarium.xyz.example.org/dossier/${wallet}` }] } });
  assert.match(verifyDossierPost(misleading, post.id, author.id, wallet, fixedDate).error, /your own/);
});

test("edits share the original post ID and cannot move a post to a new UTC day", () => {
  const post = makePost();
  const sameDayOriginal = snowflake(fixedDate.getTime() - 5_000);
  const yesterday = snowflake(Date.parse("2026-12-09T23:59:59.900Z"));
  assert.deepEqual(verifyDossierPost({ ...post, edit_history_post_ids: [sameDayOriginal, post.id] }, post.id, author.id, wallet, fixedDate), {
    postId: sameDayOriginal, day: "2026-12-10",
  });
  assert.match(verifyDossierPost({ ...post, edit_history_post_ids: [yesterday, post.id] }, post.id, author.id, wallet, fixedDate).error, /today/);
});

function setup(t, publishEnabled = false) {
  const env = {
    X_CLIENT_ID: "test-client",
    X_CLIENT_SECRET: "test-secret",
    X_BEARER_TOKEN: "test-app-bearer",
    X_DOSSIER_REDIRECT_URI: endpoint + "/callback",
    X_DOSSIER_PUBLISH_ENABLED: publishEnabled ? "1" : "0",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : (process.env[key] = previous));
  }
  t.mock.timers.enable({ apis: ["Date"], now: fixedDate });
  stateStore.clear();
  links.clear();
  earnedDays.clear();
  reservations.clear();
  shareCodes.clear();
  legacyShare = false;
}

const postRequest = (data, options = {}) => new NextRequest(endpoint, {
  method: "POST",
  headers: {
    origin: options.origin ?? origin,
    cookie: `session=${options.session ?? "first"}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({ wallet, ...data }),
});
const statusRequest = () => new NextRequest(`${endpoint}?wallet=${wallet}`, {
  headers: { cookie: "session=first" },
});

test("requires a matching signed wallet, same origin and configured host", async (t) => {
  setup(t);
  assert.equal((await action(postRequest({ action: "link", wallet: otherWallet }))).status, 401);
  assert.equal((await action(postRequest({ action: "link" }, { origin: "https://evil.example" }))).status, 403);
  assert.deepEqual(await (await status(new NextRequest("https://other.example.com/api/dossier/x-share"))).json(), { enabled: false });
  const proxied = new NextRequest("http://localhost:3000/api/dossier/x-share", {
    headers: { host: "preview.example.com", "x-forwarded-proto": "https" },
  });
  assert.deepEqual(await (await status(proxied)).json(), { enabled: true, requiresSignIn: true });
});

test("uses PKCE and bonds only with the original wallet session once", async (t) => {
  setup(t);
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/2/oauth2/token") return Response.json({ access_token: "user-token" });
    assert.equal(path, "/2/users/me");
    assert.equal(options.headers.Authorization, "Bearer user-token");
    return Response.json({ data: author });
  });
  async function begin() {
    const response = await action(postRequest({ action: "link" }));
    const { url } = await response.json();
    return new URL(url);
  }
  function finish(state, session = "first") {
    return callback(new NextRequest(`${endpoint}/callback?state=${state}&code=test-code`, {
      headers: { cookie: `session=${session}` },
    }));
  }
  const wrongSession = await begin();
  const expired = await finish(wrongSession.searchParams.get("state"), "second");
  assert.equal(new URL(expired.headers.get("location")).searchParams.get("xShare"), "expired");
  assert.equal(fetch.mock.callCount(), 0);

  const auth = await begin();
  const state = auth.searchParams.get("state");
  assert.equal(auth.origin, "https://x.com");
  assert.equal(auth.searchParams.get("scope"), "tweet.read users.read");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.equal(auth.searchParams.get("code_challenge"), createHash("sha256").update(stateStore.get(state).verifier).digest("base64url"));
  const linked = await finish(state);
  assert.equal(new URL(linked.headers.get("location")).searchParams.get("xShare"), "linked");
  assert.equal(linked.headers.get("Referrer-Policy"), "no-referrer");
  assert.deepEqual(await (await status(statusRequest())).json(), { enabled: true, username: "pilot", earned: false });
  assert.equal(new URL((await finish(state)).headers.get("location")).searchParams.get("xShare"), "expired");
  assert.equal(fetch.mock.callCount(), 2);
});

test("parallel valid claims award one share and later claims skip X lookup", async (t) => {
  setup(t);
  links.set(wallet, author);
  const post = makePost();
  const fetch = t.mock.method(globalThis, "fetch", async (target, options) => {
    assert.equal(target.origin, "https://api.x.com");
    assert.equal(target.pathname, `/2/tweets/${post.id}`);
    assert.equal(target.searchParams.get("post.fields"), "created_at,entities");
    assert.equal(options.headers.Authorization, "Bearer test-app-bearer");
    return Response.json({ data: post });
  });
  const claim = () => action(postRequest({ action: "claim", url: `https://x.com/pilot/status/${post.id}` }));
  const responses = await Promise.all([claim(), claim()]);
  const claims = await Promise.all(responses.map((response) => response.json()));
  assert.equal(claims.filter((result) => result.awarded).length, 1);
  assert.equal(claims.reduce((sum, result) => sum + (result.exp ?? 0), 0), 8);
  const lookups = fetch.mock.callCount();
  assert.deepEqual(await (await claim()).json(), { earned: true, awarded: false });
  assert.equal(fetch.mock.callCount(), lookups);
  assert.deepEqual(await (await status(statusRequest())).json(), { enabled: true, username: "pilot", earned: true });
  await action(postRequest({ action: "unlink" }));
  assert.deepEqual(await (await status(statusRequest())).json(), { enabled: true, username: null, earned: true });
  t.mock.timers.setTime(fixedDate.getTime() + 86_400_000);
  assert.equal((await (await status(statusRequest())).json()).earned, false);
});

test("legacy cutoff-day credit counts toward the same daily limit", async (t) => {
  setup(t);
  legacyShare = true;
  links.set(wallet, author);
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("must skip paid read"));
  const { id } = makePost();
  const result = await action(postRequest({ action: "claim", url: `https://x.com/pilot/status/${id}` }));
  assert.deepEqual(await result.json(), { earned: true, awarded: false });
  assert.equal(fetch.mock.callCount(), 0);
});

test("accepts X's documented legacy lookup fields and edit history", async (t) => {
  setup(t);
  links.set(wallet, author);
  const { edit_history_post_ids, ...post } = makePost();
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.searchParams.has("post.fields")) return Response.json({ data: { id: post.id } });
    assert.match(url.searchParams.get("tweet.fields"), /author_id/);
    return Response.json({ data: { ...post, edit_history_tweet_ids: edit_history_post_ids } });
  });
  const response = await action(postRequest({ action: "claim", url: `https://x.com/pilot/status/${post.id}` }));
  assert.deepEqual(await response.json(), { earned: true, awarded: true, exp: 8 });
  assert.equal(fetch.mock.callCount(), 2);
});

test("prefills an editable X post with a short Dossier link", () => {
  const intent = new URL(dossierXIntent(shareCode, 2142));
  assert.equal(intent.origin + intent.pathname, "https://x.com/intent/tweet");
  assert.equal(intent.searchParams.get("url"), dossierShareUrl(shareCode));
  assert.ok(!intent.href.includes(wallet));
  assert.match(intent.searchParams.get("text"), /2,142 EXP in GundariuM/);
  const edited = new URL(dossierXIntent(shareCode, 2142, { text: "  My new Dossier.  " }));
  assert.equal(edited.searchParams.get("text"), "My new Dossier.");
  assert.equal(edited.searchParams.get("url"), dossierShareUrl(shareCode));
  assert.ok(!edited.searchParams.has("paid_partnership"));
  assert.equal(new URL(dossierXIntent(wallet)).searchParams.get("url"), "https://gundarium.xyz/dossier");
  const original = new URL(dossierXIntent(shareCode, 2142, { publicWallet: wallet }));
  assert.equal(original.searchParams.get("url"), dossierShareUrl(wallet));
});

test("checks the linked account's public posts without requiring a link", async (t) => {
  setup(t);
  links.set(wallet, author);
  const wrongAuthor = makePost(fixedDate, { author_id: "4242" });
  const valid = makePost(new Date(fixedDate.getTime() - 20_000));
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://api.x.com");
    assert.equal(url.pathname, `/2/users/${author.id}/tweets`);
    assert.equal(url.searchParams.get("start_time"), "2026-12-10T00:00:00Z");
    assert.equal(url.searchParams.get("max_results"), "5");
    assert.equal(url.searchParams.get("post.fields"), "created_at,entities");
    assert.equal(options.headers.Authorization, "Bearer test-app-bearer");
    return Response.json({ data: [wrongAuthor, valid] });
  });
  const check = () => action(postRequest({ action: "claim-recent" }));
  assert.deepEqual(await (await check()).json(), { earned: true, awarded: true, exp: 8 });
  assert.deepEqual(await (await check()).json(), { earned: true, awarded: false });
  assert.equal(fetch.mock.callCount(), 1);
});

test("a regular Dossier post can also earn EXP through its direct X link", async (t) => {
  setup(t);
  links.set(wallet, author);
  const post = makePost(fixedDate, { paid_partnership: false });
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: post }));
  const result = await action(postRequest({ action: "claim", url: "https://x.com/pilot/status/" + post.id }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { earned: true, awarded: true, exp: 8 });
  assert.equal((await (await status(statusRequest())).json()).earned, true);
});

test("creates the same short link for a signed wallet without contacting X", async (t) => {
  setup(t);
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("must skip X"));
  const first = await action(postRequest({ action: "prepare-share" }));
  const second = await action(postRequest({ action: "prepare-share" }));
  assert.deepEqual(await first.json(), { shareCode, startedAt: fixedDate.getTime() });
  assert.deepEqual(await second.json(), { shareCode, startedAt: fixedDate.getTime() });
  assert.equal((await action(postRequest({ action: "prepare-share", wallet: otherWallet }))).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});

test("automatic checks match the wallet's short link and limit the timeline to the sharing window", async (t) => {
  setup(t);
  links.set(wallet, author);
  shareCodes.set(wallet, shareCode);
  const matching = makePost(fixedDate, { entities: { urls: [{ expanded_url: dossierShareUrl(shareCode) }] } });
  const different = makePost(new Date(fixedDate.getTime() - 1000), {
    entities: { urls: [{ expanded_url: dossierShareUrl("s-ffffffffffffffff") }] },
  });
  const since = fixedDate.getTime() - 20_500;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.searchParams.get("start_time"), "2026-12-10T11:59:39Z");
    return Response.json({ data: [different, matching] });
  });
  const response = await action(postRequest({ action: "claim-recent", since }));
  assert.deepEqual(await response.json(), { earned: true, awarded: true, exp: 8 });
  assert.match(verifyDossierPost(matching, matching.id, author.id, otherWallet, fixedDate, "s-bbbbbbbbbbbbbbbb").error, /your own/);
});

async function startPublish(text = "My Frame-Runner Dossier") {
  const response = await action(postRequest({ action: "publish", text }));
  assert.equal(response.status, 200, "publishing should start");
  return new URL((await response.json()).url);
}

async function finishPublish(authorization, params = "&code=test-code") {
  const state = authorization.searchParams.get("state");
  const response = await callback(new NextRequest(endpoint + "/callback?state=" + state + params, {
    headers: { cookie: "session=first" },
  }));
  return new URL(response.headers.get("location")).searchParams;
}

function mockPublisher(t, createPost, account = { ...author, protected: false }) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://api.x.com");
    if (target.pathname === "/2/oauth2/token") {
      return Response.json({ access_token: "test-user-access" });
    }
    assert.equal(options.headers.Authorization, "Bearer test-user-access");
    if (target.pathname === "/2/users/me") {
      assert.equal(target.searchParams.get("user.fields"), "protected");
      return Response.json({ data: account });
    }
    assert.equal(target.pathname, "/2/tweets");
    assert.equal(options.method, "POST");
    return createPost(JSON.parse(options.body));
  });
}

test("publishing uses the signed wallet in the original link only when explicitly selected", async (t) => {
  setup(t, true);
  links.set(wallet, author);
  const response = await action(postRequest({
    action: "publish", text: "My Dossier", useWalletLink: true, publicWallet: otherWallet,
  }));
  assert.equal(response.status, 200);
  const { url } = await response.json();
  const state = new URL(url).searchParams.get("state");
  assert.equal(stateStore.get(state).publish.text, "My Dossier\n" + dossierShareUrl(wallet));
});

test("direct publishing is disabled unless enabled on the server", async (t) => {
  setup(t);
  links.set(wallet, author);
  const response = await action(postRequest({ action: "publish", text: "My Dossier" }));
  assert.equal(response.status, 403);
  assert.equal(stateStore.size, 0);
});

test("publishes the reviewed Dossier with disclosure and credits EXP exactly once", async (t) => {
  setup(t, true);
  links.set(wallet, author);
  const id = makePost().id;
  const createPost = t.mock.fn((payload) => {
    assert.deepEqual(payload, {
      text: "My post\nhttps://gundarium.xyz/dossier/" + shareCode,
      paid_partnership: true,
    });
    return Response.json({ data: { id } }, { status: 201 });
  });
  mockPublisher(t, createPost);
  const first = await startPublish("My post");
  const second = await startPublish("My post");
  assert.equal(first.searchParams.get("scope"), "tweet.read users.read tweet.write");
  assert.equal((await (await status(statusRequest())).json()).publishEnabled, true);
  const results = await Promise.all([finishPublish(first), finishPublish(second)]);
  assert.deepEqual(results.map((result) => result.get("xShare")).sort(), ["publish-limited", "published"]);
  assert.equal(results.find((result) => result.has("xPost")).get("xPost"), id);
  assert.equal(createPost.mock.callCount(), 1);
  assert.equal((await finishPublish(first)).get("xShare"), "expired");
  assert.equal((await (await status(statusRequest())).json()).earned, true);
});

test("stops before writing when the user cancels or selects another X account", async (t) => {
  setup(t, true);
  links.set(wallet, author);
  const createPost = t.mock.fn(() => assert.fail("must skip writing to X"));
  mockPublisher(t, createPost, { id: "123", username: "other", protected: false });
  const cancelled = await finishPublish(await startPublish(), "&error=access_denied");
  assert.equal(cancelled.get("xShare"), "publish-cancelled");
  const wrongAccount = await finishPublish(await startPublish());
  assert.equal(wrongAccount.get("xShare"), "publish-account");
  assert.equal(createPost.mock.callCount(), 0);
  assert.equal(earnedDays.size, 0);
});

test("stops before writing when the linked account has protected posts", async (t) => {
  setup(t, true);
  links.set(wallet, author);
  const createPost = t.mock.fn(() => assert.fail("must skip writing to X"));
  mockPublisher(t, createPost, { ...author, protected: true });
  assert.equal((await finishPublish(await startPublish())).get("xShare"), "publish-private");
  assert.equal(createPost.mock.callCount(), 0);
  assert.equal(earnedDays.size, 0);
});

test("lets users retry definitive X rejections and guards against retrying an uncertain write", async (t) => {
  setup(t, true);
  links.set(wallet, author);
  const send = t.mock.fn(() => {
    if (send.mock.callCount() === 0) return new Response(null, { status: 402 });
    throw new Error("connection dropped");
  });
  mockPublisher(t, send);
  assert.equal((await finishPublish(await startPublish())).get("xShare"), "publish-credits");
  assert.equal((await finishPublish(await startPublish())).get("xShare"), "publish-unknown");
  assert.equal((await finishPublish(await startPublish())).get("xShare"), "publish-limited");
  assert.equal(send.mock.callCount(), 2);
  assert.equal(earnedDays.size, 0);
});
