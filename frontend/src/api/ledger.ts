import { get, post } from "./client";
import type { BlockDetail, BlocksResponse, DeliveriesResponse, LedgerStatusResponse, PackLedger } from "./types";

export const ledgerApi = {
  status: () => get<LedgerStatusResponse>("/api/ledger/status"),
  seal: () => post<unknown>("/api/ledger/seal"),
  latestPack: () => get<PackLedger>("/api/ledger/latest-pack"),
  pack: (serial: string) => get<PackLedger>(`/api/ledger/packs/${encodeURIComponent(serial)}`),
  packs: (params: { include_in_transit?: boolean; search?: string; limit?: number; offset?: number }) =>
    get<DeliveriesResponse>("/api/ledger/packs", params),
  blocks: (params: { page: number; page_size: number; block_type?: string; order?: "asc" | "desc" }) =>
    get<BlocksResponse>("/api/ledger/blocks", params),
  block: (index: number, item_limit = 25, item_offset = 0) => get<BlockDetail>(`/api/ledger/blocks/${index}`, { item_limit, item_offset }),
};
