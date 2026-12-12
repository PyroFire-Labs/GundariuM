"use client";

import { useState } from "react";
import { useReadContract, useWriteContract, usePublicClient, useAccount, useSwitchChain } from "wagmi";
import { DAILY_CHECKIN_ABI } from "@/lib/contracts/abis/DailyCheckIn";
import { getContracts, isPlaceholder } from "@/lib/contracts/addresses";
import { TARGET_CHAIN, TARGET_CHAIN_ID } from "@/lib/targetChain";

export type CheckInPhase = "idle" | "checking-in" | "done" | "error";

export function useDailyCheckIn() {
  const [phase, setPhase] = useState<CheckInPhase>("idle");
  const [error, setError] = useState<string | null>(null);

  const { address, chainId, isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: TARGET_CHAIN_ID });
  const { switchChainAsync, isPending: switchingNetwork } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const wrongChain = isConnected && chainId !== TARGET_CHAIN_ID;

  let contracts: ReturnType<typeof getContracts> | null = null;
  try {
    contracts = getContracts(TARGET_CHAIN_ID);
  } catch {
    /* unsupported chain */
  }

  const checkInAddress = contracts?.dailyCheckIn;
  const contractReady = !!checkInAddress && !isPlaceholder(checkInAddress);

  const { data: streakData, refetch: refetchStreak } = useReadContract({
    address: checkInAddress,
    abi: DAILY_CHECKIN_ABI,
    functionName: "getStreak",
    args: address ? [address] : undefined,
    chainId: TARGET_CHAIN_ID,
    query: { enabled: contractReady && isConnected && !!address },
  });

  const [current, longest, total, lastDay, weekCount] = streakData ?? [0n, 0n, 0n, 0n, 0n];
  const today = BigInt(Math.floor(Date.now() / 86_400_000));
  const checkedInToday = lastDay === today;
  const perfectWeek = weekCount === 7n;

  const checkIn = async () => {
    if (!isConnected || !address || !contracts || !contractReady || !publicClient) return;
    setError(null);
    if (wrongChain) {
      try {
        await switchChainAsync({ chainId: TARGET_CHAIN_ID });
      } catch {
        setError(`Switch to ${TARGET_CHAIN.name} in your wallet to check in.`);
      }
      return;
    }
    setPhase("checking-in");
    try {
      const tx = await writeContractAsync({
        address: contracts.dailyCheckIn,
        abi: DAILY_CHECKIN_ABI,
        functionName: "checkIn",
        account: address,
        chainId: TARGET_CHAIN_ID,
        args: [],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 60_000 * 5 });

      // waitForTransactionReceipt resolves normally on a reverted tx too —
      // it doesn't throw. Without this check a revert (out of gas, RPC
      // hiccup, anything) still showed "done" and refetched, silently
      // reading back the unchanged on-chain state as if it had succeeded.
      if (receipt.status === "reverted") {
        setError("Check-in transaction reverted on-chain — please try again");
        setPhase("error");
        return;
      }

      await refetchStreak();
      setPhase("done");
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Check-in failed";
      setError(/user rejected|user denied/i.test(msg) ? "Transaction cancelled" : "Couldn’t confirm your check-in. Check your wallet activity before retrying.");
      setPhase("error");
    }
  };

  return {
    currentStreak: Number(current),
    longestStreak: Number(longest),
    totalCheckIns: Number(total),
    checkInsThisWeek: Number(weekCount),
    perfectWeek,
    checkedInToday,
    phase,
    error,
    contractReady,
    networkName: TARGET_CHAIN.name,
    wrongChain,
    switchingNetwork,
    checkIn,
    reset: () => {
      setPhase("idle");
      setError(null);
    },
  };
}
