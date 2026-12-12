import { createPublicClient, http } from "viem";
import { base, baseSepolia } from "viem/chains";
import { getContracts } from "@/lib/contracts/addresses";
import { scanDailyTaskTransfers } from "@/lib/contracts/dailyTaskChecks";
import { checkRateLimit } from "@/lib/rateLimit";
import type { Address } from "viem";

export const maxDuration = 60;

const mainnet = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || undefined, { retryCount: 0, timeout: 5_000 }),
});
const sepolia = createPublicClient({
  chain: baseSepolia,
  transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC || undefined, { retryCount: 0, timeout: 5_000 }),
});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const address = params.get("address");
  const network = params.get("network");
  if (!address || !/^0x[\da-f]{40}$/i.test(address) || (network !== "8453" && network !== "84532")) {
    return Response.json({ error: "Invalid wallet or network." }, { status: 400 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (ip) {
    const limit = await checkRateLimit(`daily-tasks:${ip}`, 20, 60_000);
    if (!limit.allowed) {
      return Response.json({ error: "Please try again shortly." }, {
        status: 429,
        headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) },
      });
    }
  }

  const wallet = address.toLowerCase() as Address;
  const baseTasks = scanDailyTaskTransfers(mainnet, wallet, getContracts(base.id).gunplaCard, true,
    process.env.BASE_RPC_URL ? 9_000n : 1_900n);
  const mintTasks = network === "84532"
    ? scanDailyTaskTransfers(sepolia, wallet, getContracts(baseSepolia.id).gunplaCard, false, 1_900n)
    : baseTasks;
  const [baseResult, mintResult] = await Promise.allSettled([baseTasks, mintTasks]);

  return Response.json({
    bought: baseResult.status === "fulfilled" ? baseResult.value.bought : "unavailable",
    staked: baseResult.status === "fulfilled" ? baseResult.value.staked : "unavailable",
    minted: mintResult.status === "fulfilled" ? mintResult.value.minted : "unavailable",
  }, {
    status: baseResult.status === "rejected" && mintResult.status === "rejected" ? 503 : 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}
