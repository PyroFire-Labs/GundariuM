"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { emptyRunnerProfile, type RunnerLineup, type RunnerProfile } from "@/types/runner";

export function useRunnerProfile(address: string | null | undefined) {
  const normalized = address?.toLowerCase();
  const queryKey = ["runner-profile", normalized] as const;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<RunnerProfile> => {
      const response = await fetch("/api/runner-profile/" + normalized, { signal });
      if (!response.ok) throw new Error("Couldn’t load the runner profile.");
      return response.json();
    },
    enabled: !!normalized,
    staleTime: 60_000,
  });

  function updateLineup(lineup: RunnerLineup) {
    if (!normalized) return;
    queryClient.setQueryData<RunnerProfile>(queryKey, (prior) => ({
      ...prior ?? emptyRunnerProfile(normalized),
      lineup,
    }));
  }

  return {
    profile: query.data ?? null,
    loading: query.isLoading,
    updateLineup,
  };
}

/**
 * Convenience helper for the card-display use case. Returns the best
 * available display name in priority order:
 *   1. Profile name
 *   2. The card's pilotName (the on-chain trait value)
 *   3. A truncated address (e.g. "0xa1b2…ef34")
 */
export function resolveRunnerDisplayName(
  profile: RunnerProfile | null,
  fallbackPilotName: string,
  address: string | null | undefined
): string {
  if (profile?.runnerName) return profile.runnerName;
  if (fallbackPilotName && fallbackPilotName !== "Autonomous AI") {
    return fallbackPilotName;
  }
  if (address) {
    return `${address.slice(0, 6)}…${address.slice(-4)}`;
  }
  return fallbackPilotName || "Unbound";
}
