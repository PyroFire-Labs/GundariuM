import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }> {
  try {
    if (![windowMs, maxRequests].every(v => Number.isSafeInteger(v) && v > 0)) {
      throw new Error("Invalid limits");
    }
    // A fixed window, including repair of counters left without an expiry.
    const [n, ttl] = await redis.eval<[number], [number, number]>(`
      local n = redis.call('INCR', KEYS[1])
      local ttl = redis.call('PTTL', KEYS[1])
      if ttl == -1 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
        ttl = redis.call('PTTL', KEYS[1])
      end
      return {n,ttl}
    `, [key], [windowMs]);
    if (!Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > windowMs) {
      throw new Error("Invalid quota response");
    }
    return { allowed: n <= maxRequests, remaining: Math.max(0, maxRequests - n), retryAfterMs: n > maxRequests ? ttl : 0 };
  } catch {
    console.error("Quota storage unavailable");
    return { allowed: false, remaining: 0, retryAfterMs: 30_000 };
  }
}
