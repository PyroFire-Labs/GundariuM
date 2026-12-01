/* Wire format copied from GundariuM Keeper worker/battle/producer-auth.mjs at 672ae82. */

const ASSERTION_VERSION = "gundarium-service-assertion/1";

function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("SERVICE_ASSERTION_VALUE_INVALID");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  throw new Error("SERVICE_ASSERTION_VALUE_INVALID");
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

export async function sha256Text(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return `sha256:${Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")}`;
}

function unsignedAssertion(assertion) {
  return {
    version: assertion.version,
    issuer: assertion.issuer,
    keyId: assertion.keyId,
    audience: assertion.audience,
    action: assertion.action,
    method: assertion.method,
    pathAndQuery: assertion.pathAndQuery,
    bodySha256: assertion.bodySha256,
    issuedAt: assertion.issuedAt,
    expiresAt: assertion.expiresAt,
    nonce: assertion.nonce,
    principal: assertion.principal,
  };
}

function assertionBytes(assertion) {
  return new TextEncoder().encode(canonicalJson(unsignedAssertion(assertion)));
}

export async function signServiceAssertion({
  privateKey,
  issuer,
  keyId,
  audience,
  action,
  method,
  pathAndQuery,
  bodyText,
  principal,
  issuedAt,
  expiresAt,
  nonce,
}) {
  const assertion = {
    version: ASSERTION_VERSION,
    issuer,
    keyId,
    audience,
    action,
    method: String(method).toUpperCase(),
    pathAndQuery,
    bodySha256: await sha256Text(bodyText),
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    nonce,
    principal,
  };
  const signature = await crypto.subtle.sign("Ed25519", privateKey, assertionBytes(assertion));
  return { ...assertion, signature: base64Url(new Uint8Array(signature)) };
}
