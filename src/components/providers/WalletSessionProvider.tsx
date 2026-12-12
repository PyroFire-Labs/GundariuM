"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useAccountEffect } from "wagmi";
import { useSiweSession } from "@/lib/hooks/useSiweSession";
import { useSiweSignIn } from "@/lib/hooks/useSiweSignIn";

type WalletSession = ReturnType<typeof useSiweSession> & {
  signIn: ReturnType<typeof useSiweSignIn>;
  signOutError: string | null;
};

const WalletSessionContext = createContext<WalletSession | null>(null);

export function WalletSessionProvider({ children }: { children: ReactNode }) {
  const session = useSiweSession();
  const signIn = useSiweSignIn(session.refresh);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useAccountEffect({
    onConnect() {
      setSignOutError(null);
    },
    onDisconnect() {
      signIn.cancel();
      setSignOutError(null);
      void (async () => {
        try {
          const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
          if (!response.ok) throw new Error();
          await session.refresh();
        } catch {
          setSignOutError("Unable to refresh sign-out status. Please try again.");
        }
      })();
    },
  });

  return (
    <WalletSessionContext.Provider value={{ ...session, signIn, signOutError }}>
      {children}
    </WalletSessionContext.Provider>
  );
}

export function useWalletSession() {
  const session = useContext(WalletSessionContext);
  if (!session) throw new Error("Wallet session provider is required.");
  return session;
}
