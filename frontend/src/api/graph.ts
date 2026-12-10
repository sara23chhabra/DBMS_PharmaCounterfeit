import { get } from "./client";
import type { BatchRow, MaterialLot, NetworkGraph, Paged, PackSummary, ParticipantDetail, ParticipantSummary, ShipmentRow } from "./types";

export const graphApi = {
  graph: () => get<NetworkGraph>("/api/graph"),
  participants: (participant_type?: string) =>
    get<ParticipantSummary[]>("/api/graph/participants", { participant_type }),
  participant: (id: number) => get<ParticipantDetail>(`/api/graph/participants/${id}`),
  materialLots: (params: { supplier_id?: number; manufacturer_id?: number }) => get<Paged<MaterialLot>>("/api/graph/material-lots", params),
  batches: (params: { manufacturer_id?: number; qc_status?: string }) => get<Paged<BatchRow>>("/api/graph/batches", params),
  packSummary: (params: { batch_id?: number; current_owner?: number; status?: string; limit?: number; offset?: number }) =>
    get<PackSummary>("/api/graph/packs/summary", params),
  shipments: (params: { stage?: string; status?: string; participant_id?: number; include_items?: boolean; limit?: number; offset?: number }) =>
    get<Paged<ShipmentRow>>("/api/graph/shipments", params),
};
