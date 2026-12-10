// Types for the FastAPI backend. Request bodies follow /openapi.json; response
// bodies follow the live responses of the same endpoints (the schema leaves
// most of them untyped). Field names are the backend's, unchanged.

export type ParticipantType = "SUPPLIER" | "MANUFACTURER" | "DISTRIBUTOR" | "RETAILER" | "CONSUMER";
export type LinkStage = "S_M" | "M_D" | "D_R" | "R_E";
export type LedgerStatus = "MYSQL_ONLY" | "PENDING_SYNC" | "SEALED" | "INTEGRITY_FAILED";
export type BlockType = "LOT_RECEIPT" | "PRODUCTION" | "DISPATCH" | "RECEIPT" | "SALE" | "RECALL";
export type Verdict = "GENUINE" | "SUSPICIOUS" | "FAKE";
export type FindingCategory = "CHAIN_BROKEN" | "HASH_MISMATCH" | "LEDGER_MISSING";
export type QcStatus = "PENDING" | "APPROVED" | "REJECTED" | "RECALLED";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> | null };
}

// ---------- auth ----------
export interface LoginRequest {
  username: string;
  password: string;
  expected_role?: string | null;
  expected_participant_id?: number | null;
}
export interface SessionUser {
  username: string;
  role: string; // role_manufacturer, role_app, role_admin ...
  workspace_type: "manufacturer" | "distributor" | "retailer" | "app" | "admin" | string;
  participant_id: number | null;
  participant_name: string | null;
  participant_type: ParticipantType | null;
  capabilities: string[];
  expires_at: string;
}
export interface LoginResponse { token: string; token_type: string; user: SessionUser }
export interface MeResponse { user: SessionUser }
export interface SystemRoleTarget {
  login_username: string;
  expected_role: string;
  workspace_type: string;
  label: string;
  capabilities: string[];
}
export interface ParticipantWorkspaceTarget {
  participant_id: number;
  name: string;
  participant_type: ParticipantType;
  city: string | null;
  state: string | null;
  license_status: string | null;
  login_username: string;
  expected_role: string;
  workspace_type: string;
  capabilities: string[];
}
export interface LoginTargets {
  system_roles: SystemRoleTarget[];
  participant_workspaces: ParticipantWorkspaceTarget[];
}

// ---------- graph ----------
export interface NodeMetrics {
  material_lots_count: number;
  batches_count: number;
  packs_in_stock: number;
  packs_in_transit: number;
  packs_sold: number;
  incoming_shipments: number;
  outgoing_shipments: number;
}
export interface GraphNode {
  id: string;
  participant_id: number;
  label: string;
  participant_type: ParticipantType;
  city: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  license_status: string | null;
  has_workspace: boolean;
  workspace_role: string | null;
  login_username: string | null;
  metrics: NodeMetrics;
}
export interface EdgeMetrics {
  total_shipments: number;
  active_shipments: number;
  partial_shipments: number;
  total_packs: number;
  mismatch_rate: number; // already a percentage
  open_flags: number;
  material_lots_count: number;
  total_material_received_kg: number;
  materials: string[];
}
export interface GraphEdge {
  id: string;
  link_id: number | null;
  source: string;
  target: string;
  from_participant: number;
  to_participant: number;
  from_name: string;
  to_name: string;
  stage: LinkStage;
  metrics: EdgeMetrics;
}
export interface GraphSummary {
  total_nodes: number;
  total_edges: number;
  participants_by_type: Partial<Record<ParticipantType, number>>;
  links_by_stage: Partial<Record<LinkStage, number>>;
  workspace_enabled_count: number;
}
export interface NetworkGraph { nodes: GraphNode[]; edges: GraphEdge[]; summary: GraphSummary }

