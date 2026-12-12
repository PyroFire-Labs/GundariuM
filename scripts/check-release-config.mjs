// Read locally injected runtime settings. Never print credential values.
import { isAddress, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pathToFileURL } from "node:url";

export function releaseIssues(env) {
  const issues = [];
  const enabled = env.NEXT_PUBLIC_MINT_ENABLED === "true";
  if (!enabled) issues.push("NEXT_PUBLIC_MINT_ENABLED must be true in the candidate build");
  if (env.NEXT_PUBLIC_CHAIN_ID !== "8453") issues.push("NEXT_PUBLIC_CHAIN_ID must select Base");
  if (env.GUNDARIUM_PUBLIC_DEMO !== "1") issues.push("GUNDARIUM_PUBLIC_DEMO must select the public site");
  if (env.NEXT_PUBLIC_GUNDARIUM_MODEL_GENERATION_ENABLED === "1" || env.GUNDARIUM_PRIVATE_PLAYTEST === "1") {
    issues.push("Disable private integrations and 3D generation for the public release");
  }
  // Social cards need an approved HTTPS gateway in the browser build.
  const gateway = /^(?:https:\/\/)?[a-z0-9-]+\.(?:mypinata|pinata)\.cloud\/?$/;
  for (const name of ["PINATA_GATEWAY", "NEXT_PUBLIC_PINATA_GATEWAY"]) {
    if (!gateway.test(env[name] ?? "")) issues.push(name+" needs an approved Pinata gateway hostname");
  }
  const roster = env.GUNDARIUM_ARENA_ROSTER_ADDRESS;
  if (!roster || !isAddress(roster) || roster.toLowerCase() === zeroAddress) {
    issues.push("GUNDARIUM_ARENA_ROSTER_ADDRESS needs the approved Base roster");
  }
  try {
    if (!/^0x[0-9a-fA-F]{64}$/.test(env.MINT_ATTESTATION_KEY ?? "")) throw Error();
    privateKeyToAccount(env.MINT_ATTESTATION_KEY);
  } catch {
    issues.push("MINT_ATTESTATION_KEY missing or invalid");
  }
  for (const name of ["GOOGLE_AI_API_KEY","PINATA_JWT","NEXT_PUBLIC_TURNSTILE_SITE_KEY",
    "TURNSTILE_SECRET_KEY","NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID","X_CLIENT_ID","X_CLIENT_SECRET",
    "X_BEARER_TOKEN","CRON_SECRET","VERCEL_WEBHOOK_SECRET"]) {
    if (!env[name]?.trim()) issues.push(name+" missing");
  }
  if (!(env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN)) issues.push("Redis REST token missing");
  for (const [name, value] of [["BASE_RPC_URL",env.BASE_RPC_URL],
    ["Redis REST URL",env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL]]) {
    if (!value || !URL.canParse(value) || new URL(value).protocol !== "https:") issues.push(name+" requires HTTPS");
  }
  if (!/^https:\/\/(www\.)?gundarium\.xyz\/api\/dossier\/x-share\/callback$/.test(env.X_DOSSIER_REDIRECT_URI ?? "")) {
    issues.push("X_DOSSIER_REDIRECT_URI must match the registered canonical callback");
  }
  const cap = Number(env.MINT_DAILY_GENERATION_LIMIT ?? 100);
  if (!Number.isSafeInteger(cap) || cap < 1) issues.push("Invalid MINT_DAILY_GENERATION_LIMIT");
  if (Object.keys(env).some(k => /^NEXT_PUBLIC_.*(SECRET|PRIVATE_KEY|ATTESTATION_KEY|JWT|REST_TOKEN|REST_API_TOKEN|BOT_TOKEN|BEARER_TOKEN|GOOGLE_AI_API_KEY|DOPPLER_TOKEN)$/.test(k))) {
    issues.push("Remove sensitive NEXT_PUBLIC_ configuration");
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const issues = releaseIssues(process.env);
  for (const issue of issues) console.error("HOLD", issue);
  if (issues.length) process.exitCode = 1;
  else console.log("PASS local configuration shape. Live checks and release approval remain separate.");
}
