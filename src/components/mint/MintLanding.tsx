"use client";

import { useEffect, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { useMintStore } from "@/store/useMintStore";
import { FACTIONS, FACTION_KEYS } from "@/lib/constants/factions";
import type { FactionKey } from "@/lib/constants/factions";

export function MintLanding() {
  const { setFaction, setGenerationResult, goTo, setError } = useMintStore();
  const [selectedFaction, setSelectedFaction] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/mint-readiness", { cache: "no-store", signal: AbortSignal.timeout(7000) })
      .then(async res => res.ok && (await res.json()).ready === true)
      .catch(() => false)
      .then(value => { if (!cancelled) setReady(value); });
    return () => { cancelled = true; };
  }, [attempt]);

  async function handleMint() {
    if (!ready || !turnstileToken || generating) return;
    setGenerating(true);
    setFaction(selectedFaction);
    goTo("generating");

    try {
      const res = await fetch("/api/generate-kitbash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ faction: selectedFaction, turnstileToken }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Generation failed");
      }

      const data = await res.json();
      setGenerationResult(data);
    } catch (err) {
      goTo("idle");
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  }

  const factionKeys = FACTION_KEYS.filter((k) => k !== "UNKNOWN");

  return (
    <div className="flex flex-col items-center gap-8">
      {/* Faction selector */}
      <div className="w-full max-w-3xl">
        <h3 className="text-sm font-[family-name:var(--font-orbitron)] text-[var(--foreground)]/60 mb-3 text-center">
          CHOOSE FACTION (OPTIONAL)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          <button
            onClick={() => setSelectedFaction(null)}
            className={`px-3 py-2 rounded-lg text-[10px] font-[family-name:var(--font-orbitron)] border transition-all ${
              selectedFaction === null
                ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]"
                : "border-[var(--border)] text-[var(--foreground)]/40 hover:border-[var(--foreground)]/20"
            }`}
          >
            RANDOM
          </button>
          {factionKeys.map((key) => {
            const f = FACTIONS[key as FactionKey];
            const label = f.name.length > 18 ? key.replace(/_/g, " ") : f.name;
            return (
              <button
                key={key}
                onClick={() => setSelectedFaction(key)}
                className={`px-3 py-2 rounded-lg text-[10px] font-[family-name:var(--font-orbitron)] border transition-all leading-tight ${
                  selectedFaction === key
                    ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--foreground)]/40 hover:border-[var(--foreground)]/20"
                }`}
                title={`${f.name} — ${f.universe}`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                  style={{ backgroundColor: f.color }}
                />
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-[var(--foreground)]/30 mt-2 text-center">
          Hover for full faction name and universe
        </p>
      </div>

      {/* Turnstile bot protection */}
      {ready && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && (
        <Turnstile
          key={attempt}
          siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
          onSuccess={setTurnstileToken}
          onExpire={() => setTurnstileToken(null)}
          onError={() => setTurnstileToken(null)}
          options={{ theme: "dark", size: "invisible", action: "mint" }}
        />
      )}

      {ready === null && <p role="status">Checking mint availability…</p>}
      {ready === false && (
        <p role="status">Minting is temporarily unavailable.{" "}
          <button className="underline" onClick={() => { setReady(null); setAttempt(n => n + 1); }}>Retry</button>
        </p>
      )}
      {ready && !turnstileToken && (
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? (
          <button className="text-sm underline" onClick={() => setAttempt(n => n + 1)}>
            Waiting for verification · Retry
          </button>
        ) : <p role="alert">Mint verification is temporarily unavailable.</p>
      )}
      <button
        onClick={handleMint}
        disabled={!ready || generating || !turnstileToken}
        className="px-8 py-4 bg-[var(--accent)] text-black font-[family-name:var(--font-orbitron)] font-bold text-lg rounded-xl hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {generating ? "GENERATING..." : "MINT YOUR GUNDAR-FRAME"}
      </button>

      <p className="text-xs text-[var(--foreground)]/40 text-center max-w-sm">
        A unique AI-generated kitbash Mobile Suit will be created just for you.
        Traits are randomly rolled with weighted rarity.
      </p>

      <p className="text-[10px] text-[var(--foreground)]/30 text-center max-w-sm">
        By pressing &quot;MINT YOUR GUNDAR-FRAME&quot; you agree to our{" "}
        <a href="/terms" className="underline hover:text-[var(--foreground)]/50 transition-colors">
          Terms of Use
        </a>{" "}
        and{" "}
        <a href="/privacy" className="underline hover:text-[var(--foreground)]/50 transition-colors">
          Privacy Notice
        </a>
        .
      </p>
    </div>
  );
}
