import { PinataSDK } from "pinata";
import type { TraitSet, GunplaCardMetadata } from "@/types/nft";
import { buildOpenSeaAttributes } from "@/types/nft";

const pinata = new PinataSDK({
  pinataJwt: process.env.PINATA_JWT!,
  pinataGateway: process.env.PINATA_GATEWAY!,
});

// The tag is random and independent of the wallet, grant and burn hash.
// If the provider accepted a pin but the response or checkpoint was lost,
// look up the same operation instead of repeating the upload.
export async function recoverPin(intent: string): Promise<string | null> {
  const { files } = await pinata.files.public.list().keyvalues({ mintOperation: intent }).limit(2);
  if (files.length !== 1 || files[0].keyvalues?.mintOperation !== intent || files[0].cid === "pending") {
    return null;
  }
  return files[0].cid;
}

export async function uploadImage(file: File, intent: string): Promise<string> {
  const result = await pinata.upload.public.file(file).keyvalues({ mintOperation: intent });
  return result.cid;
}

export async function uploadMetadata(
  traits: TraitSet,
  imageIpfsHash: string,
  intent: string,
): Promise<string> {
  const metadata: GunplaCardMetadata = {
    name: traits.name,
    description: `${traits.name} — ${traits.series}. Runner: ${traits.pilotName}.`,
    image: `ipfs://${imageIpfsHash}`,
    attributes: buildOpenSeaAttributes(traits),
  };

  const result = await pinata.upload.public.json(metadata).keyvalues({ mintOperation: intent });
  return result.cid;
}
