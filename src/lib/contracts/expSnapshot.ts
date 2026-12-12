export interface WalletExpSnapshot {
  currentStreak: number;
  mintedCount: number;
  lastCheckInDay: number;
  totalExp: number | null;
  syncing: boolean;
}

export function summarizeWalletExp(
  [current, , total, lastDay]: readonly [bigint, bigint, bigint, bigint, bigint],
  cards: bigint,
  bonusExp: number | null,
  syncing: boolean,
): WalletExpSnapshot {
  const currentStreak = Number(current);
  const mintedCount = Number(cards);
  const baseExp = currentStreak * 10 + Number(total) * 5 + mintedCount * 25;
  return {
    currentStreak,
    mintedCount,
    lastCheckInDay: Number(lastDay),
    totalExp: bonusExp === null ? null : baseExp + bonusExp,
    syncing,
  };
}
