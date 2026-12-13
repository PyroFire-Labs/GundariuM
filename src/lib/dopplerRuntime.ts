import "server-only";
import { getVercelOidcToken } from "@vercel/oidc";

type RuntimeSecret = "MINT_ATTESTATION_KEY" | "X_CLIENT_ID" | "X_CLIENT_SECRET" | "X_BEARER_TOKEN";

const DOPPLER_API = "https://api.doppler.com";

export async function readRuntimeSecrets(names: readonly RuntimeSecret[]) {
  const secrets: Partial<Record<RuntimeSecret, string>> = {};
  if (process.env.VERCEL_ENV !== "production") {
    for (const name of names) secrets[name] = process.env[name];
    return secrets;
  }

  const identity = process.env.DOPPLER_IDENTITY_ID?.trim();
  if (!identity) throw new Error("Doppler production identity is missing");

  try {
    const auth = await fetch(`${DOPPLER_API}/v3/auth/oidc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity, token: await getVercelOidcToken() }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
    if (!auth.ok) throw new Error();
    const { token } = await auth.json();
    if (typeof token !== "string" || !token) throw new Error();

    const url = new URL("/v3/configs/config/secrets", DOPPLER_API);
    url.search = new URLSearchParams({
      project: "gundarium",
      config: "prd",
      secrets: names.join(","),
      include_managed_secrets: "false",
    }).toString();
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) throw new Error();
    const { secrets: values } = await response.json();
    for (const name of names) {
      const value = values?.[name]?.computed;
      if (typeof value !== "string" || !value.trim()) throw new Error();
      secrets[name] = value;
    }
    return secrets;
  } catch {
    throw new Error("Doppler production secrets unavailable");
  }
}
