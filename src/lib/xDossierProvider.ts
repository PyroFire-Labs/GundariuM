import { createHash, randomBytes } from "node:crypto";
import { readRuntimeSecrets } from "@/lib/dopplerRuntime";
import { utcShareDay, X_DOSSIER_CALLBACK_PATH, type XPost } from "@/lib/xDossierShare";

const X_API = "https://api.x.com";
const X_SECRETS = ["X_CLIENT_ID", "X_CLIENT_SECRET", "X_BEARER_TOKEN"] as const;

let credentials: { expiresAt: number; read: ReturnType<typeof readRuntimeSecrets> } | undefined;
function xCredentials() {
  if (process.env.VERCEL_ENV !== "production") return readRuntimeSecrets(X_SECRETS);
  if (!credentials || Date.now() >= credentials.expiresAt) {
    credentials = { expiresAt: Date.now() + 30_000, read: readRuntimeSecrets(X_SECRETS) };
  }
  return credentials.read;
}

export async function xDossierConfig(request: Request) {
  const redirectUri = process.env.X_DOSSIER_REDIRECT_URI;
  if (!redirectUri || !URL.canParse(redirectUri)) return null;
  const url = new URL(redirectUri);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  const internalUrl = new URL(request.url);
  // Next may construct its URL with an internal origin behind a proxy.
  const host = request.headers.get("host") ?? internalUrl.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? internalUrl.protocol.slice(0, -1);
  if ((!local && url.protocol !== "https:") || host.toLowerCase() !== url.host ||
      protocol !== url.protocol.slice(0, -1) || url.username || url.password ||
      url.search || url.hash || url.pathname !== X_DOSSIER_CALLBACK_PATH) return null;
  const secrets = await xCredentials().catch(() => null);
  const { X_CLIENT_ID: clientId, X_CLIENT_SECRET: clientSecret, X_BEARER_TOKEN: bearer } = secrets ?? {};
  if (!clientId || !clientSecret || !bearer) return null;
  return {
    clientId, clientSecret, bearer, redirectUri, origin: url.origin,
    publishEnabled: process.env.X_DOSSIER_PUBLISH_ENABLED === "1",
  };
}

export type XConfig = NonNullable<Awaited<ReturnType<typeof xDossierConfig>>>;

export function xAuthorization(config: XConfig, publish = false) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: publish ? "tweet.read users.read tweet.write" : "tweet.read users.read",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { state, verifier, url: url.href };
}

export async function loadXIdentity(config: XConfig, code: string, verifier: string, publish = false) {
  const token = await fetch(`${X_API}/2/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
      code_verifier: verifier,
    }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!token.ok) throw new Error("X authorization failed");
  const { access_token: accessToken } = await token.json();
  if (typeof accessToken !== "string" || !accessToken) throw new Error("X authorization was incomplete");

  const profileUrl = new URL("/2/users/me", X_API);
  if (publish) profileUrl.searchParams.set("user.fields", "protected");
  const profile = await fetch(profileUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!profile.ok) throw new Error("X account lookup failed");
  const { data } = await profile.json();
  if (typeof data?.id !== "string" || !/^[1-9]\d{0,19}$/.test(data.id) ||
      typeof data.username !== "string" || !/^[\w]{1,15}$/.test(data.username)) {
    throw new Error("X account lookup returned an invalid identity");
  }
  return {
    identity: { id: data.id as string, username: data.username as string },
    accessToken,
    isPublic: data.protected === false,
  };
}

export async function publishXPost(
  accessToken: string,
  text: string,
): Promise<{ postId: string } | { rejection: "credits" | "rejected" }> {
  const response = await fetch(`${X_API}/2/tweets`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text, paid_partnership: true }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if ([400, 401, 402, 403, 422, 429].includes(response.status)) {
    return { rejection: response.status === 402 ? "credits" : "rejected" };
  }
  if (!response.ok) throw new Error("X publish result is unknown");
  const { data } = await response.json();
  if (typeof data?.id !== "string" || !/^[1-9]\d{0,18}$/.test(data.id)) {
    throw new Error("X publish result is unknown");
  }
  return { postId: data.id as string };
}

async function readXPosts(config: XConfig, url: URL): Promise<XPost[]> {
  const options = {
    headers: { Authorization: `Bearer ${config.bearer}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  } as const;
  async function read() {
    const response = await fetch(url, options);
    if (response.status === 400) return null;
    if (response.status === 404) return [];
    if (!response.ok) throw new Error("X post lookup failed");
    const { data } = await response.json();
    return (Array.isArray(data) ? data : data ? [data] : []) as XPost[];
  }

  url.searchParams.set("post.fields", "created_at,entities");
  url.searchParams.set("expansions", "author_id");
  const posts = await read();
  if (posts?.every((post) => post?.author_id && post.created_at &&
      (post.edit_history_post_ids || post.edit_history_tweet_ids))) return posts;

  // The X lookup guide also documents the older tweet.fields parameter.
  url.searchParams.delete("post.fields");
  url.searchParams.delete("expansions");
  url.searchParams.set("tweet.fields", "author_id,created_at,entities");
  const compatible = await read();
  if (!compatible) throw new Error("X post lookup failed");
  return compatible;
}

export async function loadPublicXPost(config: XConfig, id: string): Promise<XPost | null> {
  if (!/^[1-9]\d{0,18}$/.test(id)) return null;
  const [post] = await readXPosts(config, new URL(`/2/tweets/${id}`, X_API));
  return post ?? null;
}

export async function loadRecentXPosts(config: XConfig, authorId: string, since?: number): Promise<XPost[]> {
  if (!/^[1-9]\d{0,19}$/.test(authorId)) return [];
  const url = new URL(`/2/users/${authorId}/tweets`, X_API);
  const today = `${utcShareDay()}T00:00:00Z`;
  const start = typeof since === "number" && Number.isFinite(since)
    ? Math.max(Date.parse(today), Math.min(Date.now() - 1000, Math.floor(since / 1000) * 1000))
    : Date.parse(today);
  url.searchParams.set("start_time", new Date(start).toISOString().replace(".000Z", "Z"));
  url.searchParams.set("max_results", "5");
  url.searchParams.set("exclude", "retweets");
  return readXPosts(config, url);
}
