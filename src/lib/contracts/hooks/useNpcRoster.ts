"use client";

import { base, baseSepolia } from "wagmi/chains";
import type { Address } from "viem";
import { useCollection } from "./useCollection";

const NPC_ROSTER_ADDRESS = process.env.NEXT_PUBLIC_NPC_ROSTER_ADDRESS as `0x${string}` | undefined;

export function useNpcRoster(publicMode: boolean, publicRosterAddress: Address | null) {
  const address = publicMode ? publicRosterAddress : NPC_ROSTER_ADDRESS ?? null;
  const result = useCollection(address, publicMode ? base.id : baseSepolia.id);
  return {
    ...result,
    isConfigured: !!address,
  };
}
