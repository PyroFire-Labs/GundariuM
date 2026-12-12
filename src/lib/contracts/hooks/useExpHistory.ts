"use client";

import { useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Address } from "viem";
import type { WalletExpSnapshot } from "@/lib/contracts/expSnapshot";

export function useExpHistory(address: Address, network: number) {
  const wallet = address.toLowerCase();
  const queryClient = useQueryClient();
  const preferCached = useRef(false);
  const query = useQuery({
    queryKey: ["wallet-exp", wallet, network],
    queryFn: async ({ signal, queryKey }): Promise<WalletExpSnapshot> => {
      const cached = preferCached.current || queryClient.getQueryData(queryKey) === undefined;
      preferCached.current = false;
      const response = await fetch(`/api/exp-history?address=${wallet}&network=${network}${cached ? "&cached=1" : ""}`, { signal });
      if (!response.ok) throw new Error("EXP snapshot unavailable");
      return response.json();
    },
    retry: 2,
    staleTime: 15_000,
    refetchInterval: ({ state }) => {
      if (state.status === "error") return 30_000;
      return state.data?.syncing ? 5_000 : false;
    },
  });

  const refresh = useCallback(async () => {
    const filter = { queryKey: ["wallet-exp", wallet, network], exact: true };
    // A request started before a confirmed action may have read the older block.
    await queryClient.cancelQueries(filter);
    preferCached.current = true;
    await queryClient.invalidateQueries(filter);
  }, [queryClient, wallet, network]);

  return { snapshot: query.data, failed: query.isError, refreshing: query.isFetching, refresh };
}