export interface ParticipantSummary {
  participant_id: number;
  name: string;
  participant_type: ParticipantType;
  license_no: string | null;
  license_status: string | null;
  license_issue_date: string | null;
  license_valid_till: string | null;
  city: string | null;
  state: string | null;
  has_workspace: boolean;
  workspace_role: string | null;
  login_username: string | null;
}
export interface LinkRow {
  link_id: number;
  link_type: LinkStage;
  from_participant?: number;
  from_name?: string;
  from_city?: string;
  to_participant?: number;
  to_name?: string;
  to_city?: string;
  total_shipments: number;
  total_packs: number;
  open_flags: number;
}
export interface MaterialLot {
  lot_id: number;
  lot_no: string;
  material_name: string;
  quantity_sent_kg: number;
  quantity_received_kg: number;
  supplier_id: number;
  supplier_name: string;
  supplier_city?: string;
  manufacturer_id: number;
  manufacturer_name?: string;
  received_date: string;
  coa_verified: number;
  ledger_synced: number;
  used_in_batches?: number;
}
export interface BatchRow {
  batch_id: number;
  batch_no: string;
  drug_id: number;
  brand_name: string;
  generic_name: string;
  strength: string;
  dosage_form?: string;
  gtin?: string;
  manufacturer_id?: number;
  manufacturer_name?: string;
  mfg_date: string;
  expiry_date: string;
  quantity: number;
  qc_status: QcStatus;
  ledger_synced: number;
  generated_packs?: number;
  packs_in_stock?: number;
  packs_in_transit?: number;
  packs_sold?: number;
  source_lots?: { batch_id: number; lot_id: number; lot_no: string; material_name: string; supplier_id: number; supplier_name: string }[];
}
export interface ShipmentRow {
  shipment_id: number;
  link_id: number;
  link_type?: LinkStage;
  stage?: LinkStage;
  from_participant: number;
  from_name: string;
  from_city?: string;
  to_participant: number;
  to_name: string;
  to_city?: string;
  ship_time: string;
  receive_time: string | null;
  status: "DISPATCHED" | "RECEIVED" | "PARTIAL" | string;
  pack_count: number;
  received_count?: number;
  items?: ShipmentItem[];
}
export interface ShipmentItem {
  shipment_id?: number;
  serial_no: string;
  received: number | null;
  current_pack_status?: string;
  batch_id: number;
  batch_no: string;
  brand_name: string;
  generic_name?: string;
}
export interface ParticipantDetail {
  participant: ParticipantSummary;
  metrics: NodeMetrics;
  upstream_links: LinkRow[];
  downstream_links: LinkRow[];
  material_lots: MaterialLot[];
  batches: BatchRow[];
  recent_shipments: ShipmentRow[];
}
export interface Paged<T> { count?: number; total?: number; limit?: number; offset?: number; items: T[] }
export interface PackSummaryItem {
  serial_no: string;
  batch_id: number;
  batch_no: string;
  brand_name: string;
  generic_name: string;
  current_owner: number;
  owner_name: string;
  owner_type: ParticipantType;
  status: "IN_STOCK" | "IN_TRANSIT" | "SOLD";
}
export interface PackSummary {
  total_packs: number;
  by_status: Record<string, number>;
  filtered_total: number;
  items: PackSummaryItem[];
}

