import { createPublicClient, http, keccak256, isAddressEqual, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { getContracts } from "@/lib/contracts/addresses";
import { GUNPLA_CARD_ABI } from "@/lib/contracts/abis/GunplaCard";
import { MINT_ABI } from "@/lib/contracts/abis/MintAuthorization";
import { mintTypedData } from "@/lib/contracts/mintAuthorization";
import { TARGET_CHAIN, TARGET_CHAIN_ID } from "@/lib/targetChain";
import { readRuntimeSecrets } from "@/lib/dopplerRuntime";
import type { TraitSet } from "@/types/nft";

// Server-only. Use a dedicated, unfunded attestation account supplied at runtime.
async function issuer() {
  const { MINT_ATTESTATION_KEY: key } = await readRuntimeSecrets(["MINT_ATTESTATION_KEY"]);
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key) || TARGET_CHAIN.id !== TARGET_CHAIN_ID) {
    throw new Error("Issuance unavailable");
  }
  const chainId = TARGET_CHAIN_ID;
  const contract = getContracts(chainId).gunplaCard;
  const signer = privateKeyToAccount(key as Hex);
  const rpc = chainId === 8453 ? process.env.BASE_RPC_URL : process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC;
  if (rpc && new URL(rpc).protocol !== "https:") throw new Error("Invalid RPC configuration");
  const client = createPublicClient({ chain: TARGET_CHAIN, transport: http(rpc, { timeout: 4000, retryCount: 0 }) });
  const [actualChain, authorized, phase, token] = await Promise.all([
    client.getChainId(),
    client.readContract({ address: contract, abi: MINT_ABI, functionName: "mintSigner" }),
    client.readContract({ address: contract, abi: GUNPLA_CARD_ABI, functionName: "mintPhase" }),
    client.readContract({ address: contract, abi: GUNPLA_CARD_ABI, functionName: "usdc" }),
  ]);
  if (actualChain !== chainId || !isAddressEqual(authorized, signer.address)) throw new Error("Issuer mismatch");
  if (phase === 0 || (chainId === 8453 && !isAddressEqual(token, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"))) {
    throw new Error("Mint terms unavailable");
  }
  return async (grant: string, recipient: Address, uri: string, traits: TraitSet) => {
    const permit = { id: keccak256(`0x${grant}`), recipient, chainId, deadline: Math.floor(Date.now()/1000) + 3600 };
    const signature = await signer.signTypedData(mintTypedData(contract, uri, traits, permit));
    return { ...permit, signature };
  };
}

// Coalesce readiness probes without keeping a signing key in the cache.
let check: Promise<boolean> | undefined;
let validUntil = 0;
export function issuanceReady() {
  if (process.env.NEXT_PUBLIC_MINT_ENABLED !== "true" || !process.env.GOOGLE_AI_API_KEY ||
      !process.env.PINATA_JWT || !(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) ||
      !(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)) return Promise.resolve(false);
  if (!check || Date.now() >= validUntil) {
    validUntil = Date.now() + 15_000;
    check = issuer().then(() => true, () => false);
  }
  return check;
}

export const verifiedIssuer = issuer;
