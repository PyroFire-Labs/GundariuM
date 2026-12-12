import { createPublicClient, http } from "viem";
import { base, baseSepolia } from "viem/chains";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { getContracts } from "@/lib/contracts/addresses";
import { loadCardArtwork } from "@/lib/cardArtwork";
import type { ResultFrame } from "./resultShare";

const clients = {
  [base.id]: createPublicClient({
    chain: base,
    transport: http(process.env.BASE_RPC_URL || "https://mainnet.base.org", { timeout: 5000, retryCount: 1 }),
    batch: { multicall: true },
  }),
  [baseSepolia.id]: createPublicClient({
    chain: baseSepolia,
    transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC || "https://sepolia.base.org", { timeout: 5000, retryCount: 1 }),
    batch: { multicall: true },
  }),
};

export interface ResultArtwork {
  name: string;
  image: string | null;
}

export async function loadResultArtwork({ chainId, tokenId }: ResultFrame): Promise<ResultArtwork> {
  const client = chainId === base.id ? clients[base.id] : clients[baseSepolia.id];
  const address = getContracts(chainId).gunplaCard;
  const [traits, tokenUri] = await Promise.all([
    client.readContract({ address, abi: GUNPLA_CARD_ABI, functionName: "getTraits", args: [tokenId] }).catch(() => null),
    client.readContract({ address, abi: GUNPLA_CARD_ABI, functionName: "tokenURI", args: [tokenId] }).catch(() => null),
  ]);
  const name = traits?.name.trim() || `Frame #${tokenId}`;
  const card = tokenUri ? await loadCardArtwork(tokenUri, "arena") : null;
  return { name, image: card?.imageUrl ?? null };
}
