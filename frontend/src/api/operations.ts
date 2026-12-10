import { get, post } from "./client";
import type {
  ApproveResponse, DistributorReference, IncomingShipment, BatchRow, CreateBatchRequest, CreateBatchResponse, DispatchRequest, DispatchResponse,
  GeneratePacksResponse, ManufacturerReference, MaterialLot, Paged, ReceiveResponse, RecallResponse,
  SellResponse, StockItem,
} from "./types";

export const opsApi = {
  // manufacturer (p_5)
  reference: () => get<ManufacturerReference>("/api/ops/manufacturer/reference"),
  materials: () => get<Paged<MaterialLot>>("/api/ops/manufacturer/materials"),
  myBatches: () => get<Paged<BatchRow>>("/api/ops/manufacturer/batches"),
  createBatch: (b: CreateBatchRequest) => post<CreateBatchResponse>("/api/ops/manufacturer/batches", b),
  manufacturerStock: (params: { batch_id?: number; status?: string; limit?: number }) => get<Paged<StockItem>>("/api/ops/manufacturer/stock", params),
  generatePacks: (batchId: number) => post<GeneratePacksResponse>(`/api/ops/manufacturer/batches/${batchId}/generate-packs`),
  manufacturerDispatch: (b: DispatchRequest) => post<DispatchResponse>("/api/ops/manufacturer/shipments/dispatch", b),
  // distributor (p_11)
  distributorIncoming: () => get<Paged<IncomingShipment>>("/api/ops/distributor/incoming-shipments"),
  distributorShipment: (id: number) => get<IncomingShipment>(`/api/ops/distributor/incoming-shipments/${id}`),
  distributorReceive: (id: number, serials: string[]) => post<ReceiveResponse>(`/api/ops/distributor/shipments/${id}/receive`, { serials }),
  distributorReference: () => get<DistributorReference>("/api/ops/distributor/reference"),
  distributorStock: (limit = 200) => get<Paged<StockItem>>("/api/ops/distributor/stock", { status: "IN_STOCK", limit }),
  distributorDispatch: (b: DispatchRequest) => post<DispatchResponse>("/api/ops/distributor/shipments/dispatch", b),
  // retailer (p_23)
  retailerIncoming: () => get<Paged<IncomingShipment>>("/api/ops/retailer/incoming-shipments"),
  retailerReceive: (id: number, serials: string[]) => post<ReceiveResponse>(`/api/ops/retailer/shipments/${id}/receive`, { serials }),
  retailerStock: (limit = 200) => get<Paged<StockItem>>("/api/ops/retailer/stock", { status: "IN_STOCK", limit }),
  sell: (serial_no: string) => post<SellResponse>("/api/ops/retailer/sell", { serial_no }),
  // operations desk (app) and admin
  pendingBatches: () => get<Paged<BatchRow>>("/api/ops/desk/pending-batches"),
  approve: (batchId: number) => post<ApproveResponse>(`/api/ops/desk/batches/${batchId}/approve`),
  deskDispatch: (b: DispatchRequest) => post<DispatchResponse>("/api/ops/desk/shipments/dispatch", b),
  recall: (batchId: number) => post<RecallResponse>(`/api/ops/desk/batches/${batchId}/recall`),
};
