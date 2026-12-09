# Pydantic response models for Stage 1 supply chain graph and inspection endpoints
from typing import Any
from pydantic import BaseModel


class ParticipantSummary(BaseModel):
    participant_id: int
    name: str
    participant_type: str
    license_no: str | None = None
    license_status: str | None = None
    license_issue_date: str | None = None
    license_valid_till: str | None = None
    city: str | None = None
    state: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    has_workspace: bool
    workspace_role: str | None = None
    login_username: str | None = None


class NodeMetrics(BaseModel):
    material_lots_count: int = 0
    batches_count: int = 0
    packs_in_stock: int = 0
    packs_in_transit: int = 0
    packs_sold: int = 0
    incoming_shipments: int = 0
    outgoing_shipments: int = 0


class GraphNode(BaseModel):
    id: str
    participant_id: int
    label: str
    participant_type: str
    city: str | None = None
    state: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    license_status: str | None = None
    has_workspace: bool
    workspace_role: str | None = None
    login_username: str | None = None
    metrics: NodeMetrics


class EdgeMetrics(BaseModel):
    total_shipments: int = 0
    active_shipments: int = 0
    partial_shipments: int = 0
    total_packs: int = 0
    mismatch_rate: float = 0.0
    open_flags: int = 0
    material_lots_count: int = 0
    total_material_received_kg: float = 0.0
    materials: list[str] = []


class GraphEdge(BaseModel):
    id: str
    link_id: int | None = None
    source: str
    target: str
    from_participant: int
    to_participant: int
    from_name: str
    to_name: str
    stage: str
    metrics: EdgeMetrics


class GraphSummary(BaseModel):
    total_nodes: int
    total_edges: int
    participants_by_type: dict[str, int]
    links_by_stage: dict[str, int]
    workspace_enabled_count: int


class NetworkGraphResponse(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    summary: GraphSummary


class ParticipantDetailResponse(BaseModel):
    participant: ParticipantSummary
    metrics: NodeMetrics
    upstream_links: list[dict[str, Any]]
    downstream_links: list[dict[str, Any]]
    material_lots: list[dict[str, Any]]
    batches: list[dict[str, Any]]
    recent_shipments: list[dict[str, Any]]