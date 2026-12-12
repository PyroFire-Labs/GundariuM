import { verifiedIssuer } from "@/lib/mintIssuer";
import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import { z } from "zod";
import { recoverPin, uploadImage, uploadMetadata } from "@/lib/pinata/upload";
import { validateCustomName, validateNameContent } from "@/lib/kitbash/namePools";
import { boundedJson } from "@/lib/boundedJson";
import { digest, maxImageBytes, reserve, type MintGrant } from "@/lib/mintGrant";

export const maxDuration = 30;
const payload = z.strictObject({
  walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/).refine(value => !/^0x0{40}$/.test(value)),
  grant: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string().trim().min(1).max(64),
  imageBase64: z.string().min(4).max(4 * Math.ceil(maxImageBytes / 3)),
});

export async function POST(req: Request) {
  let release;
  try {
    const body = await boundedJson(req, 4 * Math.ceil(maxImageBytes / 3) + 1024);
    if (body instanceof Response) return body;
    const input = payload.safeParse(body);
    if (!input.success) return Response.json({ error: "Invalid mint request" }, { status: 400 });
    const { grant, name, imageBase64, walletAddress } = input.data;
    const key = "mint:grant:" + grant;
    const redis = Redis.fromEnv();
    const denied = () => Response.json({ error: "Invalid or expired mint. Start a new card." }, { status: 403 });
    if (!await redis.exists(key)) return denied();
    release = await reserve(key + ":lock");
    if (!release) return Response.json({ error: "Upload in progress. Retry shortly." }, { status: 409 });
    const saved = await redis.get<MintGrant>(key);
    const payer = walletAddress.toLowerCase() as `0x${string}`;
    if (!saved || (saved.payer && saved.payer !== payer)) return denied();
    const image = Buffer.from(imageBase64, "base64");
    if (image.toString("base64") !== imageBase64 || digest(image) !== saved.digest) return denied();
    if (validateNameContent(name) || (name !== saved.traits.name && (saved.imageHash || saved.pinIntent || validateCustomName(name)))) {
      return Response.json({ error: "Invalid or previously confirmed name" }, { status: 400 });
    }

    // Compare the entire previous state so a worker whose lease expired
    // cannot overwrite progress or begin a second upload. Keep the original TTL.
    let previous = JSON.stringify(saved);
    const save = async () => {
      const next = JSON.stringify(saved);
      const changed = await redis.eval(`
        if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
        redis.call('SET', KEYS[1], ARGV[2], 'XX', 'KEEPTTL')
        return 1
      `, [key], [previous, next]);
      if (changed !== 1) throw new Error("Grant state changed");
      previous = next;
    };
    const issue = await verifiedIssuer();
    if (!saved.payer) {
      saved.payer = payer;
      await save();
    }
    while (!saved.metadataUri) {
      let cid;
      if (saved.pinIntent) {
        cid = await recoverPin(saved.pinIntent);
      } else {
        saved.traits.name = name;
        saved.pinIntent = randomUUID();
        await save();
        cid = saved.imageHash
          ? await uploadMetadata(saved.traits, saved.imageHash, saved.pinIntent)
          : await uploadImage(new File([image], "kitbash." + saved.format, {
              type: "image/" + saved.format,
            }), saved.pinIntent);
      }
      if (!cid || cid === "pending") {
        return Response.json({ error: "Waiting for upload confirmation. Retry shortly with the same name." }, { status: 409 });
      }
      if (saved.imageHash) saved.metadataUri = "ipfs://" + cid;
      else saved.imageHash = cid;
      delete saved.pinIntent;
      await save();
    }
    const authorization = await issue(grant, payer, saved.metadataUri, saved.traits);
    return Response.json({ imageHash: saved.imageHash, metadataUri: saved.metadataUri, authorization },
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Upload unavailable. Please retry." }, { status: 503 });
  } finally {
    await release?.();
  }
}
