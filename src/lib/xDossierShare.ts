export const X_DOSSIER_SHARE_EXP = 8;
export const X_DOSSIER_PUBLISH_TEXT_LIMIT = 120;
export const X_DOSSIER_SHARE_PATH = "/api/dossier/x-share";
export const X_DOSSIER_CALLBACK_PATH = `${X_DOSSIER_SHARE_PATH}/callback`;

const X_HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const GUNDARIUM_HOSTS = new Set(["gundarium.xyz", "www.gundarium.xyz"]);
const X_EPOCH = 1_288_834_974_657n;

export function utcShareDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dossierShareUrl(identifier: string) {
  return `https://gundarium.xyz/dossier/${identifier.toLowerCase()}`;
}

export function isDossierShareCode(value: string) {
  return /^s-[a-f0-9]{16}$/.test(value);
}

export function dossierXText(exp?: number | null) {
  return exp == null
    ? "Here’s my Frame-Runner Dossier for GundariuM."
    : `I’ve earned ${exp.toLocaleString("en-US")} EXP in GundariuM. Here’s my Frame-Runner Dossier.`;
}

export function xPostDay(postId: string) {
  return utcShareDay(new Date(Number((BigInt(postId) >> 22n) + X_EPOCH)));
}

export function dossierXIntent(
  shareCode: string | null,
  exp?: number | null,
  options?: { text?: string; publicWallet?: string },
) {
  const publicWallet = options?.publicWallet;
  const identifier = publicWallet && /^0x[a-f0-9]{40}$/i.test(publicWallet)
    ? publicWallet
    : shareCode && isDossierShareCode(shareCode) ? shareCode : null;
  const text = identifier ? (options?.text ?? dossierXText(exp)).trim() : "Explore Frame-Runner Dossiers in GundariuM.";
  const url = new URL("https://x.com/intent/tweet");
  url.search = new URLSearchParams({
    text,
    url: identifier ? dossierShareUrl(identifier) : "https://gundarium.xyz/dossier",
  }).toString();
  return url.href;
}

function httpsUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
}

export function xPostId(value: unknown) {
  const url = httpsUrl(value);
  if (!url || !X_HOSTS.has(url.hostname)) return null;
  return /^\/(?:[\w]{1,15}\/status|i\/status|i\/web\/status)\/([1-9]\d{0,18})\/?$/.exec(url.pathname)?.[1] ?? null;
}

export interface XPost {
  id?: string;
  author_id?: string;
  created_at?: string;
  edit_history_post_ids?: string[];
  edit_history_tweet_ids?: string[];
  entities?: { urls?: Array<{ expanded_url?: string; unwound_url?: string }> };
}

export function verifyDossierPost(
  post: XPost,
  requestedId: string,
  authorId: string,
  wallet: string,
  now = new Date(),
  shareCode?: string | null,
): { postId: string; day: string } | { error: string } {
  if (post.author_id !== authorId) return { error: "This post belongs to a different X account." };

  const versions = post.edit_history_post_ids ?? post.edit_history_tweet_ids;
  if (!post.id || !Array.isArray(versions) || versions.length === 0 ||
      !versions.every((id) => typeof id === "string" && /^[1-9]\d{0,18}$/.test(id)) ||
      !versions.includes(post.id) || !versions.includes(requestedId)) {
    return { error: "X couldn’t confirm this post’s identity. Try its current link." };
  }
  const postId = versions[0];
  const originalTime = Number((BigInt(postId) >> 22n) + X_EPOCH);
  const postedTime = Date.parse(post.created_at ?? "");
  const day = utcShareDay(now);
  if (!Number.isFinite(postedTime) || postedTime > now.getTime() || originalTime > now.getTime() ||
      utcShareDay(new Date(originalTime)) !== day || utcShareDay(new Date(postedTime)) !== day) {
    return { error: "Share your Dossier in a new post today (UTC) to earn EXP." };
  }
  const links = post.entities?.urls;
  if (!Array.isArray(links) || !links.some((entry) =>
    [entry?.expanded_url, entry?.unwound_url].some((value) => {
      const url = httpsUrl(value);
      return url && GUNDARIUM_HOSTS.has(url.hostname) &&
        [wallet.toLowerCase(), shareCode].some((identifier) =>
          identifier && url.pathname.replace(/\/$/, "").toLowerCase() === `/dossier/${identifier}`,
        );
    }),
  )) return { error: "Include the link to your own GundariuM Dossier in the post." };

  return { postId, day };
}