// ---------- operations ----------
export interface DrugRef {
  drug_id: number;
  generic_name: string;
  brand_name: string;
  strength: string;
  dosage_form: string;
  units_per_pack: number;
  gtin: string;
  pack_price: number;
}
export interface LinkedParticipant {
  link_id: number;
  participant_id: number;
  name: string;
  city: string | null;
  state: string | null;
  license_status: string | null;
}
export interface DistributorReference { distributor_id: number; linked_retailers: LinkedParticipant[] }
export interface ManufacturerReference { manufacturer_id: number; drugs: DrugRef[]; linked_distributors: LinkedParticipant[] }
export interface StockItem {
  serial_no: string;
  batch_id: number;
  current_owner: number;
  status: string;
  batch_no?: string;
  mfg_date?: string;
  expiry_date?: string;
  brand_name?: string;
  generic_name?: string;
  strength?: string;
  pack_price?: number;
}
export interface CreateBatchRequest {
  drug_id: number;
  batch_no: string;
  mfg_date: string;
  expiry_date: string;
  quantity: number;
  lot_ids: number[];
  manufacturer_id?: number | null;
}
export interface CreateBatchResponse { batch_id: number; batch: BatchRow; next_step: string }
export interface GeneratePacksResponse { batch_id: number; generated_count: number; serials: string[]; ledger_seal_scheduled: boolean }
export interface DispatchRequest { to_participant_id: number; serials: string[]; from_participant_id?: number | null }
export interface DispatchResponse {
  shipment_id: number;
  from_participant: number | null;
  to_participant: number;
  dispatched_count: number;
  serials: string[];
  status: string;
}
export interface ReceiptSummary {
  shipment_id: number;
  status: "RECEIVED" | "PARTIAL" | string;
  received: number;
  missing: number;
  unknown_serials: number;
  extra_serials: number;
  [k: string]: unknown;
}
export interface ReceiveResponse { receipt: ReceiptSummary; ledger_seal_scheduled: boolean }
export interface SellResponse {
  serial_no: string;
  retailer_id: number;
  result: "SOLD" | "REFUSED_ALREADY_SOLD" | string;
  sold: boolean;
  anomaly_flagged: boolean;
}
export interface ApproveResponse { batch_id: number; qc_status: "APPROVED"; approved_by: string }
export interface RecallResponse {
  batch_id: number;
  qc_status: "RECALLED";
  recalled_by: string;
  affected_participants: Record<string, unknown>[];
}

// ---------- ledger ----------
export interface RelevantItem { kind: string; id: number; hash: string; serial_no?: string; event_type?: string }
export interface LedgerBlock {
  block_index: number;
  ref_key: string;
  block_type: BlockType;
  timestamp: string;
  block_hash: string;
  prev_block_hash: string;
  prev_block_context?: { prev_block_index: number | null; expected_prev_hash: string | null; prev_link_valid: boolean };
  block_hash_valid: boolean;
  recomputed_block_hash?: string;
  integrity_status?: "VALID" | "INTEGRITY_FAILED" | string;
  total_items_count?: number;
  relevant_items_count?: number;
  relevant_items?: RelevantItem[];
  context?: { entity_type: string; data: Record<string, unknown> };
}
export interface PackStage {
  stage_code: string;
  label: string;
  event_id: number;
  event_type: string;
  event_time: string;
  shipment_id: number | null;
  from_participant: number | null;
  from_name: string | null;
  to_participant: number | null;
  to_name: string | null;
  ledger_synced: boolean;
  block_index: number | null;
  status: LedgerStatus;
}
export interface PackLedger {
  serial_no: string;
  ledger_note: string;
  pack: { serial_no: string; status: string; current_owner: number; owner_name: string; owner_type: ParticipantType; delivered_to_consumer: boolean };
  medicine: { drug_id: number; brand_name: string; generic_name: string; strength: string; dosage_form: string; gtin: string };
  batch: { batch_id: number; batch_no: string; mfg_date: string; expiry_date: string; qc_status: QcStatus; ledger_synced: boolean };
  manufacturer: { participant_id: number; name: string; city: string; state: string };
  current_stage: string;
  current_stage_label: string;
  ledger_status: LedgerStatus;
  sync_summary: { total_events: number; sealed_events: number; pending_events: number; is_fully_synced: boolean };
  stages: PackStage[];
  blocks: LedgerBlock[];
  unsealed_events: PackStage[];
  selection_rule?: string;
}
export interface LedgerStatusResponse {
  ledger_note: string;
  is_synced: boolean;
  unsynced: { lots: number; batches: number; events: number; total: number };
  mongo_ledger: { total_blocks: number; latest_block_index: number; latest_block_hash: string; latest_block_type: BlockType; latest_timestamp: string };
  background_seal: { in_progress: boolean; last_run_at: string | null; last_error: string | null };
}
export interface DeliveryRow {
  serial_no: string;
  medicine: { brand_name: string; generic_name: string; strength: string };
  batch_id: number;
  batch_no: string;
  manufacturer_id: number;
  manufacturer_name: string;
  final_recorded_stage: string;
  final_recorded_stage_label: string;
  delivered_to_consumer: boolean;
  pack_status: string;
  last_event_time: string;
  ledger_sync_status: LedgerStatus;
  ledger_integrity_status: string;
}
export interface DeliveriesResponse { total: number; limit: number; offset: number; include_in_transit: boolean; items: DeliveryRow[] }
export interface BlockListItem {
  block_index: number;
  ref_key: string;
  block_type: BlockType;
  timestamp: string;
  prev_block_hash: string;
  block_hash: string;
  items_count: number;
  items_preview: RelevantItem[];
  block_hash_valid: boolean;
}
export interface BlocksResponse { ledger_note: string; total_blocks: number; page: number; page_size: number; total_pages: number; items: BlockListItem[] }
export interface BlockDetail extends LedgerBlock {
  items_count: number;
  item_limit: number;
  item_offset: number;
  items: RelevantItem[];
}

