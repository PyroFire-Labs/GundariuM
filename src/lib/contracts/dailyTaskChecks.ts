import { keccak256, numberToHex, pad, toHex, type Address, type Hash, type Hex, type Log, type RpcLog, zeroAddress } from "viem";

const TRANSFER = keccak256(toHex("Transfer(address,address,uint256)"));
const ZERO_TOPIC = pad(zeroAddress);
const GNRM = "0x271b01cc11032a4e23f0200f8f57eb45176ab491";
const POOL_TOPIC = pad("0x72d3338600cf47766e4f9e435be4879593870181");
const STGNRM = "0x7efdd2724910ed0e0614fa0c084eabd30c644c1d";
const MIN_BUY = 30_000n * 10n ** 18n;

type TaskClient = {
  getBlock: (args: { blockNumber: bigint } | { blockTag: "latest" }) => Promise<{ number: bigint | null; timestamp: bigint }>;
  getTransactionReceipt: (args: { hash: Hash }) => Promise<{ logs: readonly Pick<Log, "address" | "topics">[] }>;
  request: (args: {
    method: "eth_getLogs";
    params: [{ address: Address[]; topics: [Hex, null, Hex]; fromBlock: Hex; toBlock: Hex }];
  }) => Promise<readonly RpcLog[]>;
};
export type DailyTaskStatus = "verified" | "not-met" | "unavailable";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function rpcDetails(error: unknown) {
  return error instanceof Error
    ? (("details" in error && typeof error.details === "string" && error.details) || error.message).toLowerCase()
    : "";
}

async function retryRead<T>(read: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= 2 || !/rate limit|request limit|too many requests|429|timed out|timeout|temporarily unavailable/.test(rpcDetails(error))) throw error;
      await delay(250 * 2 ** attempt);
    }
  }
}

export async function firstBlockOfUtcDay(client: Pick<TaskClient, "getBlock">, tip: bigint, timestamp: bigint) {
  const midnight = timestamp - timestamp % 86_400n;
  const estimate = tip - (timestamp - midnight) / 2n;
  const guess = estimate < 0n ? 0n : estimate;
  const at = async (height: bigint) =>
    height === tip ? timestamp : (await retryRead(() => client.getBlock({ blockNumber: height }))).timestamp;

  const afterMidnight = (await at(guess)) >= midnight;
  if (afterMidnight && (guess === 0n || (await at(guess - 1n)) < midnight)) return guess;

  let low = afterMidnight ? 0n : guess + 1n;
  let high = afterMidnight ? guess - 1n : tip;
  while (low < high) {
    const mid = (low + high) / 2n;
    if ((await at(mid)) < midnight) low = mid + 1n;
    else high = mid;
  }
  return low;
}

export async function scanDailyTaskTransfers(
  client: TaskClient,
  wallet: Address,
  card: Address,
  includeGnrm: boolean,
  initialRange: bigint,
) {
  const tip = await retryRead(() => client.getBlock({ blockTag: "latest" }));
  if (tip.number === null) throw new Error("Base did not return a confirmed block");
  const end = tip.number;
  const start = await firstBlockOfUtcDay(client, end, tip.timestamp);
  const recipient = pad(wallet.toLowerCase() as Address);
  const addresses: Address[] = includeGnrm ? [card, GNRM, STGNRM] : [card];
  const poolTransactions = new Map<string, boolean>();
  let totalGNRM = 0n;
  let minted = false;
  let staked = false;
  let range = initialRange;

  for (let from = start; from <= end;) {
    const to = from + range - 1n < end ? from + range - 1n : end;
    const getLogs = () => client.request({
      method: "eth_getLogs",
      params: [{
        address: addresses,
        topics: [TRANSFER, null, recipient],
        fromBlock: numberToHex(from),
        toBlock: numberToHex(to),
      }],
    });
    let logs: Awaited<ReturnType<typeof getLogs>>;
    try {
      logs = await retryRead(getLogs);
    } catch (error) {
      if (range <= 1n || !/range|block span|too many results|response size|query returned more/.test(rpcDetails(error))) throw error;
      range /= 2n;
      continue;
    }

    for (const log of logs) {
      const token = log.address.toLowerCase();
      if (log.topics[1] === ZERO_TOPIC) {
        if (token === card.toLowerCase()) minted = true;
        if (token === STGNRM) staked = true;
      }
      if (token !== GNRM || !log.transactionHash || totalGNRM >= MIN_BUY || !/^0x[\da-f]{64}$/i.test(log.data)) continue;
      const hash = log.transactionHash;
      if (!poolTransactions.has(hash)) {
        const receipt = await retryRead(() => client.getTransactionReceipt({ hash }));
        poolTransactions.set(hash, receipt.logs.some((entry) =>
          entry.address.toLowerCase() === GNRM && entry.topics[0] === TRANSFER && entry.topics[1] === POOL_TOPIC
        ));
      }
      if (poolTransactions.get(hash)) totalGNRM += BigInt(log.data);
    }

    if (minted && (!includeGnrm || (staked && totalGNRM >= MIN_BUY))) break;
    from = to + 1n;
  }

  return {
    minted: minted ? "verified" : "not-met",
    staked: staked ? "verified" : "not-met",
    bought: totalGNRM >= MIN_BUY ? "verified" : "not-met",
  } satisfies Record<string, DailyTaskStatus>;
}
