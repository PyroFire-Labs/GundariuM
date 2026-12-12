"use client";

import Image from "next/image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useCallback, useEffectEvent, useRef, useState, type FormEvent } from "react";
import type { Address } from "viem";
import { useWalletSession } from "@/components/providers/WalletSessionProvider";
import {
  dossierShareUrl, dossierXIntent, dossierXText, isDossierShareCode,
  X_DOSSIER_PUBLISH_TEXT_LIMIT, X_DOSSIER_SHARE_EXP, X_DOSSIER_SHARE_PATH,
} from "@/lib/xDossierShare";

type ShareStatus = {
  enabled: boolean;
  requiresSignIn?: boolean;
  publishEnabled?: boolean;
  username?: string | null;
  earned?: boolean;
};
type ShareAction = "link" | "unlink" | "claim" | "prepare-share" | "publish";
type Draft = { shareCode: string; text: string; useWalletLink: boolean };

const BUTTON = "rounded-lg border border-[var(--accent)]/40 px-3 py-2 text-sm font-bold text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-50";
const SHARE_BUTTON = "inline-flex items-center rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-bold text-black hover:brightness-110 disabled:opacity-50";
// Check only after the player opens a draft. Leave time for them to publish.
const AUTO_CHECK_DELAYS = [15_000, 25_000, 45_000, 65_000];
const CALLBACK_MESSAGES: Record<string, string> = {
  linked: "X account connected.",
  cancelled: "X connection cancelled.",
  used: "That X account or wallet is already connected to a different account.",
  expired: "Your X request or wallet session expired. Try again from Daily Tasks.",
  failed: "Couldn’t connect X. Try again.",
  published: "Published on X. Your Dossier share earned today’s EXP.",
  "publish-cancelled": "Publishing was cancelled.",
  "publish-failed": "Couldn’t publish on X. Try again or open the draft in X.",
  "publish-account": "Use the X account connected to this wallet to publish.",
  "publish-private": "Your X posts must be public to earn Dossier EXP.",
  "publish-limited": "Today’s share was already credited or a publish attempt is pending. Check X for your post.",
  "publish-credits": "Publishing is temporarily unavailable. You can still open the draft in X.",
  "publish-unknown": "X didn’t confirm the result. Check your X profile for the post before trying again.",
  "publish-uncredited": "Published on X. We couldn’t confirm your EXP. Verify with the post link below.",
};

