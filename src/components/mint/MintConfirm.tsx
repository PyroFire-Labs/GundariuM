"use client";

import { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import { useMintStore } from "@/store/useMintStore";
import { useMint } from "@/lib/contracts/hooks/useMint";
import { getMintQuote } from "@/lib/contracts/mintPricing";
import { CardFrame } from "@/components/card/CardFrame";
import { ipfsToHttp } from "@/lib/ipfs";
import { TARGET_CHAIN_ID } from "@/lib/targetChain";

type WhitelistProof = { tier: number; proof: `0x${string}`[] };

export function MintConfirm() {
  const {
    traits,
    grant,
    generatedImageBase64,
    reset,
    generatedImageMimeType,
    imageIpfsHash,
    metadataUri,
    authorization,
    setMetadataUri,
    setImageIpfsHash,
    setError,
    goTo,
    error,
  } = useMintStore();

  const {
    activity,
    allowance,
    pending,
    canRecover,
    canCancel,
    isChecking,
    recheck,
    clearCancelledRequest,
    switchNetwork,
    mintPrice,
    offerActive,
    publicTermsError,
    usdcAddress,
    usdcError,
    approveMint,
    executeMint,
    isAutoVipEligible,
    currentPhase,
    whitelistMintCount,
    whitelistMintCap,
    vipPrice,
    vipPriceError,
    wlPrice,
    wlPriceError,
  } = useMint();

  const account = useAccount();
  const targetChainId = TARGET_CHAIN_ID;
  const wrongChain = account.isConnected && account.chainId !== targetChainId;

  const networkLabel =
    targetChainId === 8453
      ? "Base"
      : targetChainId === 84532
        ? "Base Sepolia"
        : `Chain ${targetChainId}`;
  const proofsFile =
    targetChainId === 8453
      ? "/whitelist-proofs.mainnet.json"
      : "/whitelist-proofs.sepolia.json";

  const [loadedProof, setLoadedProof] = useState<{ address: string; proof: WhitelistProof | null }>();
  const walletAddress = account.address?.toLowerCase();
  useEffect(() => {
    if (!walletAddress) return;
    const controller = new AbortController();
    fetch(proofsFile, { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        const entry = data?.proofs?.[walletAddress];
        const proof = (entry?.tier === 1 || entry?.tier === 2) && Array.isArray(entry.proof) ? entry : null;
        if (!controller.signal.aborted) setLoadedProof({ address: walletAddress, proof });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadedProof({ address: walletAddress, proof: null });
      });
    return () => controller.abort();
  }, [walletAddress, proofsFile]);

  const proofReady = loadedProof?.address === walletAddress && !!walletAddress;
  const proofData = proofReady ? loadedProof?.proof : null;
  const isAtWhitelistCap = whitelistMintCap !== undefined && whitelistMintCap > 0n &&
    whitelistMintCount !== undefined && whitelistMintCount >= whitelistMintCap;
  const eligibleProof = isAtWhitelistCap ? null : proofData;
  const quote = proofReady ? getMintQuote({
    phase: currentPhase,
    publicPrice: mintPrice,
    whitelistTier: eligibleProof?.tier,
    whitelistPrice: eligibleProof?.tier === 1 ? vipPrice : wlPrice,
    autoVipEligible: isAutoVipEligible,
    vipPrice,
    offerActive,
  }) : undefined;
  const pricingError = publicTermsError || usdcError ||
    (quote?.route === "whitelist" && eligibleProof?.tier === 2 && wlPriceError) ||
    ((quote?.route === "autoVip" || (quote?.route === "whitelist" && eligibleProof?.tier === 1)) && vipPriceError);
  const effectivePrice = !wrongChain && !pricingError ? quote?.price : undefined;
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!authorization) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, authorization.deadline * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [authorization]);
  const authorized = !!authorization && !expired && authorization.chainId === targetChainId &&
    authorization.recipient?.toLowerCase() === account.address?.toLowerCase();
  const canApprove = authorized && account.isConnected && !!metadataUri && !!traits &&
    !!usdcAddress && effectivePrice !== undefined;
  const approvalMatches = allowance !== undefined && effectivePrice !== undefined && allowance >= effectivePrice;

  const [attempt, setAttempt] = useState(0);
  const name = traits?.name;
  useEffect(() => {
    const walletAddress = account.address;
    if (metadataUri || !name || !grant || !generatedImageBase64 || !walletAddress) return;
    let cancelled = false;
    // Defer past strict-mode's initial mount/cleanup. A late response from
    // a previous generation must never replace the current card.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/mint-metadata", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grant, name, walletAddress, imageBase64: generatedImageBase64 }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (cancelled || useMintStore.getState().grant !== grant) return;
        setImageIpfsHash(data.imageHash);
        if (!data.authorization) throw new Error("Missing mint authorization.");
        setExpired(false);
        setMetadataUri(data.metadataUri, data.authorization);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "IPFS upload failed");
      }
    }, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [account.address, attempt, metadataUri, name, grant, generatedImageBase64, setImageIpfsHash, setMetadataUri, setError]);

  const handleMint = () => {
    if (!canApprove || !approvalMatches || !metadataUri || !traits || !quote || !authorization ||
        effectivePrice === undefined || (quote.route === "whitelist" && !eligibleProof)) return;
    void executeMint(metadataUri, traits, authorization, quote.route, effectivePrice,
      eligibleProof?.tier, eligibleProof?.proof);
  };

  // Prefer the in-memory base64 (instant), but fall back to the IPFS gateway
  // when state was rehydrated from localStorage after a wallet-induced reload
  // (we don't persist the base64 — see useMintStore for the size rationale).
  const imageUrl = generatedImageBase64
    ? `data:${generatedImageMimeType ?? "image/png"};base64,${generatedImageBase64}`
    : imageIpfsHash
      ? ipfsToHttp(`ipfs://${imageIpfsHash}`)
      : undefined;

  const shownPrice = effectivePrice === undefined ? "—" : `${formatUnits(effectivePrice, 6)} USDC`;
  const canUpload = !!(name && grant && generatedImageBase64);
  const isUploading = !!account.address && !metadataUri && !error && canUpload;
  const canAct = activity === "idle" && !pending;

  return (
    <div className="w-full max-w-lg flex flex-col gap-5 items-center">
      {/* Card preview with frame */}
      {imageUrl && traits && (
        <div className="w-full max-w-xs">
          <CardFrame
            imageUrl={imageUrl}
            traits={traits}
            ownerAddress={account.address}
          />
        </div>
      )}

      {/* Cost breakdown */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-[var(--foreground)]/60">Mint price</span>
          <span className="font-mono">{shownPrice}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--foreground)]/60">Tier</span>
          <span className="font-mono text-[var(--accent)]">{!wrongChain ? quote?.label ?? "—" : "—"}</span>
        </div>
        {proofData && whitelistMintCap !== undefined && whitelistMintCap > 0n && (
          <div className="flex justify-between">
            <span className="text-[var(--foreground)]/60">WL mints</span>
            <span className="font-mono">
              {whitelistMintCount?.toString() ?? "0"} / {whitelistMintCap.toString()}
            </span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-[var(--foreground)]/60">Network</span>
          <span className="font-mono text-[var(--foreground)]/80">
            {networkLabel}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--foreground)]/60">Metadata</span>
          <span className={metadataUri ? "text-green-400" : "text-[var(--foreground)]/40"}>
            {metadataUri ? "IPFS ✓" : "Uploading…"}
          </span>
        </div>
      </div>

      {account.isConnected && !wrongChain && currentPhase === 1 && proofReady && !quote && (
        <p className="text-center text-red-400 font-[family-name:var(--font-orbitron)]">
          This wallet has no whitelist mints available.
        </p>
      )}
      {account.isConnected && !wrongChain && currentPhase === 0 && (
        <p className="text-center text-[var(--foreground)]/60 text-sm">Minting is paused.</p>
      )}
      {!account.isConnected && (
        <p className="text-center text-[var(--foreground)]/60 text-sm">Connect your wallet to mint.</p>
      )}
      {account.isConnected && !wrongChain && pricingError && (
        <p className="text-center text-red-400 text-sm">Couldn&apos;t read the mint price from Base. Please try again.</p>
      )}

      {metadataUri && account.address && !authorized && !pending && (
        <div role="alert" className="text-center text-sm">
          {!authorization || expired ? (
            <p>This mint authorization is missing or expired. <button className="underline" onClick={reset}>Start over</button></p>
          ) : <p>Reconnect the wallet that requested this card.</p>}
        </div>
      )}
      {/* Error */}
      {error && (
        <p className="text-red-400 text-sm text-center px-2">{error}</p>
      )}

      {!metadataUri && !isUploading && (
        <div className="flex justify-center gap-4 text-sm underline">
          {canUpload && (
            <button onClick={() => { setError(null); setAttempt(n => n + 1); }}>Retry upload</button>
          )}
          <button onClick={reset}>Start a new card</button>
        </div>
      )}

      {/* Step 1 — IPFS uploading */}
      {isUploading && (
        <div className="flex items-center justify-center gap-3 py-2">
          <div className="w-5 h-5 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <span className="text-[var(--accent)] text-sm font-[family-name:var(--font-orbitron)]">
            UPLOADING TO IPFS…
          </span>
        </div>
      )}

      {/* Step 2 — Switch network or Approve */}
      {!!metadataUri && account.isConnected && canAct && (
        wrongChain ? (
          <div className="flex flex-col gap-2">
            <button
              onClick={switchNetwork}
              className="w-full py-3 bg-yellow-500 text-black font-bold font-[family-name:var(--font-orbitron)] text-sm rounded-lg hover:brightness-110 transition-all"
            >
              SWITCH TO {networkLabel.toUpperCase()}
            </button>
            <p className="text-xs text-[var(--foreground)]/40 text-center">
              If switching fails, manually select {networkLabel} (chainId {targetChainId}) in your wallet
            </p>
          </div>
        ) : !approvalMatches && (
          <button
            onClick={() => {
              if (canApprove && effectivePrice !== undefined && metadataUri && traits && authorization) {
                void approveMint(effectivePrice, authorization, metadataUri, traits);
              }
            }}
            disabled={!canApprove}
            className="w-full py-3 bg-[var(--accent)] text-black font-bold font-[family-name:var(--font-orbitron)] text-sm rounded-lg hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            1 / 2 — APPROVE USDC
          </button>
        )
      )}

      {activity === "approving" && (
        <div className="flex items-center justify-center gap-3 py-3">
          <div className="w-5 h-5 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <span className="text-[var(--accent)] text-sm font-[family-name:var(--font-orbitron)]">
            APPROVING…
          </span>
        </div>
      )}

      {/* Step 3 — Mint */}
      {canAct && approvalMatches && canApprove && (
        <button
          onClick={handleMint}
          className="w-full py-3 bg-[var(--accent-2)] text-white font-bold font-[family-name:var(--font-orbitron)] text-sm rounded-lg hover:brightness-110 transition-all"
        >
          2 / 2 — MINT CARD
        </button>
      )}

      {activity === "minting" && (
        <div className="flex items-center justify-center gap-3 py-3">
          <div className="w-5 h-5 border-2 border-[var(--accent-2)] border-t-transparent rounded-full animate-spin" />
          <span className="text-[var(--accent-2)] text-sm font-[family-name:var(--font-orbitron)]">
            MINTING…
          </span>
        </div>
      )}

      {activity === "switching" && (
        <p role="status" className="text-sm">Confirm the network switch in your wallet…</p>
      )}

      {pending && activity === "idle" && (
        <div className="flex flex-col items-center gap-2 text-center text-sm">
          <p role="status" className="text-[var(--accent)]">
            {canRecover
              ? `Checking ${networkLabel} for your ${pending.kind === "approval" ? "USDC approval" : "mint"}…`
              : "Reconnect the wallet that started this transaction to check its status."}
          </p>
          {canRecover && (
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" disabled={isChecking} onClick={() => void recheck()}>
                Check status
              </button>
              {canCancel && (
                <button type="button" disabled={isChecking} onClick={() => void clearCancelledRequest()}>
                  I cancelled the request in my wallet
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <button
        disabled={isUploading || !canAct}
        onClick={() => goTo("reveal")}
        className="text-[var(--foreground)]/40 text-sm hover:text-[var(--foreground)]/60 transition-colors"
      >
        ← Back to card
      </button>
    </div>
  );
}
