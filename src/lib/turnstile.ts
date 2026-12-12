const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(token: unknown): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || typeof token !== "string" || !token.trim() || token.length > 2048) return false;
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const data = await res.json();
    const local = process.env.NODE_ENV !== "production" &&
      (data.hostname === "localhost" || data.hostname === "127.0.0.1");
    return data.success === true && data.action === "mint" &&
      (local || data.hostname === "gundarium.xyz" || data.hostname === "www.gundarium.xyz");
  } catch {
    return false;
  }
}
