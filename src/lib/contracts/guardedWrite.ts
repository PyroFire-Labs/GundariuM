"use client";

import type { useAccount, useWriteContract } from "wagmi";
import type { Hash } from "viem";

export class WalletRequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletRequestTimeoutError";
  }
}

// A wallet may stop responding during a chain switch without showing a signature prompt.
const WALLET_REQUEST_TIMEOUT_MS = 20_000;
const WALLET_TIMEOUT_MESSAGE =
  "Wallet didn't respond in time. Try reconnecting your wallet or reopening the app.";

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new WalletRequestTimeoutError(message)), ms);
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
 * Confirm the connector's live account and chain before sending a transaction and
 * time out if the wallet stops responding.
 */
export function createGuardedWrite(
  account: ReturnType<typeof useAccount>,
  chainId: number,
  writeContractAsync: ReturnType<typeof useWriteContract>["writeContractAsync"]
) {
  return async (
    params: Parameters<typeof writeContractAsync>[0],
    onSubmitted?: (hash: Hash) => void,
  ) => {
    if (!account.connector?.getChainId || !account.address) throw new Error("Reconnect your wallet before continuing.");
    const liveChainId = await withTimeout(account.connector.getChainId(), WALLET_REQUEST_TIMEOUT_MS,
      WALLET_TIMEOUT_MESSAGE).catch(() => undefined);
    if (!liveChainId) throw new Error("Could not verify the wallet network. Reconnect and retry.");
    if (liveChainId !== chainId) {
      throw new Error(
        `Wallet reports it's on chain ${liveChainId}, but this needs chain ${chainId}. Try reconnecting your wallet.`
      );
    }
    const accounts = await withTimeout(account.connector.getAccounts(), WALLET_REQUEST_TIMEOUT_MS,
      WALLET_TIMEOUT_MESSAGE).catch(() => undefined);
    if (accounts?.[0]?.toLowerCase() !== account.address.toLowerCase()) {
      throw new Error("Wallet account changed or disconnected. Reconnect before continuing.");
    }
    return withTimeout(
      writeContractAsync(params).then((hash) => {
        // Wallets can return a hash after the original prompt timed out.
        onSubmitted?.(hash);
        return hash;
      }),
      WALLET_REQUEST_TIMEOUT_MS,
      WALLET_TIMEOUT_MESSAGE
    );
  };
}
