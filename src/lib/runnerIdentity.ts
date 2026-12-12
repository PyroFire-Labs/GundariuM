import {
  createPublicClient, http, isAddress, isAddressEqual, isHex, parseAbi, toCoinType, zeroAddress, type Address,
} from "viem";
import { base, mainnet } from "viem/chains";
import { namehash, normalize } from "viem/ens";
import { ipfsToHttp } from "./ipfs";

const ENS_GATEWAY = "https://ccip.ens.xyz";
const gatewayUrls = [ENS_GATEWAY];
const baseCoinType = toCoinType(base.id);
const lookupTimeout = 5_000;
const basenameRegistry = "0xb94704422c2a1e396835a571837aa5ae53285a95";
const baseReverseRegistrar = "0x0000000000D8e504002cC26E3Ec46D81971C1664";
const registryAbi = parseAbi(["function resolver(bytes32 node) view returns (address)"]);
const reverseAbi = parseAbi(["function nameForAddr(address addr) view returns (string)"]);
const basenameAbi = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function name(bytes32 node) view returns (string)",
  "function text(bytes32 node, string key) view returns (string)",
]);
const rpcOptions = { batch: { batchSize: 25 }, retryCount: 0, timeout: 2_000 };
const baseClient = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL, rpcOptions),
});

const client = createPublicClient({
  chain: mainnet,
  transport: http(process.env.ETHEREUM_RPC_URL || "https://ethereum-rpc.publicnode.com", rpcOptions),
  ccipRead: {
    async request({ data, sender, urls }) {
      // Resolver-provided URLs are untrusted. Let ENS's public gateway
      // resolve them and let the on-chain callback verify the answer.
      if (!urls.includes(ENS_GATEWAY)) throw new Error("Unsupported ENS gateway");
      const response = await fetch(ENS_GATEWAY, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, sender }),
        redirect: "error",
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) throw new Error("ENS gateway request failed");
      const result = await response.json();
      if (typeof result.data !== "string" || !isHex(result.data)) {
        throw new Error("Invalid ENS gateway response");
      }
      return result.data;
    },
  },
});

export interface RunnerIdentity {
  source: "basename" | "ens";
  runnerName: string;
  pfpUrl: string | null;
}

function avatarUrl(record: string | null): string | null {
  if (!record || record.length > 2048) return null;
  try {
    const url = new URL(ipfsToHttp(record));
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function getBasenameResolver(node: ReturnType<typeof namehash>) {
  return baseClient.readContract({
    address: basenameRegistry, abi: registryAbi, functionName: "resolver", args: [node],
  });
}

async function lookupBasename(address: Address): Promise<RunnerIdentity | null> {
  let name = await baseClient.readContract({
    address: baseReverseRegistrar, abi: reverseAbi, functionName: "nameForAddr", args: [address],
  });
  if (!name) {
    const node = namehash(address.slice(2).toLowerCase() + ".80002105.reverse");
    const resolver = await getBasenameResolver(node);
    if (resolver === zeroAddress) return null;
    name = await baseClient.readContract({
      address: resolver, abi: basenameAbi, functionName: "name", args: [node],
    });
  }
  const runnerName = name && normalize(name);
  if (!runnerName.endsWith(".base.eth")) return null;

  const node = namehash(runnerName);
  const resolver = await getBasenameResolver(node);
  if (resolver === zeroAddress) return null;
  const args = { address: resolver, abi: basenameAbi } as const;
  const record = await baseClient.readContract({
    ...args, functionName: "addr", args: [node, baseCoinType],
  });
  const owner = record === "0x" ? await baseClient.readContract({
    ...args, functionName: "addr", args: [node],
  }) : record;
  if (!isAddress(owner, { strict: false }) || !isAddressEqual(owner, address)) return null;

  const avatar = await baseClient.readContract({
    ...args, functionName: "text", args: [node, "avatar"],
  }).catch(() => null);
  return { source: "basename", runnerName, pfpUrl: avatarUrl(avatar) };
}

async function lookupEns(address: Address): Promise<RunnerIdentity | null> {
  // The Universal Resolver verifies the forward record before returning a primary name.
  const name = await client.getEnsName({ address, gatewayUrls });
  if (!name) return null;
  const runnerName = normalize(name);
  const record = await client.getEnsText({ name: runnerName, key: "avatar", gatewayUrls }).catch(() => null);
  return { source: runnerName.endsWith(".base.eth") ? "basename" : "ens", runnerName, pfpUrl: avatarUrl(record) };
}

async function resolveIdentity(address: Address) {
  const ens = lookupEns(address).catch(() => null);
  return await lookupBasename(address).catch(() => null) ?? await ens;
}

export async function lookupRunnerIdentity(address: string): Promise<RunnerIdentity | null> {
  if (!isAddress(address, { strict: false })) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), lookupTimeout);
  });
  try {
    return await Promise.race([resolveIdentity(address).catch(() => null), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

