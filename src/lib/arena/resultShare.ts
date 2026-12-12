const MAX_TOKEN_ID = (1n << 256n) - 1n;

export interface ResultFrame {
  chainId: number;
  tokenId: bigint;
}

export interface ArenaResult {
  winner: ResultFrame;
  loser: ResultFrame;
  won: boolean;
}

export function arenaResultPath({ winner, loser, won }: ArenaResult): string {
  return `/arena/results/${won ? "win" : "loss"}-${winner.chainId}-${winner.tokenId}-${loser.chainId}-${loser.tokenId}`;
}

export function parseArenaResult(slug: string): ArenaResult | null {
  const match = /^(win|loss)-(8453|84532)-([1-9][0-9]{0,77})-(8453|84532)-([1-9][0-9]{0,77})$/.exec(slug);
  if (!match) return null;

  const [, outcome, winnerChain, winnerId, loserChain, loserId] = match;
  const winner = { chainId: Number(winnerChain), tokenId: BigInt(winnerId) };
  const loser = { chainId: Number(loserChain), tokenId: BigInt(loserId) };
  if (winner.tokenId > MAX_TOKEN_ID || loser.tokenId > MAX_TOKEN_ID) return null;
  return { winner, loser, won: outcome === "win" };
}