// ---------- integrity ----------
export interface Finding {
  category: FindingCategory;
  kind: string;
  record_id: number | null;
  affected_block_index: number | null;
  expected_hash: string | null;
  actual_hash: string | null;
  message: string;
}
export interface IntegrityReport {
  passed: boolean;
  status: "PASSED" | "FAILED";
  checked_at: string;
  counts: Record<FindingCategory | "total", number>;
  affected_block_indices: number[];
  findings: Finding[];
  tamper_state?: {
    any_tampered: boolean;
    mysql_tampered: boolean;
    mysql_targets: unknown;
    mongo_block_tampered: boolean;
    tampered_block_index: number | null;
  };
}
export interface TamperResponse { action: string; integrity: IntegrityReport; tampered_block_index?: number; tampered_records?: Record<string, number>; reverted_mysql?: boolean; reverted_block_index?: number | null }

// ---------- verify ----------
export interface RouteStep {
  event_id: number;
  event_type: string;
  event_time: string;
  shipment_id: number | null;
  sender_name: string | null;
  sender_city: string | null;
  receiver_name: string | null;
  receiver_city: string | null;
  ledger_synced?: boolean;
  block_index?: number | null;
}
export interface VerifyResponse {
  serial_no: string;
  verification: { serial_no: string; verdict: Verdict; reasons: string[]; route: RouteStep[] };
  pack: { serial_no: string; exists: boolean; status: string; current_owner: number; owner_name: string; owner_type: string } | null;
  medicine: { drug_id: number; brand_name: string; generic_name: string; strength: string; dosage_form: string; units_per_pack: number; gtin: string; pack_price: number } | null;
  batch: { batch_id: number; batch_no: string; mfg_date: string; expiry_date: string; is_expired: boolean; qc_status: string; ledger_synced: boolean } | null;
  manufacturer: { participant_id: number; name: string; city: string; state: string; license_status: string } | null;
  timeline: RouteStep[];
  ledger_verification: {
    ledger_note: string;
    chain_and_hashes_valid: boolean;
    total_pack_blocks: number;
    block_indices: number[];
    sealed_events: number;
    unsealed_events: number;
    warnings: string[];
  };
  scan_info: { total_scans_recorded: number; checked_from_city?: string };
  /** Where and when the pack was sold, so the buyer can recognise their own purchase. */
  sale: { seller_id: number | null; seller_name: string | null; seller_city: string | null; sold_at: string } | null;
}
export interface Health { status: string; database: string; mysql: boolean; mongodb: boolean }

/** Rows from the distributor and retailer incoming-shipment views. */
export interface IncomingShipment {
  shipment_id: number;
  link_id: number;
  stage: LinkStage;
  from_participant: number;
  sender_name: string;
  sender_type: ParticipantType;
  sender_city: string | null;
  to_participant: number;
  receiver_name: string;
  receiver_type: ParticipantType;
  ship_time: string;
  receive_time: string | null;
  status: string;
  pack_count: number;
  received_count: number;
  items: { serial_no: string; received: boolean; batch_id: number; batch_no: string; drug_id: number; brand_name: string; generic_name: string; strength: string; expiry_date: string }[];
}
