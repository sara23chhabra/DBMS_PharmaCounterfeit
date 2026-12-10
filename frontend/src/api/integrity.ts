import { get, post } from "./client";
import type { IntegrityReport, TamperResponse } from "./types";

export const integrityApi = {
  status: (refresh = false) => get<IntegrityReport>("/api/integrity/status", refresh ? { refresh: true } : undefined),
  reconcile: () => post<IntegrityReport>("/api/integrity/reconcile"),
  tamperBlock: (block_index: number) => post<TamperResponse>("/api/integrity/tamper/block", { block_index }),
  tamperMysql: () => post<TamperResponse>("/api/integrity/tamper/mysql"),
  revert: () => post<TamperResponse>("/api/integrity/revert", { target: "all" }),
};
