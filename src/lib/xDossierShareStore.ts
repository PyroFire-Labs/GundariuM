import { randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { Address } from "viem";
import { isDossierShareCode } from "@/lib/xDossierShare";

const redis = Redis.fromEnv();
const prefix = "x-dossier";
const dailyTtl = 172_800;
const activePublishTtl = 60;

interface XIdentity { id: string; username: string }
interface LinkAttempt {
  wallet: Address;
  sessionId: string;
  verifier: string;
  publish?: { accountId: string; text: string };
}

const linkKey = (wallet: string) => `${prefix}:wallet:${wallet}`;
const ownerKey = (id: string) => `${prefix}:account:${id}`;
const awardKey = (wallet: string) => `${prefix}:awards:${wallet}`;
const walletDayKey = (wallet: string, day: string) => `${prefix}:daily:${wallet}:${day}`;
const accountDayKey = (accountId: string, day: string) => `${prefix}:account-daily:${accountId}:${day}`;

const publishKeys = (wallet: Address, accountId: string, day: string) => [
  `${prefix}:publish-wallet:${wallet}:${day}`, `${prefix}:publish-account:${accountId}:${day}`,
  // An in-flight publish also reserves both identities across UTC midnight.
  `${prefix}:publishing-wallet:${wallet}`, `${prefix}:publishing-account:${accountId}`,
];

export async function reserveXPublish(wallet: Address, accountId: string, day: string, nonce: string) {
  const result = await redis.eval(
    `local link = redis.call("GET", KEYS[1])
     if not link or cjson.decode(link).id ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then return 0 end
     if redis.call("EXISTS", KEYS[3], KEYS[4], KEYS[5], KEYS[6], KEYS[7], KEYS[8]) > 0 then return 0 end
     redis.call("SET", KEYS[5], ARGV[3], "EX", ARGV[4])
     redis.call("SET", KEYS[6], ARGV[3], "EX", ARGV[4])
     redis.call("SET", KEYS[7], ARGV[3], "EX", ARGV[5])
     redis.call("SET", KEYS[8], ARGV[3], "EX", ARGV[5])
     return 1`,
    [linkKey(wallet), ownerKey(accountId), walletDayKey(wallet, day), accountDayKey(accountId, day),
      ...publishKeys(wallet, accountId, day)],
    [accountId, wallet, nonce, dailyTtl, activePublishTtl],
  );
  return result === 1;
}

export async function releaseXPublish(wallet: Address, accountId: string, day: string, nonce: string) {
  await redis.eval(
    `for i = 1, #KEYS do
       if redis.call("GET", KEYS[i]) == ARGV[1] then redis.call("DEL", KEYS[i]) end
     end
     return 1`,
    publishKeys(wallet, accountId, day),
    [nonce],
  );
}

export function getDossierShareCode(wallet: Address) {
  return redis.get<string>(`dossier:share-code:${wallet.toLowerCase()}`);
}

export async function getOrCreateDossierShareCode(wallet: Address) {
  const address = wallet.toLowerCase();
  const walletKey = `dossier:share-code:${address}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = `s-${randomBytes(8).toString("hex")}`;
    const assigned = await redis.eval(
      `local current = redis.call("GET", KEYS[1])
       if current then return current end
       if not redis.call("SET", KEYS[2], ARGV[1], "NX") then return nil end
       redis.call("SET", KEYS[1], ARGV[2])
       return ARGV[2]`,
      [walletKey, `dossier:share-wallet:${code}`],
      [address, code],
    );
    if (typeof assigned === "string" && isDossierShareCode(assigned)) return assigned;
  }
  throw new Error("Could not create a Dossier share link");
}

export async function resolveDossierAddress(identifier: string): Promise<Address | null> {
  if (/^0x[a-fA-F0-9]{40}$/.test(identifier)) return identifier as Address;
  if (!isDossierShareCode(identifier)) return null;
  const address = await redis.get<Address>(`dossier:share-wallet:${identifier}`);
  return address && /^0x[a-f0-9]{40}$/.test(address) ? address : null;
}

export function saveXLinkAttempt(state: string, attempt: LinkAttempt) {
  return redis.set(`${prefix}:oauth:${state}`, attempt, { ex: 600 });
}

export function takeXLinkAttempt(state: string) {
  return redis.getdel<LinkAttempt>(`${prefix}:oauth:${state}`);
}

export function getXIdentity(wallet: string) {
  return redis.get<XIdentity>(linkKey(wallet));
}

export async function hasXShareToday(wallet: string, day: string) {
  return (await redis.exists(walletDayKey(wallet, day))) === 1;
}

export async function getXShareCount(wallet: string) {
  return (await redis.get<number>(awardKey(wallet))) ?? 0;
}

export async function bondXIdentity(wallet: string, account: XIdentity) {
  const result = await redis.eval(
    `local prior = redis.call("GET", KEYS[1])
     if prior and cjson.decode(prior).id ~= ARGV[2] then return 0 end
     local owner = redis.call("GET", KEYS[2])
     if owner and owner ~= ARGV[1] then return 0 end
     redis.call("SET", KEYS[1], ARGV[3])
     redis.call("SET", KEYS[2], ARGV[1])
     return 1`,
    [linkKey(wallet), ownerKey(account.id)],
    [wallet, account.id, JSON.stringify(account)],
  );
  return result === 1;
}

export async function unbondXIdentity(wallet: string, account: XIdentity) {
  await redis.eval(
    `local prior = redis.call("GET", KEYS[1])
     if not prior or cjson.decode(prior).id ~= ARGV[2] then return 0 end
     redis.call("DEL", KEYS[1])
     if redis.call("GET", KEYS[2]) == ARGV[1] then redis.call("DEL", KEYS[2]) end
     return 1`,
    [linkKey(wallet), ownerKey(account.id)],
    [wallet, account.id],
  );
}

// The wallet/day, X account/day and original post checks share a single
// transaction with the counter so parallel claims can only credit once.
export async function awardXShare(wallet: string, accountId: string, postId: string, day: string) {
  const result = await redis.eval(
    `local link = redis.call("GET", KEYS[1])
     if not link or cjson.decode(link).id ~= ARGV[2] or redis.call("GET", KEYS[2]) ~= ARGV[1] then
       return "link-changed"
     end
     if redis.call("EXISTS", KEYS[3]) == 1 then return "already-awarded" end
     if redis.call("EXISTS", KEYS[4]) == 1 then return "account-used" end
     if redis.call("EXISTS", KEYS[5]) == 1 then return "post-used" end
     redis.call("INCR", KEYS[6])
     redis.call("SET", KEYS[3], "1", "EX", ARGV[3])
     redis.call("SET", KEYS[4], "1", "EX", ARGV[3])
     redis.call("SET", KEYS[5], "1")
     return "awarded"`,
    [
      linkKey(wallet), ownerKey(accountId), walletDayKey(wallet, day),
      accountDayKey(accountId, day), `${prefix}:post:${postId}`, awardKey(wallet),
    ],
    [wallet, accountId, dailyTtl],
  );
  return result as "awarded" | "already-awarded" | "account-used" | "post-used" | "link-changed";
}
