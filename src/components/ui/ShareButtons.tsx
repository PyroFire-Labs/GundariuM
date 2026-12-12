"use client";

import { useCallback, useState } from "react";
import type { Rarity } from "@/types/nft";
import { displayRarity } from "@/types/nft";
import { CONTRACT_ADDRESSES } from "@/lib/contracts/addresses";

const SITE_URL = "https://gundarium.xyz";
const DEFAULT_TEXT =
  "GundariuM — AI-generated kitbash Gundar-Frames minted as NFT battle cards on Base. Mint your own at gundarium.xyz.";

interface ShareButtonsProps {
  /** Optional minted card context — when provided, the share line is personalized. */
  card?: {
    name: string;
    rarity: Rarity;
    tokenId: bigint | null;
    chainId?: number;
  };
  /** Optional Arena battle context — shown after any battle, win or loss. */
  battle?: {
    playerName: string;
    enemyName: string;
    hpPct: number;
    won: boolean;
    resultPath: string;
  };
  /** Optional Frame-Runner dossier context. */
  dossier?: {
    address: `0x${string}`;
    streak: number;
    exp: number;
  };
  /** Feature X and Telegram on the mint confirmation screen. */
  promoteMintShare?: boolean;
  /** Use the X reward controls for sharing on the Daily Tasks page. */
  hideX?: boolean;
  /** Icon-only, tighter-spaced rendering for dense placements like the collection grid. */
  compact?: boolean;
}

function buildShareText(
  props: Pick<ShareButtonsProps, "card" | "battle" | "dossier">
): string {
  if (props.battle) {
    const { playerName, enemyName, hpPct, won } = props.battle;
    return won
      ? `${playerName} defeated ${enemyName} in the GundariuM Arena with ${Math.round(hpPct)}% HP left. Bring your Gundar-Frame into the Arena.`
      : `${playerName} fell to ${enemyName} in the GundariuM Arena. Bring your Gundar-Frame into the Arena.`;
  }
  if (props.dossier) {
    const { address, streak, exp } = props.dossier;
    const name = `${address.slice(0, 6)}...${address.slice(-4)}`;
    return [
      `${name} is a GundariuM Frame-Runner with a ${streak}-day streak and ${exp.toLocaleString()} EXP.`,
      `Bring your Gundar-Frame into the Arena at ${SITE_URL}/arena.`,
    ].join("\n");
  }
  if (!props.card) return DEFAULT_TEXT;
  const tokenSuffix = props.card.tokenId !== null ? ` (#${props.card.tokenId.toString()})` : "";
  return `Just forged ${props.card.name}${tokenSuffix} — ${displayRarity(props.card.rarity)} tier — on GundariuM. Mint your own Gundar-Frame at gundarium.xyz/mint`;
}

export function ShareButtons({ card, battle, dossier, promoteMintShare, hideX, compact }: ShareButtonsProps = {}) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);
  const text = buildShareText({ card, battle, dossier });
  const cardUrl = card?.tokenId != null
    ? card.chainId === 84532
      ? `https://sepolia.basescan.org/token/${CONTRACT_ADDRESSES[84532].gunplaCard}?a=${card.tokenId}`
      : `${SITE_URL}/card/${card.tokenId}`
    : SITE_URL;
  const embedUrl = battle
    ? `${SITE_URL}${battle.resultPath}`
    : dossier
      ? `${SITE_URL}/dossier/${dossier.address}`
      : cardUrl;

  const shareOnFacebook = useCallback(() => {
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(embedUrl)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }, [embedUrl]);

  async function shareGeneric() {
    setCopyStatus(null);
    if (navigator.share) {
      try {
        await navigator.share({ title: "GundariuM", text, url: embedUrl });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(`${text}\n${embedUrl}`);
        setCopyStatus("copied");
        return;
      } catch {
        // Some browser and embedded wallet contexts block clipboard access.
      }
    }
    setCopyStatus("manual");
  }

  const padding = compact ? "p-1.5" : "px-3 py-2";
  const gap = compact ? "gap-1" : "gap-1.5";

  return (
    <div className={compact ? "flex items-center gap-1" : "flex flex-wrap items-center justify-center gap-2"}>
      {!hideX && (
        <a
          href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(embedUrl)}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Share on X"
          className={`flex items-center ${gap} rounded-lg border border-[var(--foreground)]/20 bg-[var(--foreground)]/5 ${padding} text-xs font-bold text-[var(--foreground)]/70 transition-all hover:bg-[var(--foreground)]/10 hover:border-[var(--foreground)]/30`}
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
          {!compact && (battle ? "Share on X" : "X")}
        </a>
      )}
      {promoteMintShare && (
        <a
          href={`https://t.me/share/url?url=${encodeURIComponent(embedUrl)}&text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Share on Telegram"
          className={`flex items-center ${gap} rounded-lg border border-sky-500/30 bg-sky-500/10 ${padding} text-xs font-bold text-sky-400 transition-all hover:bg-sky-500/20 hover:border-sky-500/50`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current"><path d="M21.9 4.1 2.7 11.5c-1.3.5-1.3 1.2-.2 1.5l4.9 1.5 1.9 5.7c.2.6.1.8.7.8.5 0 .7-.2.9-.4l2.4-2.4 5 3.7c.9.5 1.6.2 1.8-.9l3.3-15.5c.3-1.4-.5-2-1.5-1.4ZM9.5 14.1l9.6-6.1c.5-.3.9-.1.5.2l-8 7.2-.3 3.3-1.8-4.6Z" /></svg>
          {!compact && "Telegram"}
        </a>
      )}
      <button
        onClick={shareOnFacebook}
        title="Share on Facebook"
        className={`flex items-center ${gap} rounded-lg border border-blue-500/30 bg-blue-500/10 ${padding} text-xs font-bold text-blue-400 transition-all hover:bg-blue-500/20 hover:border-blue-500/50`}
      >
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" /></svg>
        {!compact && "Facebook"}
      </button>
      <div className="relative">
        <button
          type="button"
          onClick={shareGeneric}
          title="Share"
          className={`flex items-center ${gap} rounded-lg border border-[var(--border)] bg-[var(--surface)] ${padding} text-xs font-bold text-[var(--foreground)]/50 transition-all hover:border-[var(--accent)]/30 hover:text-[var(--accent)]`}
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current"><path d="M16 5l-1.42 1.42-1.59-1.59V16h-1.98V4.83L9.42 6.42 8 5l4-4 4 4zm4 5v11c0 1.1-.9 2-2 2H6c-1.11 0-2-.9-2-2V10c0-1.11.89-2 2-2h3v2H6v11h12V10h-3V8h3c1.1 0 2 .89 2 2z" /></svg>
          {!compact && "Share"}
        </button>
        {copyStatus === "copied" && (
          <span
            role="status"
            className="absolute right-0 top-full z-10 mt-1 whitespace-nowrap rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--accent)]"
          >
            Copied to clipboard
          </span>
        )}
        {copyStatus === "manual" && (
          <div className="absolute right-0 top-full z-10 mt-1 w-52 rounded border border-[var(--border)] bg-[var(--surface)] p-2 text-left text-xs text-[var(--foreground)]">
            <label className="block">
              Copy this text to share
              <textarea
                readOnly
                value={`${text}\n${embedUrl}`}
                onFocus={(event) => event.currentTarget.select()}
                className="mt-1 block w-full rounded border border-[var(--border)] bg-[var(--background)] p-1"
                rows={3}
              />
            </label>
            <button type="button" onClick={() => setCopyStatus(null)} className="mt-1 text-[var(--accent)]">
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
