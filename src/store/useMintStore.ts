import type { MintAuthorization } from "@/lib/contracts/mintAuthorization";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { isHash, type Address, type Hash, type Hex } from "viem";
import type { TraitSet, KitbashTraits, TraitRarity } from "@/types/nft";

export type MintStep =
  | "idle"
  | "generating"
  | "reveal"
  | "confirming"
  | "success";

/**
 * A confirmed reroll() burn awaiting a successful generation.
 *
 * The wallet and chain are stored alongside the hash because the burn is only
 * redeemable by the wallet that paid it, on the chain it was paid on — the
 * backend matches the `Rerolled` event's `user` against the caller and looks
 * the tx up on one configured chain. Without them, connecting a second wallet
 * in the same browser made that wallet resume (and re-resume, forever) a burn
 * it can never redeem.
 */
export interface PendingReroll {
  hash: `0x${string}`;
  walletAddress: string;
  chainId: number;
}

export type PendingMintTransaction = {
  id: string;
  wallet: Address;
  chainId: number;
  authorizationId: Hex;
  uri: string;
  hash?: Hash;
} & (
  | { kind: "approval"; amount: string }
  | { kind: "mint"; fromBlock: string }
);

interface MintReceipt {
  hash: Hash;
  chainId: number;
}

interface MintState {
  step: MintStep;
  faction: string | null;
  kitbashTraits: KitbashTraits | null;
  traitRarities: Record<string, TraitRarity> | null;
  traits: TraitSet | null;
  fallbackName: string | null;
  customName: string;
  grant: string | null;
  generatedImageBase64: string | null;
  generatedImageMimeType: string | null;
  imageIpfsHash: string | null;
  metadataUri: string | null;
  authorization: MintAuthorization | null;
  mintedTokenId: bigint | null;
  mintReceipt: MintReceipt | null;
  pendingMintTransaction: PendingMintTransaction | null;
  error: string | null;
  // A reroll() burn that is confirmed on-chain but whose generation hasn't
  // succeeded yet. Lives here rather than in useReroll's local state because
  // this store is persisted: a rate-limit rejection (or any other post-burn
  // failure) followed by a reload would otherwise strand a real 60,000 GNRM
  // burn with no way to redeem it.
  pendingReroll: PendingReroll | null;
  paidPreview: PendingReroll | null;

  // Actions
  setFaction: (faction: string | null) => void;
  setGenerationResult: (result: {
    traits: TraitSet;
    kitbashTraits: KitbashTraits;
    traitRarities: Record<string, TraitRarity>;
    grant: string;
    imageBase64: string;
    imageMimeType: string;
    paidPreview?: PendingReroll;
  }) => void;
  setTraits: (traits: TraitSet) => void;
  setCustomName: (name: string) => void;
  setImageIpfsHash: (hash: string) => void;
  setMetadataUri: (uri: string, authorization: MintAuthorization) => void;
  completeMint: (mint: MintReceipt & { tokenId: bigint }) => void;
  setError: (error: string | null) => void;
  setPendingReroll: (pending: PendingReroll | null) => void;
  goTo: (step: MintStep) => void;
  reset: () => void;
}

const initialState = {
  step: "idle" as MintStep,
  faction: null,
  kitbashTraits: null,
  traitRarities: null,
  traits: null,
  fallbackName: null,
  customName: "",
  grant: null,
  generatedImageBase64: null,
  generatedImageMimeType: null,
  imageIpfsHash: null,
  metadataUri: null,
  authorization: null,
  mintedTokenId: null,
  mintReceipt: null,
  pendingMintTransaction: null as PendingMintTransaction | null,
  error: null,
  pendingReroll: null as PendingReroll | null,
  paidPreview: null as PendingReroll | null,
};

