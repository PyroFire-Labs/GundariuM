import { ipfsGatewayCandidates } from "@/lib/ipfs";
import { raster } from "@/lib/raster";
import type { GunplaCardMetadata } from "@/types/nft";

const IPFS_CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,100})$/;

function ipfsContentId(uri: string): string | null {
  if (typeof uri !== "string" || uri.length > 1024) return null;
  let path: string;
  if (uri.startsWith("ipfs://")) {
    path = uri.slice(7).replace(/^ipfs\//, "");
  } else {
    try {
      const url = new URL(uri);
      if (url.protocol !== "https:") return null;
      const subdomain = /^([a-z2-7]+)\.ipfs\./.exec(url.hostname);
      if (subdomain) path = subdomain[1] + url.pathname;
      else if (url.pathname.startsWith("/ipfs/")) path = url.pathname.slice(6);
      else return null;
    } catch {
      return null;
    }
  }
  const [cid, ...parts] = path.replace(/\/$/, "").split("/");
  if (!IPFS_CID.test(cid) || !parts.every(part => /^[\w-][\w.-]{0,127}$/.test(part))) return null;
  return [cid, ...parts].join("/");
}

async function readIpfs<T>(
  uri: string,
  maxBytes: number,
  signal: AbortSignal,
  decode: (data: Buffer) => T | Promise<T>,
): Promise<T | null> {
  const cid = ipfsContentId(uri);
  if (!cid) return null;

  // All requests use known gateways and reject redirects. Token metadata can
  // reference content by CID, but never controls the destination host.
  for (const url of ipfsGatewayCandidates(`ipfs://${cid}`)) {
    if (signal.aborted) break;
    try {
      const target = new URL(url);
      if (!/^(?:ipfs\.io|dweb\.link|[a-z0-9-]+\.(?:mypinata|pinata)\.cloud)$/.test(target.hostname) ||
          target.href !== `https://${target.hostname}/ipfs/${cid}`) continue;
      const response = await fetch(target.href, {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        cache: "no-store",
      });
      if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxBytes) {
        await response.body?.cancel();
        continue;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        size += chunk.value.length;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error("IPFS content exceeded the size limit");
        }
        chunks.push(chunk.value);
      }
      if (signal.aborted) return null;
      const decoded = await decode(Buffer.concat(chunks, size));
      return signal.aborted ? null : decoded;
    } catch {
      // A gateway can time out or serve invalid content. Try its fallback.
    }
  }
  return null;
}

// Bound simultaneous downloads and native decodes per worker. Fall back to
// the existing placeholder when saturated instead of building an unbounded queue.
let active = 0;
export async function loadCardArtwork(uri: string, layout: "arena" | "card" | "dossier") {
  if (active >= 4) return null;
  active++;
  try {
    return await renderArtwork(uri, layout);
  } finally {
    active--;
  }
}

async function renderArtwork(uri: string, layout: "arena" | "card" | "dossier") {
  const signal = AbortSignal.timeout(10_000);
  const metadata = await readIpfs(uri, 100_000, signal, data => {
    const json = JSON.parse(data.toString("utf8"));
    const image = json?.image || json?.image_url;
    if (!ipfsContentId(image)) throw new Error("Invalid image reference");
    const attributes = Array.isArray(json.attributes) ? json.attributes.filter(
      (attr: Record<string, unknown>) => typeof attr?.trait_type === "string" &&
        (typeof attr.value === "string" || typeof attr.value === "number")
    ) : [];
    return {
      name: typeof json.name === "string" ? json.name.slice(0, 128) : "",
      description: typeof json.description === "string" ? json.description.slice(0, 2000) : "",
      image,
      attributes,
    } satisfies GunplaCardMetadata;
  });
  if (!metadata) return null;
  const [width, height] = layout === "arena" ? [540, 400] : layout === "dossier" ? [380, 380] : [1024, 1024];
  const imageUrl = await readIpfs(metadata.image, 8_000_000, signal, async data => {
    const { art } = await raster(data);
    const thumbnail = await art.rotate()
      .resize(width, height, { fit: layout === "arena" ? "contain" : "inside", background: "#0b121d", withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer();
    return "data:image/jpeg;base64," + thumbnail.toString("base64");
  });
  return imageUrl ? { metadata, imageUrl } : null;
}
