"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { erc20Abi, formatUnits, isHash, type Address, type Hash } from "viem";
import { base } from "viem/chains";
import { useAccount, useConfig, usePublicClient, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { getAccount } from "wagmi/actions";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import {
  GNRM_ADDRESS,
  GNRM_DECIMALS,
  STGNRM_ADDRESS,
  gnrmStakingAbi,
  isGnrmUnlocked,
  matchesGnrmReceipt,
  parseGnrmAmount,
  type GnrmAction,
} from "@/lib/contracts/gnrmStaking";

type PendingTransaction = { hash: Hash; action: GnrmAction; amount: string };
const confirmations = { approve: "GNRM approved. You can now stake.", stake: "Stake confirmed.", unstake: "Unstake confirmed." };
const tokenFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const primaryButton = "rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-black hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45";

function formatBalance(balance: bigint) {
  const value = Number(formatUnits(balance, GNRM_DECIMALS));
  return value > 0 && value < 0.000001 ? "<0.000001" : tokenFormatter.format(value);
}

function readPending(key: string): PendingTransaction | null {
  try {
    const record = JSON.parse(sessionStorage.getItem(key) ?? "null");
    return record && typeof record.hash === "string" && isHash(record.hash)
      && (record.action === "approve" || record.action === "stake" || record.action === "unstake")
      && typeof record.amount === "string" && /^[1-9]\d{0,77}$/.test(record.amount)
      ? record : null;
  } catch {
    return null;
  }
}

function savePending(key: string, transaction: PendingTransaction | null) {
  try {
    if (transaction) sessionStorage.setItem(key, JSON.stringify(transaction));
    else sessionStorage.removeItem(key);
  } catch {
    // Tracking still works in this page when browser storage is unavailable.
  }
}

export function GnrmStaking() {
  const { address, isConnected } = useAccount();

  return address && isConnected ? (
    <StakingPosition key={address.toLowerCase()} address={address} />
  ) : (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
      <p className="mb-4 text-sm text-[var(--foreground)]/75">Connect your wallet to view and manage your GNRM position.</p>
      <ConnectButton connectOnly />
    </div>
  );
}

function StakingPosition({ address }: { address: Address }) {
  const config = useConfig();
  const account = useAccount();
  const publicClient = usePublicClient({ chainId: base.id });
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const queryClient = useQueryClient();
  const wallet = address.toLowerCase();
  const pendingKey = "gundarium:base:gnrm-staking:" + wallet;
  const [mode, setMode] = useState<"stake" | "unstake">("stake");
  const [amountText, setAmountText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [transaction, setTransaction] = useState(() => readPending(pendingKey));
  const submitting = useRef(false);

  const readPosition = useQuery({
    queryKey: ["gnrm-staking", wallet],
    enabled: !!publicClient,
    queryFn: async () => {
      if (!publicClient) throw new Error("Base is unavailable");
      const block = await publicClient.getBlock({ blockTag: "latest" });
      const [available, staked, allowance, unlockDate, lockDuration] = await publicClient.multicall({
        allowFailure: false,
        blockNumber: block.number,
        contracts: [
          { address: GNRM_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: [address] },
          { address: STGNRM_ADDRESS, abi: gnrmStakingAbi, functionName: "balanceOf", args: [address] },
          { address: GNRM_ADDRESS, abi: erc20Abi, functionName: "allowance", args: [address, STGNRM_ADDRESS] },
          { address: STGNRM_ADDRESS, abi: gnrmStakingAbi, functionName: "unlockDate", args: [address] },
          { address: STGNRM_ADDRESS, abi: gnrmStakingAbi, functionName: "lockDuration" },
        ],
      });
      return { available, staked, allowance, unlockDate, lockDuration, timestamp: block.timestamp };
    },
    refetchInterval: 12_000,
    retry: 1,
  });

  const receipt = useWaitForTransactionReceipt({
    hash: transaction?.hash,
    chainId: base.id,
    timeout: 90_000,
    query: { enabled: !!transaction, retry: false },
  });
  const { data: confirmedReceipt } = receipt;
  const { refetch: refreshPosition } = readPosition;

  useEffect(() => {
    if (!confirmedReceipt) return;
    savePending(pendingKey, null);
    void refreshPosition();
    void queryClient.invalidateQueries({ queryKey: ["daily-tasks", wallet] });
  }, [confirmedReceipt, pendingKey, queryClient, refreshPosition, wallet]);

  const position = readPosition.data;
  const wrongChain = account.chainId !== base.id;
  const amount = parseGnrmAmount(amountText);
  const balance = mode === "stake" ? position?.available : position?.staked;
  const locked = !!position && position.staked > 0n && !isGnrmUnlocked(position.unlockDate, position.timestamp);
  const action: GnrmAction = mode === "stake" && amount && position && amount > position.allowance ? "approve" : mode;
  const tracking = !!transaction && !confirmedReceipt;
  const busy = signing || tracking;
  const valid = !!position && !readPosition.isError && amount !== null && balance !== undefined && amount <= balance
    && (mode === "stake" || !locked);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!publicClient || wrongChain || !valid || amount === null || busy || submitting.current) return;
    submitting.current = true;
    setSigning(true);
    setError(null);
    try {
      const caller = { account: address, chainId: base.id } as const;
      const call = action === "approve" ? {
        ...caller, address: GNRM_ADDRESS, abi: gnrmStakingAbi, functionName: "approve",
        args: [STGNRM_ADDRESS, amount],
      } as const : {
        ...caller, address: STGNRM_ADDRESS, abi: gnrmStakingAbi, functionName: action,
        args: [address, amount],
      } as const;
      const simulation = await publicClient.simulateContract(call);
      if (simulation.result === false) throw new Error("Approval failed");

      const current = getAccount(config);
      if (current.address?.toLowerCase() !== wallet || current.chainId !== base.id ||
          !current.connector || current.connector.uid !== account.connector?.uid) {
        setError("Your wallet changed. Confirm the account and network before trying again.");
        return;
      }

      const hash = await writeContractAsync({ ...call, connector: current.connector });
      const next = { hash, action, amount: amount.toString() };
      savePending(pendingKey, next);
      setTransaction(next);
      if (action !== "approve") setAmountText("");
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      setError(/user rejected|user denied/i.test(detail)
        ? "Transaction cancelled."
        : /tokens are still locked/i.test(detail) ? "Your position is still locked. Refresh the unlock time and try again."
          : "Couldn’t submit the transaction. Check your wallet activity before retrying.");
      void refreshPosition();
    } finally {
      submitting.current = false;
      setSigning(false);
    }
  }

  const success = !!transaction && !!confirmedReceipt
    && matchesGnrmReceipt(confirmedReceipt, transaction.action, address, BigInt(transaction.amount));
  const hash = confirmedReceipt?.transactionHash ?? transaction?.hash;
  const unlockTime = locked && position ? new Date(Number(position.unlockDate) * 1000).toISOString() : null;
  const lockDuration = position?.lockDuration;
  const lockPeriod = lockDuration && (lockDuration % 3600n === 0n
    ? String(lockDuration / 3600n) + " hours" : String(lockDuration) + " seconds");

  return (
    <section className="space-y-4">
      <dl className="grid gap-px overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--border)] sm:grid-cols-3">
        <div className="min-w-0 bg-[var(--surface)] p-4">
          <dt className="text-xs text-[var(--foreground)]/65">Available GNRM</dt>
          <dd className="mt-1 break-words text-lg font-bold tabular-nums">{position ? formatBalance(position.available) : "—"}</dd>
        </div>
        <div className="min-w-0 bg-[var(--surface)] p-4">
          <dt className="text-xs text-[var(--foreground)]/65">Staked GNRM</dt>
          <dd className="mt-1 break-words text-lg font-bold tabular-nums">{position ? formatBalance(position.staked) : "—"}</dd>
        </div>
        <div className="min-w-0 bg-[var(--surface)] p-4">
          <dt className="text-xs text-[var(--foreground)]/65">Withdrawal status</dt>
          <dd className="mt-1 text-sm font-semibold">
            {!position || position.staked === 0n ? "—" : unlockTime ? (
              <>Unlocks <time dateTime={unlockTime}>{unlockTime.replace("T", " ").slice(0, 16)} UTC</time></>
            ) : "Ready to unstake"}
          </dd>
        </div>
      </dl>

      <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex gap-2" aria-label="Staking action">
          {(["stake", "unstake"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={mode === option} disabled={busy}
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-semibold capitalize aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)] disabled:opacity-50"
              onClick={() => { setMode(option); setAmountText(""); setError(null); }}>
              {option}
            </button>
          ))}
        </div>

        {readPosition.isPending && <p role="status" className="text-sm">Reading your position from Base…</p>}
        {readPosition.isError && (
          <p role="status" className="text-sm">
            Couldn’t refresh your position. <button type="button" className="underline" onClick={() => void refreshPosition()}>Retry</button>
          </p>
        )}

        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="gnrm-amount" className="block text-sm font-semibold">Amount in GNRM</label>
          <div className="flex gap-2">
            <input id="gnrm-amount" type="text" inputMode="decimal" maxLength={79} placeholder="0.0" value={amountText}
              onChange={(event) => setAmountText(event.target.value)} disabled={busy}
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-base" />
            <button type="button" disabled={!balance || busy}
              onClick={() => { if (balance !== undefined) setAmountText(formatUnits(balance, GNRM_DECIMALS)); }}
              className="rounded-lg border border-[var(--border)] px-3 text-sm font-semibold disabled:opacity-40">Max</button>
          </div>

          {mode === "stake" && !!lockPeriod && (
            <p className="text-xs text-[var(--foreground)]/75">
              {position && position.staked > 0n
                ? "Adding GNRM restarts the lock on your entire position for " + lockPeriod + "."
                : "New stakes are locked for " + lockPeriod + "."}
            </p>
          )}
          {amountText.trim() && amount === null && <p className="text-xs text-[var(--foreground)]/75">Enter a positive amount with up to 18 decimal places.</p>}
          {amount !== null && balance !== undefined && amount > balance && <p className="text-xs text-[var(--foreground)]/75">Amount exceeds your {mode === "stake" ? "available" : "staked"} balance.</p>}
          {mode === "unstake" && locked && <p className="text-xs text-[var(--foreground)]/75">You can withdraw when the lock expires.</p>}
          {action === "approve" && valid && !wrongChain && <p className="text-xs text-[var(--foreground)]/75">Approve this amount in your wallet, then select Stake GNRM.</p>}
          {wrongChain ? (
            <button type="button" className={primaryButton} disabled={busy || switching}
              onClick={async () => {
                setError(null);
                try { await switchChainAsync({ chainId: base.id }); }
                catch { setError("Switch to Base in your wallet to manage your stake."); }
              }}>
              {switching ? "Switching…" : "Switch to Base"}
            </button>
          ) : (
            <button type="submit" className={primaryButton} disabled={!valid || busy}>
              {signing ? "Check your wallet…" : action === "approve" ? "Approve GNRM" : action === "stake" ? "Stake GNRM" : "Unstake GNRM"}
            </button>
          )}
        </form>

        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {transaction && hash && (
          <div role="status" className="space-y-1 text-sm">
            <p>
              {confirmedReceipt ? success ? confirmations[transaction.action]
                : "This transaction did not complete the requested action."
                : receipt.isError ? "Confirmation is pending. Check your wallet before retrying."
                  : "Waiting for confirmation on Base…"}
            </p>
            <div className="flex flex-wrap gap-3">
              <a href={"https://basescan.org/tx/" + hash} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] underline">View transaction</a>
              {tracking && receipt.isError && (
                <button type="button" onClick={() => void receipt.refetch()} className="underline">Check status</button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

