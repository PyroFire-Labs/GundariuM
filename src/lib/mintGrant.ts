import { createHash, randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import { raster } from "@/lib/raster";
import type { TraitSet } from "@/types/nft";

export const grantLifetime = 60 * 60;
export const maxImageBytes = 6_000_000;
export type MintGrant = {
  digest: string;
  format: string;
  traits: TraitSet;
  payer?: string;
  pinIntent?: string;
  imageHash?: string;
  metadataUri?: string;
};

export function digest(image: Buffer) {
  return createHash("sha256").update(image).digest("hex");
}

// The opaque grant is held in memory by the client. Only server-generated
// traits and the exact generated raster are eligible for public pinning.
export async function prepareMintGrant(base64: string, mime: string, traits: TraitSet) {
  const image = Buffer.from(base64, "base64");
  if (image.length > maxImageBytes) throw new Error("Generated image too large");
  const { art, format } = await raster(image);
  if (mime !== "image/" + format) throw new Error("Unexpected image type");
  await art.resize(1, 1).toBuffer(); // require a decodable raster before charging a reroll
  const grant = randomBytes(32).toString("hex");
  const data: MintGrant = { digest: digest(image), format, traits };
  return { grant, data };
}

export async function issueFreeGrant(grant: string, data: MintGrant) {
  const saved = await Redis.fromEnv().set("mint:grant:" + grant, data, { ex: grantLifetime, nx: true });
  if (!saved) throw new Error("Could not authorize upload");
}

// Serialize duplicate submissions across instances. Never release a newer lease.
export async function reserve(key: string) {
  const owner = randomBytes(16).toString("hex");
  const redis = Redis.fromEnv();
  if (!await redis.set(key, owner, { nx: true, ex: 120 })) return null;
  return async () => {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0",
      [key], [owner]
    ).catch(() => console.error("Mint lease will expire automatically"));
  };
}