export function XDossierReward({ wallet, exp, onAward }: {
  wallet: Address;
  exp?: number | null;
  onAward: () => Promise<void>;
}) {
  const session = useWalletSession();
  const searchParams = useSearchParams();
  const callbackStatus = searchParams.get("xShare");
  const callbackPost = searchParams.get("xPost");
  const publishedUrl = callbackPost && /^[1-9]\d{0,18}$/.test(callbackPost) &&
    (callbackStatus === "published" || callbackStatus === "publish-uncredited")
    ? "https://x.com/i/web/status/" + callbackPost : null;
  const [postUrl, setPostUrl] = useState(callbackStatus === "publish-uncredited" ? publishedUrl ?? "" : "");
  const [busy, setBusy] = useState<ShareAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const cardImageUrl = draft ? `/api/og/dossier/${draft.shareCode}` : null;
  const preview = useRef<HTMLDialogElement>(null);
  const attachPreview = useCallback((dialog: HTMLDialogElement | null) => {
    preview.current = dialog;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const queryKey = ["x-dossier-share", wallet.toLowerCase(), session.isSignedIn] as const;
  const status = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<ShareStatus> => {
      const response = await fetch(`${X_DOSSIER_SHARE_PATH}?wallet=${wallet}`, { signal });
      if (!response.ok) throw new Error("Couldn’t load X sharing status.");
      return response.json();
    },
    staleTime: 30_000,
    retry: 1,
    refetchInterval: ({ state }) => state.data?.enabled
      ? 86_400_000 - (Date.now() % 86_400_000)
      : false,
  });

  const earned = status.data?.earned;
  const username = status.data?.username;
  const canVerify = !!username && session.isSignedIn && !earned;
  const canPublish = canVerify && !!status.data?.publishEnabled &&
    callbackStatus !== "publish-unknown" && callbackStatus !== "publish-limited";
  const notice = message ?? (callbackStatus ? CALLBACK_MESSAGES[callbackStatus] : null);

  function postAction(action: ShareAction | "claim-recent", body: object = {}, signal?: AbortSignal) {
    return fetch(X_DOSSIER_SHARE_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, wallet, action }),
      signal,
    });
  }

  function showAward(awarded: boolean) {
    queryClient.setQueryData<ShareStatus>(queryKey, (prior) => prior && { ...prior, earned: true });
    setPostUrl("");
    preview.current?.close();
    setStartedAt(null);
    setMessage(awarded ? `+${X_DOSSIER_SHARE_EXP} EXP added.` : "Today’s Dossier share already earned EXP.");
    void onAward();
    void status.refetch();
  }

  const checkRecent = useEffectEvent(async (since: number, signal: AbortSignal) => {
    const response = await postAction("claim-recent", { since }, signal);
    const data = await response.json();
    if (signal.aborted) return true;
    if (response.ok && data.earned) {
      showAward(data.awarded === true);
      return true;
    }
    if (response.status === 422) return false;
    setMessage(data.error ?? "Couldn’t check your X post. You can verify with a post link.");
    return true;
  });

  useEffect(() => {
    if (startedAt === null || !canVerify) return;
    const controller = new AbortController();
    let timeout: number;
    let attempt = 0;
    const schedule = () => {
      timeout = window.setTimeout(async () => {
        try {
          if (await checkRecent(startedAt, controller.signal)) {
            if (!controller.signal.aborted) setStartedAt(null);
            return;
          }
          attempt += 1;
          if (attempt < AUTO_CHECK_DELAYS.length) {
            schedule();
          } else {
            setStartedAt(null);
            setMessage("We couldn’t find an eligible post yet. You can verify with a post link.");
          }
        } catch {
          if (controller.signal.aborted) return;
          setStartedAt(null);
          setMessage("Couldn’t check your X post. You can verify with a post link.");
        }
      }, AUTO_CHECK_DELAYS[attempt]);
    };
    schedule();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [startedAt, canVerify]);

  function openXComposer() {
    preview.current?.close();
    if (!canVerify) return;
    setStartedAt(Date.now());
    setMessage("Looking for your post automatically. Keep this tab open.");
  }

  async function act(action: ShareAction) {
    setBusy(action);
    setMessage("");
    try {
      if ((!session.isSignedIn || status.data?.requiresSignIn) && !(await session.signIn.signIn())) {
        setMessage("Sign in with your connected wallet to continue.");
        return;
      }
      const body = action === "claim" ? { url: postUrl.trim() }
        : action === "publish" ? { text: draft?.text, useWalletLink: draft?.useWalletLink }
          : {};
      const response = await postAction(action, body);
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error ?? "Couldn’t complete X sharing. Try again.");
        return;
      }
      if ((action === "link" || action === "publish") && typeof data.url === "string") {
        window.location.assign(data.url);
      } else if (action === "prepare-share" && typeof data.shareCode === "string" && isDossierShareCode(data.shareCode)) {
        setDraft({ shareCode: data.shareCode, text: dossierXText(exp), useWalletLink: false });
      } else if (data.earned) {
        showAward(data.awarded === true);
      } else if (data.unlinked) {
        setStartedAt(null);
        setDraft(null);
        setMessage("X account disconnected.");
        await status.refetch();
      }
    } catch {
      setMessage("Couldn’t complete X sharing. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && !earned) void act("claim");
  }

  const shareGame = (
    <a className={BUTTON} href={dossierXIntent(null)} target="_blank" rel="noopener noreferrer">
      Share GundariuM on X
    </a>
  );

  if (status.isPending) return <p className="text-sm text-[var(--foreground)]/70">Checking X sharing rewards…</p>;
  if (status.isError) {
    return (
      <div className="flex flex-wrap gap-2">
        {shareGame}
        <button type="button" className={BUTTON} onClick={() => void status.refetch()}>Retry X sharing status</button>
      </div>
    );
  }
  if (!status.data.enabled) {
    return (
      <div className="space-y-2">
        {shareGame}
        <p className="text-sm text-[var(--foreground)]/70">X sharing EXP is currently unavailable.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm text-[var(--foreground)]/80">
      <p>Earn {X_DOSSIER_SHARE_EXP} EXP for one verified X Dossier post per UTC day.</p>
      {username && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Connected as @{username}</span>
          <button type="button" disabled={!!busy} className="text-xs underline disabled:opacity-50" onClick={() => void act("unlink")}>
            Disconnect X
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={SHARE_BUTTON} disabled={!!busy || startedAt !== null}
          onClick={() => void act("prepare-share")}>
          {busy === "prepare-share" ? "Preparing preview…" : "Share on X"}
        </button>
        {!username && (
          <button type="button" disabled={!!busy || session.loading} className={BUTTON} onClick={() => void act("link")}>
            {busy === "link" ? "Connecting…" : "Connect X"}
          </button>
        )}
      </div>
      {draft && cardImageUrl && (
        <dialog
          ref={attachPreview}
          aria-labelledby="x-dossier-preview-title"
          onClose={() => setDraft(null)}
          onCancel={(event) => { if (busy) event.preventDefault(); }}
          className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--foreground)] shadow-2xl backdrop:bg-black/70"
        >
          <div className="mb-4 flex items-center justify-between gap-4">
            <h3 id="x-dossier-preview-title" className="font-[family-name:var(--font-orbitron)] font-bold">Share your Dossier</h3>
            <button type="button" autoFocus className={BUTTON} disabled={!!busy} onClick={() => preview.current?.close()}>Close</button>
          </div>
          <Image unoptimized src={cardImageUrl}
            alt="Your Frame-Runner Dossier card" width={1200} height={800}
            className="mb-4 h-auto w-full rounded-lg border border-[var(--border)]" />
          <label htmlFor="x-dossier-draft" className="mb-1 block text-sm font-semibold">Post text</label>
          <textarea id="x-dossier-draft" rows={3} maxLength={X_DOSSIER_PUBLISH_TEXT_LIMIT}
            value={draft.text} disabled={!!busy}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm" />
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={draft.useWalletLink} disabled={!!busy}
              onChange={(event) => setDraft({ ...draft, useWalletLink: event.target.checked })}
              className="mt-1 accent-[var(--accent)]" aria-describedby="x-dossier-link-help" />
            Use the original Dossier link
          </label>
          <p id="x-dossier-link-help" className="mt-1 text-xs text-[var(--foreground)]/70">
            The original link shows your Dossier card on X and includes your full wallet address.
          </p>
          <p className="mt-1 wrap-anywhere text-xs text-[var(--foreground)]/70">
            {dossierShareUrl(draft.useWalletLink ? wallet : draft.shareCode)}
          </p>
          {canVerify && <p className="mt-3 text-xs">We’ll look for your post from @{username} automatically while this tab is open.</p>}
          {canPublish && <p className="mt-2 text-xs">Publish with disclosure lets GundariuM post as @{username} with Paid Partnership on after you authorize it on X.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {busy !== "publish" && (
              <a className={SHARE_BUTTON} href={dossierXIntent(draft.shareCode, exp, {
                text: draft.text, publicWallet: draft.useWalletLink ? wallet : undefined,
              })}
                onClick={openXComposer} target="_blank" rel="noopener noreferrer">
                Continue to X
              </a>
            )}
            <a className={BUTTON} href={cardImageUrl} download="GundariuM-Dossier.png">
              Download card image
            </a>
            {canPublish && (
              <button type="button" className={BUTTON} disabled={!!busy || !draft.text.trim()}
                onClick={() => void act("publish")}>
                {busy === "publish" ? "Opening X…" : "Publish with disclosure"}
              </button>
            )}
          </div>
          {message && <p className="mt-3 text-xs" role="status">{message}</p>}
        </dialog>
      )}
      {earned && <p className="font-semibold text-[var(--accent)]">Today’s Dossier share EXP earned.</p>}
      {username && !earned && (
        <>
          <details open={callbackStatus === "publish-uncredited" ? true : undefined}>
            <summary className="cursor-pointer text-xs underline">Help verifying your post</summary>
            <form onSubmit={submit} className="mt-2 space-y-2">
              <label htmlFor="x-dossier-post" className="block">Public X post link</label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="x-dossier-post"
                  type="url"
                  required
                  maxLength={2048}
                  value={postUrl}
                  onChange={(event) => setPostUrl(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                />
                <button type="submit" className={BUTTON} disabled={!!busy || !postUrl.trim()}>
                  {busy === "claim" ? "Verifying…" : "Verify post"}
                </button>
              </div>
            </form>
          </details>
        </>
      )}
      {notice && !draft && (
        <p role="status" className="wrap-anywhere text-xs">
          {notice} {publishedUrl && <a href={publishedUrl} target="_blank" rel="noopener noreferrer" className="underline">View post on X</a>}
        </p>
      )}
    </div>
  );
}
