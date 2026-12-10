import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { graphApi } from "./graph";
import { ledgerApi } from "./ledger";
import { integrityApi } from "./integrity";
import { verifyApi } from "./verify";

/** Query keys shared by every page, so one invalidation reaches both visualisations. */
export const qk = {
  graph: ["graph"] as const,
  latestPack: ["ledger", "latest-pack"] as const,
  pack: (s: string) => ["ledger", "pack", s] as const,
  packs: ["ledger", "packs"] as const,
  blocks: ["ledger", "blocks"] as const,
  ledgerStatus: ["ledger", "status"] as const,
  integrity: ["integrity"] as const,
  health: ["health"] as const,
  ops: ["ops"] as const,
  participant: (id: number) => ["participant", id] as const,
};

/** Live pages poll every few seconds, and only while the tab is visible. */
export const LIVE = { refetchInterval: 4000, refetchIntervalInBackground: false } as const;

export const useGraph = () => useQuery({ queryKey: qk.graph, queryFn: graphApi.graph, ...LIVE, refetchInterval: 5000 });
export const useLatestPack = () => useQuery({ queryKey: qk.latestPack, queryFn: ledgerApi.latestPack, ...LIVE });
export const useIntegrity = () => useQuery({ queryKey: qk.integrity, queryFn: () => integrityApi.status(), ...LIVE, refetchInterval: 5000 });
export const useLedgerStatus = (live = true) =>
  useQuery({ queryKey: qk.ledgerStatus, queryFn: ledgerApi.status, ...(live ? LIVE : {}), refetchInterval: live ? 5000 : false });
export const useHealth = () => useQuery({ queryKey: qk.health, queryFn: verifyApi.health, ...LIVE, refetchInterval: 8000, retry: false });

/**
 * After any mutation: refetch everything both live pages draw from, right away,
 * and once more after the background ledger seal has had time to finish.
 */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => {
    const keys = [qk.graph, ["ledger"], qk.integrity, qk.ops, ["participant"]];
    const run = () => keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
    run();
    window.setTimeout(run, 1500);
    window.setTimeout(run, 4000);
  }, [qc]);
}