// Some mobile wallets
// reload the parent page when the wallet UI dismisses after a transaction
// approval. Without persistence the in-memory Zustand store reset to
// `initialState` after the reload, dropping the user back onto the faction
// picker mid-transaction. Persisting to localStorage lets the mint flow
// resume on reload. Heavy fields (`generatedImageBase64`,
// `generatedImageMimeType`) are deliberately *not* persisted — a single
// 1–2 MB base64 PNG would chew through localStorage's ~5 MB origin cap.
// Components that need to display the image after rehydration fall back
// to the IPFS gateway via `imageIpfsHash`.
export const useMintStore = create<MintState>()(
  persist(
    (set) => ({
      ...initialState,
      setFaction: (faction) => set({ faction }),
      setGenerationResult: (result) =>
        set((state) => ({
          paidPreview: result.paidPreview ?? null,
          pendingReroll: result.paidPreview?.hash === state.pendingReroll?.hash ? null : state.pendingReroll,
          traits: result.traits,
          fallbackName: result.traits.name,
          customName: "",
          kitbashTraits: result.kitbashTraits,
          traitRarities: result.traitRarities,
          grant: result.grant,
          imageIpfsHash: null,
          metadataUri: null,
          authorization: null,
          generatedImageBase64: result.imageBase64,
          generatedImageMimeType: result.imageMimeType,
          step: "reveal",
          error: null,
        })),
      setTraits: (traits) => set({ traits }),
      setCustomName: (name) =>
        set((state) => {
          if (!state.traits || !state.fallbackName) return { customName: name };
          const effective = name.trim() || state.fallbackName;
          return {
            customName: name,
            traits: { ...state.traits, name: effective },
          };
        }),
      setImageIpfsHash: (hash) => set({ imageIpfsHash: hash }),
      setMetadataUri: (uri, authorization) => set({ metadataUri: uri, authorization }),
      completeMint: ({ tokenId, hash, chainId }) => set({
        mintedTokenId: tokenId,
        mintReceipt: { hash, chainId },
        pendingMintTransaction: null,
        step: "success",
        error: null,
      }),
      setError: (error) => set({ error }),
      setPendingReroll: (pending) => set({ pendingReroll: pending }),
      goTo: (step) => set({ step, error: null }),
      // An outstanding burn must survive a fresh start.
      reset: () =>
        set((state) => ({
          ...initialState,
          pendingReroll: state.pendingReroll,
        })),
    }),
    {
      name: "gundarium-mint-state",
      version: 2,
      storage: createJSONStorage(() => {
        if (typeof window === "undefined") {
          // SSR fallback — no-op storage that always returns null.
          return {
            getItem: () => null,
            setItem: () => {},
            removeItem: () => {},
          };
        }
        return localStorage;
      }),
      // Cast through `unknown` because we serialize `mintedTokenId` (bigint)
      // as a string for JSON-safety; `merge` below converts it back.
      partialize: (state) =>
        ({
          // The grant and image stay in memory. After a reload, an unpinned
          // paid preview can be retrieved with another signature on the same hash.
          step: state.step === "generating" ? "idle"
            : state.step === "confirming" && !state.metadataUri && state.paidPreview ? "reveal" : state.step,
          faction: state.faction,
          kitbashTraits: state.kitbashTraits,
          traitRarities: state.traitRarities,
          traits: state.traits,
          fallbackName: state.fallbackName,
          customName: state.customName,
          imageIpfsHash: state.imageIpfsHash,
          metadataUri: state.metadataUri,
          authorization: state.authorization,
          pendingReroll: state.pendingReroll ?? (state.metadataUri ? null : state.paidPreview),
          mintReceipt: state.mintReceipt,
          pendingMintTransaction: state.pendingMintTransaction,
          mintedTokenId:
            state.mintedTokenId !== null
              ? state.mintedTokenId.toString()
              : null,
        }) as unknown as MintState,
      // v1 persisted a bare `pendingRerollTxHash` string with no wallet or
      // chain attached — precisely the ambiguity v2 exists to remove, since
      // there is no way to tell whose burn it was. Drop the key instead of
      // resurrecting it as an entry that could never be matched. Safe to
      // discard: RerollBurner is still a placeholder address on both chains,
      // so no v1 state can contain a real burn. Everything else is carried
      // through untouched — bumping the version without a migrate would make
      // zustand throw away a live mint flow mid-transaction.
      migrate: (persistedState, version) => {
        const state = (persistedState ?? {}) as Record<string, unknown>;
        if (version < 2) {
          delete state.pendingRerollTxHash;
        }
        return state;
      },
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Omit<Partial<MintState>, "mintedTokenId"> & {
          mintedTokenId?: string | null;
        };
        return {
          ...currentState,
          ...persisted,
          mintReceipt: persisted.mintReceipt &&
            isHash(persisted.mintReceipt.hash) &&
            Number.isSafeInteger(persisted.mintReceipt.chainId)
            ? persisted.mintReceipt : null,
          mintedTokenId:
            persisted.mintedTokenId != null && persisted.mintedTokenId !== ""
              ? BigInt(persisted.mintedTokenId)
              : null,
        };
      },
    }
  )
);
