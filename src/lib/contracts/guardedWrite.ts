"use client";

import type { useAccount, useWriteContract } from "wagmi";

// A wallet may stop responding during a chain switch without showing a signature prompt.
const WALLET_REQUEST_TIMEOUT_MS = 20_000;
const WALLET_TIMEOUT_MESSAGE =
  "Wallet didn't respond in time. Try reconnecting your wallet or reopening the app.";

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Confirm the connector's live chain before sending a transaction and
 * time out if the wallet stops responding.
 */
export function createGuardedWrite(
  account: ReturnType<typeof useAccount>,
  chainId: number,
  writeContractAsync: ReturnType<typeof useWriteContract>["writeContractAsync"]
) {
  return async (params: Parameters<typeof writeContractAsync>[0]) => {
    if (account.connector?.getChainId) {
      const liveChainId = await account.connector.getChainId().catch(() => chainId);
      if (liveChainId !== chainId) {
        throw new Error(
          `Wallet reports it's on chain ${liveChainId}, but this needs chain ${chainId}. Try reconnecting your wallet.`
        );
      }
    }
    return withTimeout(
      writeContractAsync(params),
      WALLET_REQUEST_TIMEOUT_MS,
      WALLET_TIMEOUT_MESSAGE
    );
  };
}
