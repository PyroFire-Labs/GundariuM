import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import { grantLifetime, type MintGrant } from "@/lib/mintGrant";

function consumedKey(txHash: string) {
  return "reroll:consumed:" + txHash.toLowerCase();
}

export async function isRerollTxConsumed(txHash: string) {
  return (await Redis.fromEnv().get(consumedKey(txHash))) !== null;
}

// Only call after checking both the signature and the matching on-chain event.
// The short HTTP lease is for contention only. An uncertain external operation
// must survive its expiry, so a timed-out worker cannot race a second purchase.
export async function beginReroll(txHash: string, wallet: string) {
  const redis = Redis.fromEnv();
  const consumed = consumedKey(txHash);
  const work = consumed + ":intent";
  const result = consumed + ":result";
  const owner = randomUUID();
  const payer = wallet.toLowerCase();
  const state = await redis.eval(`
    if redis.call('EXISTS', KEYS[1]) == 1 then return 'spent' end
    if redis.call('SET', KEYS[2], ARGV[1], 'NX') then return 'new' end
    return 'pending'
  `, [consumed, work], [owner]);
  if (state === "spent") {
    const cached = await redis.get<{ payer: string; response: { grant: string } }>(result);
    if (cached?.payer === payer && await redis.exists("mint:grant:" + cached.response.grant)) {
      return { status: "recovered", response: cached.response } as const;
    }
    return { status: "spent" } as const;
  }
  if (state !== "new") return { status: "pending" } as const;
  return {
    status: "new",
    async cancelRejected() {
      await redis.eval(`
        if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
        return 0
      `, [work], [owner]);
    },
    async complete(response: { grant: string }, data: MintGrant) {
      // Publish together. Retrying a lost Redis acknowledgement never refreshes
      // the grant, reopens a completed upload, or extends the replay window.
      const commit = () => redis.eval(`
        if redis.call('GET', KEYS[1]) == ARGV[1] then return 1 end
        if redis.call('GET', KEYS[2]) ~= ARGV[1] or redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
        redis.call('SET', KEYS[3], ARGV[2], 'EX', ARGV[4])
        redis.call('SET', KEYS[4], ARGV[3], 'EX', ARGV[4])
        redis.call('SET', KEYS[1], ARGV[1])
        redis.call('DEL', KEYS[2])
        return 1
      `, [consumed, work, result, "mint:grant:" + response.grant],
      [owner, JSON.stringify({ payer, response }), JSON.stringify(data), grantLifetime]);
      if (await commit().catch(commit) !== 1) throw new Error("Reroll checkpoint failed");
    },
  } as const;
}
