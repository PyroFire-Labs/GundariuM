import { createHash, randomUUID } from "node:crypto";
import { getWeapon, MAX_TURNS, replayBattle, type BattleCard, type WeaponSlot } from "../battle/deterministicSim.ts";
import { signServiceAssertion } from "./keeper-service-assertion.mjs";

export const ARENA_PLAYTEST_HOST = "playtest-prod.gundarium.xyz";
const origin = `https://${ARENA_PLAYTEST_HOST}`;
const slots: readonly string[] = ["primary", "secondary", "tertiary", "special"];
const names = ["name", "armorType", "primaryWeapon", "secondaryWeapon", "tertiaryWeapon", "specialAttack"] as const;
const numbers = ["hp", "primaryDamage", "secondaryDamage", "tertiaryDamage", "specialDamage"] as const;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function parseCard(value: unknown): BattleCard | null {
  if (!value || typeof value !== "object") return null;
  const card = value as Record<string, unknown>;
  if (names.some(key => typeof card[key] !== "string" || !card[key] || String(card[key]).length > 120) ||
      numbers.some(key => !Number.isSafeInteger(card[key]) || Number(card[key]) < (key === "hp" ? 1 : 0) || Number(card[key]) > 1_000_000)) {
    return null;
  }
  return Object.fromEntries([...names, ...numbers].map(key => [key, card[key]])) as unknown as BattleCard;
}

type Options = {
  sessionId: string | undefined;
  getSessionAddress: (id: string) => Promise<string | null>;
  signingConfig: string;
  send?: typeof fetch;
};

export async function submitPrivateKeeperReceipt(request: Request, options: Options): Promise<Response> {
  if (request.headers.get("origin") !== origin) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  try {
    const { sessionId } = options;
    const wallet = sessionId && await options.getSessionAddress(sessionId);
    if (!sessionId || !wallet || !/^0x[a-fA-F0-9]{40}$/u.test(wallet)) {
      return Response.json({ error: "wallet_sign_in_required" }, { status: 401 });
    }
    const raw = await request.text();
    if (raw.length > 10_000) return Response.json({ error: "invalid_replay" }, { status: 413 });
    const replay = await new Response(raw).json().catch(() => null) as { seed?: number; moves?: WeaponSlot[]; player?: unknown; enemy?: unknown } | null;
    const player = parseCard(replay?.player);
    const enemy = parseCard(replay?.enemy);
    const seed = replay?.seed;
    const moves = replay?.moves;
    if (!player || !enemy || typeof seed !== "number" || !Number.isSafeInteger(seed) ||
        seed < 0 || seed > 0xffffffff || !Array.isArray(moves) || moves.length < 1 ||
        moves.length > MAX_TURNS || moves.some(move => !slots.includes(move))) {
      return Response.json({ error: "invalid_replay" }, { status: 400 });
    }
    const result = replayBattle(seed, moves, player, enemy);
    const submissionId = digest(JSON.stringify([seed, player, enemy]));
    const pathAndQuery = `/internal/v1/battle-submissions/${submissionId}`;
    const bodyText = JSON.stringify({ replay: {
      damageDealt: result.damageDealt,
      movesUsed: moves.slice(0, result.turns).map(slot => getWeapon(player, slot).name),
      turns: result.turns,
    } });
    const { issuer, keyId, privateJwk } = JSON.parse(options.signingConfig);
    const privateKey = await crypto.subtle.importKey("jwk", privateJwk, "Ed25519", false, ["sign"]);
    const issuedAt = new Date();
    const assertion = await signServiceAssertion({
      issuer, keyId, privateKey, audience: "keeper-battle", action: "battle:admit",
      method: "POST", pathAndQuery, bodyText,
      principal: { wallet: wallet.toLowerCase(), chainId: 8453, submissionId, sessionBinding: digest(sessionId) },
      issuedAt, expiresAt: new Date(issuedAt.getTime() + 30_000), nonce: randomUUID(),
    });
    const response = await (options.send ?? fetch)(`http://127.0.0.1:8794${pathAndQuery}`, {
      method: "POST", body: bodyText, redirect: "error", signal: AbortSignal.timeout(5_000),
      headers: { "Content-Type": "application/json", "X-Gundarium-Assertion": JSON.stringify(assertion) },
    });
    if (response.status === 409) {
      return Response.json({ submitted: false, deliveryStatus: "conflict" }, { status: 409 });
    }
    if (response.status !== 202) {
      return Response.json({ submitted: false, deliveryStatus: "keeper_rejected" }, { status: 502 });
    }
    const { receiptId } = await response.json();
    if (typeof receiptId !== "string" || !/^[a-f0-9-]{36}$/u.test(receiptId)) {
      return Response.json({ submitted: false, deliveryStatus: "keeper_unavailable" }, { status: 502 });
    }
    return Response.json({ submitted: true, deliveryStatus: "accepted", receiptId }, { status: 202 });
  } catch {
    return Response.json({ submitted: false, deliveryStatus: "keeper_unavailable" }, { status: 502 });
  }
}
