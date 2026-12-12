import type { Metadata } from "next";
import { GnrmStaking } from "@/components/stake/GnrmStaking";
import { STGNRM_ADDRESS } from "@/lib/contracts/gnrmStaking";

export const metadata: Metadata = { title: "GNRM Staking — GundariuM" };

export default function StakePage() {
  return (
    <main className="mx-auto min-h-[calc(100vh-64px)] w-full max-w-2xl px-4 py-10 md:py-14">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-orbitron)] text-3xl font-black tracking-wide text-[var(--accent)] md:text-4xl">
          GNRM Staking
        </h1>
        <div className="mt-3 space-y-2 text-sm leading-relaxed text-[var(--foreground)]/75">
          <p>
            GNRM is a Superfluid Super Token on Base. Once your wallet is connected to the GNRM rewards pool,
            Superfluid streams your share of the staking rewards directly into your wallet in GNRM, second by
            second, without a daily claim.
          </p>
          <p>
            When you stake, you receive an equal amount of stGNRM as a receipt for your position. You can
            unstake and return the original GNRM to your wallet once the withdrawal lock expires.
          </p>
        </div>
      </header>
      <GnrmStaking />
      <a href={"https://basescan.org/address/" + STGNRM_ADDRESS} target="_blank" rel="noopener noreferrer"
        className="mt-4 inline-block text-xs text-[var(--foreground)]/70 underline">
        View staking contract on BaseScan
      </a>
    </main>
  );
}
