"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAccount, useChainId } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { useDailyCheckIn } from "@/lib/contracts/hooks/useDailyCheckIn";
import type { DailyTaskStatus } from "@/lib/contracts/dailyTaskChecks";
import { ShareButtons } from "@/components/ui/ShareButtons";
import { XDossierReward } from "@/components/tasks/XDossierReward";
import { GNRM_SWAP_URL } from "@/lib/gnrmSwapLink";
import { useExpHistory } from "@/lib/contracts/hooks/useExpHistory";


function nextUtcMidnight(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

function useCountdownToNextUtcDay(active: boolean): string {
  const [label, setLabel] = useState("");

  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const ms = nextUtcMidnight().getTime() - Date.now();
      const h = Math.floor(ms / 3_600_000);
      const m = Math.floor((ms % 3_600_000) / 60_000);
      const s = Math.floor((ms % 60_000) / 1_000);
      setLabel(`${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [active]);

  return label;
}

export default function TasksPage() {
  const { address, isConnected } = useAccount();

  if (!address || !isConnected) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="font-[family-name:var(--font-orbitron)] text-2xl font-black text-white">Daily Tasks</h1>
        <p className="text-sm text-[var(--foreground)]/70" role="status">
          Connect your wallet to earn EXP.
        </p>
        <ConnectButton connectOnly />
      </main>
    );
  }

  return <WalletTasks key={address.toLowerCase()} address={address} />;
}

function WalletTasks({ address }: { address: Address }) {
  const {
    checkedInToday: checkedInOnChain,
    phase,
    checkIn,
    contractReady,
    networkName,
    wrongChain,
    switchingNetwork,
    error: checkInError,
  } = useDailyCheckIn();
  const network = useChainId();
  const { snapshot, failed: expFailed, refreshing: refreshingExp, refresh: refreshExp } = useExpHistory(address, network);
  const currentStreak = snapshot?.currentStreak;
  const mintedCount = snapshot?.mintedCount;
  const exp = snapshot?.totalExp;
  const [utcDay, setUtcDay] = useState(() => Math.floor(Date.now() / 86_400_000));
  useEffect(() => {
    const timer = window.setTimeout(
      () => setUtcDay(Math.floor(Date.now() / 86_400_000)),
      Math.max(0, (utcDay + 1) * 86_400_000 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [utcDay]);
  const checkedInToday = checkedInOnChain || snapshot?.lastCheckInDay === utcDay;
  const tasks = useQuery({
    queryKey: ["daily-tasks", address.toLowerCase(), network],
    queryFn: async ({ signal }): Promise<Record<"bought" | "minted" | "staked", DailyTaskStatus>> => {
      const response = await fetch(`/api/daily-tasks?address=${address}&network=${network}`, { signal });
      if (!response.ok) throw new Error("Daily task check unavailable");
      return response.json();
    },
    retry: false,
    staleTime: 30_000,
  });
  const gnrmVerified = tasks.data?.bought === "verified";
  const mintedToday = tasks.data?.minted === "verified";
  const stakedToday = tasks.data?.staked === "verified";
  const refreshing = tasks.isFetching;
  const checkTasks = () => tasks.refetch({ cancelRefetch: false });
  const taskError = (task: "bought" | "minted" | "staked") =>
    !refreshing && (tasks.isError || tasks.data?.[task] === "unavailable")
      ? "Couldn’t verify this task on Base. Try again shortly."
      : null;
  const countdown = useCountdownToNextUtcDay(checkedInToday);

  const previousTasks = useRef<typeof tasks.data>(undefined);
  useEffect(() => {
    if (!tasks.data) return;
    const prior = previousTasks.current;
    previousTasks.current = tasks.data;
    if (prior && (
      (prior.bought !== "verified" && tasks.data.bought === "verified") ||
      (prior.minted !== "verified" && tasks.data.minted === "verified") ||
      (prior.staked !== "verified" && tasks.data.staked === "verified")
    )) void refreshExp();
  }, [tasks.data, refreshExp]);

  const handleCheckIn = async () => {
    if (await checkIn()) await refreshExp();
  };

  const handleGnrmCheck = async () => {
    const result = await checkTasks();
    if (result.isSuccess && result.data?.bought === "not-met") {
      window.location.assign(GNRM_SWAP_URL);
    }
  };

  const handleStakeCheck = async () => {
    const result = await checkTasks();
    if (result.isSuccess && result.data?.staked === "not-met") {
      window.location.assign("/stake");
    }
  };

  return (
    <main className="min-h-screen px-4 py-8 md:py-12">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 text-center">
          <div className="font-[family-name:var(--font-orbitron)] text-xs font-bold tracking-[0.3em] text-[var(--accent)]/60 uppercase">
            Frame-Runner
          </div>
          <h1 className="mt-2 font-[family-name:var(--font-orbitron)] text-2xl font-black tracking-wider text-white md:text-3xl">
            DAILY TASKS
          </h1>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-center">
            <div className="text-[10px] font-[family-name:var(--font-orbitron)] tracking-widest text-[var(--foreground)]/50 uppercase">
              {exp != null && snapshot?.syncing ? "Saved EXP" : "Total EXP"}
            </div>
            <div aria-live="polite" className="font-[family-name:var(--font-orbitron)] text-2xl font-black text-[var(--accent)]">
              {exp != null ? exp.toLocaleString() : expFailed && !refreshingExp ? "Unavailable" : "Syncing…"}
            </div>
            {exp != null && snapshot?.syncing && !expFailed && (
              <p role="status" className="mt-1 text-xs text-[var(--foreground)]/70">Syncing EXP history…</p>
            )}
            {expFailed && !refreshingExp && (
              <button type="button" onClick={refreshExp} className="mt-1 text-xs text-[var(--foreground)] underline">
                {exp == null ? "Retry EXP" : "Refresh last synced EXP"}
              </button>
            )}
          </div>
          <div className="text-center">
            <div className="text-[10px] font-[family-name:var(--font-orbitron)] tracking-widest text-[var(--foreground)]/50 uppercase">
              Daily Streak
            </div>
            <div className="font-[family-name:var(--font-orbitron)] text-2xl font-black text-[var(--accent)]">
              {currentStreak ?? "—"}
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <TaskRow
            title="Check In"
            subtitle="Each day in your current streak adds 10 EXP"
            expLabel="+5 EXP per check-in"
            done={checkedInToday}
            countdown={checkedInToday ? countdown : undefined}
            actionLabel={
              !contractReady ? "Unavailable" :
              switchingNetwork ? "Switching…" :
              wrongChain ? `Switch to ${networkName}` :
              phase === "checking-in" ? "Checking In..." : "Check In"
            }
            onAction={handleCheckIn}
            disabled={!contractReady || switchingNetwork || phase === "checking-in"}
            error={checkInError}
          />
          <TaskRow
            title="Buy GNRM"
            subtitle="Buy 30,000+ GNRM today"
            expLabel="+12 EXP"
            done={gnrmVerified}
            actionLabel={
              refreshing ? "Checking…" : taskError("bought") ? "Retry" : tasks.data?.bought === "not-met" ? "Buy GNRM" : "Check"
            }
            onAction={handleGnrmCheck}
            disabled={refreshing}
            error={taskError("bought")}
          />
          <TaskRow
            title="Mint a Gundar-Frame"
            subtitle="Mint today to complete this task"
            expLabel="+25 EXP"
            done={mintedToday}
            linkHref={mintedCount === 0 && tasks.isSuccess && tasks.data.minted === "not-met" ? "/mint" : undefined}
            linkLabel="Mint Now"
            actionLabel={
              refreshing ? "Checking…" : taskError("minted") ? "Retry" : tasks.data?.minted === "not-met" ? "Recheck" : "Check"
            }
            onAction={checkTasks}
            disabled={refreshing}
            error={taskError("minted")}
          />
          <TaskRow
            title="Stake Token"
            subtitle="Stake GNRM today"
            expLabel="+50 EXP"
            done={stakedToday}
            actionLabel={
              refreshing ? "Checking…" : taskError("staked") ? "Retry" : tasks.data?.staked === "not-met" ? "Stake GNRM" : "Check"
            }
            onAction={handleStakeCheck}
            disabled={refreshing}
            error={taskError("staked")}
          />
        </div>
        <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-[family-name:var(--font-orbitron)] text-sm font-bold text-white">Share Your Dossier</h2>
          <div className="my-3">
            <Suspense fallback={null}><XDossierReward wallet={address} exp={exp} onAward={refreshExp} /></Suspense>
          </div>
          {exp != null && currentStreak != null && (
            <ShareButtons dossier={{ address, streak: currentStreak, exp }} hideX />
          )}
        </section>
      </div>
    </main>
  );
}

function TaskRow({
  title,
  subtitle,
  expLabel,
  done,
  countdown,
  actionLabel,
  onAction,
  disabled,
  linkHref,
  linkLabel,
  error,
}: {
  title: string;
  subtitle?: string;
  expLabel: string;
  done?: boolean;
  countdown?: string;
  actionLabel?: string;
  onAction?: () => void;
  disabled?: boolean;
  linkHref?: string;
  linkLabel?: string;
  error?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="min-w-0 flex-1">
        <div className="font-[family-name:var(--font-orbitron)] text-sm font-bold text-white">{title}</div>
        {subtitle && <div className="text-[10px] text-[var(--foreground)]/50">{subtitle}</div>}
        <div className="font-mono text-[10px] text-[var(--accent)]">{expLabel}</div>
        {error && <p role="status" className="mt-1 text-xs text-red-400 wrap-anywhere">{error}</p>}
      </div>
      {done && countdown ? (
        <span className="font-mono text-xs text-[var(--foreground)]/60 border border-[var(--border)] rounded-full px-3 py-1">
          {countdown}
        </span>
      ) : done ? (
        <span className="font-[family-name:var(--font-orbitron)] text-[10px] font-bold tracking-widest text-[var(--accent)] uppercase">
          Done
        </span>
      ) : linkHref ? (
        <Link
          href={linkHref}
          target={linkHref.startsWith("http") ? "_blank" : undefined}
          rel={linkHref.startsWith("http") ? "noopener noreferrer" : undefined}
          className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2 font-[family-name:var(--font-orbitron)] text-[10px] font-bold tracking-wider text-black transition-all hover:scale-105"
        >
          {linkLabel}
        </Link>
      ) : onAction ? (
        <button
          onClick={onAction}
          disabled={disabled}
          className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2 font-[family-name:var(--font-orbitron)] text-[10px] font-bold tracking-wider text-black transition-all hover:scale-105 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
