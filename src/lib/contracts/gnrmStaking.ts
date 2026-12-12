import { decodeEventLog, maxUint256, parseAbi, parseUnits, type Address, type TransactionReceipt } from "viem";

export const GNRM_ADDRESS = "0x271b01cC11032a4E23F0200f8F57Eb45176ab491";
export const STGNRM_ADDRESS = "0x7EFDd2724910eD0e0614FA0c084eABD30c644C1D";
export const GNRM_DECIMALS = 18;

export const gnrmStakingAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function unlockDate(address account) view returns (uint256)",
  "function lockDuration() view returns (uint256)",
  "function stake(address to, uint256 amount)",
  "function unstake(address to, uint256 amount)",
  "event Deposit(address indexed account, uint256 depositTimestamp, uint256 amount)",
  "event Withdraw(address indexed account, uint256 depositTimestamp, uint256 amount)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
]);

export type GnrmAction = "approve" | "stake" | "unstake";

export function parseGnrmAmount(input: string): bigint | null {
  const text = input.trim();
  // Viem rounds excess decimal places. Reject them before encoding a transaction.
  if (!/^(?:\d{1,60}(?:\.\d{0,18})?|\.\d{1,18})$/.test(text)) return null;
  const amount = parseUnits(text, GNRM_DECIMALS);
  return amount > 0n && amount <= maxUint256 ? amount : null;
}

export function isGnrmUnlocked(unlockDate: bigint, blockTimestamp: bigint) {
  // The staking contract requires the block timestamp to exceed the unlock date.
  return blockTimestamp > unlockDate;
}

export function matchesGnrmReceipt(
  receipt: Pick<TransactionReceipt, "status" | "logs">,
  action: GnrmAction,
  account: Address,
  amount: bigint,
) {
  if (receipt.status !== "success") return false;
  const expectedAddress = action === "approve" ? GNRM_ADDRESS : STGNRM_ADDRESS;
  return receipt.logs.some((log) => {
    if (log.address.toLowerCase() !== expectedAddress.toLowerCase()) return false;
    try {
      const event = decodeEventLog({ abi: gnrmStakingAbi, data: log.data, topics: log.topics });
      if (action === "approve") {
        return event.eventName === "Approval"
          && event.args.owner.toLowerCase() === account.toLowerCase()
          && event.args.spender.toLowerCase() === STGNRM_ADDRESS.toLowerCase()
          && event.args.value === amount;
      }

      return event.eventName === (action === "stake" ? "Deposit" : "Withdraw")
        && event.args.account.toLowerCase() === account.toLowerCase()
        && event.args.amount === amount;
    } catch {
      return false;
    }
  });
}

