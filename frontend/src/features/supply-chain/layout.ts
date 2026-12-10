import dagre from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { BatchRow, GraphEdge, GraphNode, IntegrityReport, NetworkGraph, PackLedger, PackStage } from "@/api/types";

// Turns /api/graph into React Flow nodes and edges. Nothing about the topology
// is hardcoded: clusters come from participant_type and state, the route from
// /api/ledger/latest-pack, and tamper marks from /api/integrity/status.

export const NODE_W = 128;
export const NODE_H = 104;
const CLUSTER_W = 196;
const CLUSTER_H = 92;
const PAD = 16;
const HEADER = 40;

export type ClusterId = string; // "R:<state>" or "D:all"

export function clusterOf(n: GraphNode): ClusterId | null {
  if (n.participant_type === "RETAILER") return `R:${n.state ?? "Other"}`;
  if (n.participant_type === "DISTRIBUTOR") return "D:all";
  return null;
}
export function clusterLabel(id: ClusterId) {
  return id === "D:all" ? "Distributors" : id.slice(2);
}

export interface Route {
  nodes: Set<string>;
  done: Set<string>; // edge keys "p_a>p_b" that the pack has completed
  moving: Set<string>; // dispatched, not yet received
  current: string | null; // node id where the pack is now
  order: string[];
  stageEdge: Map<number, string>; // event_id -> edge key (or node id for MANUFACTURED)
}

const key = (a: string, b: string) => `${a}>${b}`;

export function routeOf(pack: PackLedger | undefined, batch: BatchRow | undefined, graph: NetworkGraph | undefined): Route {
  const r: Route = { nodes: new Set(), done: new Set(), moving: new Set(), current: null, order: [], stageEdge: new Map() };
  if (!pack || !graph) return r;
  const consumer = graph.nodes.find((n) => n.participant_type === "CONSUMER")?.id ?? null;
  const m = `p_${pack.manufacturer.participant_id}`;
  const suppliers = [...new Set((batch?.source_lots ?? []).map((l) => `p_${l.supplier_id}`))];
  suppliers.forEach((s) => { r.nodes.add(s); r.done.add(key(s, m)); });
  r.nodes.add(m);
  r.order.push(...suppliers, m);
  let here = m;
  for (const s of pack.stages) {
    if (s.event_type === "MANUFACTURED") { r.stageEdge.set(s.event_id, m); continue; }
    if (s.event_type === "DISPATCHED" && s.from_participant && s.to_participant) {
      const k = key(`p_${s.from_participant}`, `p_${s.to_participant}`);
      r.moving.add(k);
      r.nodes.add(`p_${s.to_participant}`);
      r.stageEdge.set(s.event_id, k);
      continue;
    }
    if ((s.event_type === "RECEIVED") && s.to_participant) {
      const from = s.from_participant ? `p_${s.from_participant}` : here;
      const k = key(from, `p_${s.to_participant}`);
      r.moving.delete(k);
      r.done.add(k);
      here = `p_${s.to_participant}`;
      r.order.push(here);
      r.stageEdge.set(s.event_id, k);
      continue;
    }
    if (s.event_type === "SOLD" && consumer) {
      const k = key(here, consumer);
      r.done.add(k);
      r.nodes.add(consumer);
      here = consumer;
      r.order.push(consumer);
      r.stageEdge.set(s.event_id, k);
    }
  }
  r.nodes.add(here);
  r.current = here;
  return r;
}

/** Edge keys and node ids touched by a tampered block on the route. */
export function tamperMarks(pack: PackLedger | undefined, route: Route, integrity: IntegrityReport | undefined) {
  const marks = new Set<string>();
  const stages: PackStage[] = [];
  if (!pack || !integrity || integrity.passed) return { marks, stages };
  const bad = new Set(integrity.affected_block_indices);
  for (const s of pack.stages) {
    if ((s.block_index !== null && bad.has(s.block_index)) || s.status === "INTEGRITY_FAILED") {
      stages.push(s);
      const k = route.stageEdge.get(s.event_id);
      if (k) marks.add(k);
    }
  }
  return { marks, stages };
}

export interface NodeData extends Record<string, unknown> {
  kind: "participant";
  node: GraphNode;
  onRoute: boolean;
  current: boolean;
  dim: boolean;
  selected: boolean;
  tampered: boolean;
  floatDelay: number;
  spawn?: { x: number; y: number };
  collapsing?: boolean;
}
export interface ClusterData extends Record<string, unknown> {
  kind: "cluster";
  cluster: ClusterId;
  label: string;
  role: "RETAILER" | "DISTRIBUTOR";
  count: number;
  hidden: number; // members shown outside (workspace / route) are not counted
  expanded: boolean;
  dim: boolean;
  onRoute: boolean;
  width: number;
  height: number;
}
export interface FlowEdgeData extends Record<string, unknown> {
  edges: GraphEdge[];
  stage: string;
  totalPacks: number;
  openFlags: number;
  weight: number;
  route: "done" | "moving" | null;
  dim: boolean;
  tampered: boolean;
  advanceAt?: number;
}

export function buildGraph(
  graph: NetworkGraph,
  opts: { expanded: Set<ClusterId>; collapsing: Set<ClusterId>; route: Route; selectedId: string | null; tampered: Set<string>; advance?: { key: string; at: number } | null },
): { nodes: Node[]; edges: Edge[] } {
  const { expanded, route, selectedId, tampered } = opts;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));

  // Nodes that always stay outside clusters
  const pinned = (n: GraphNode) => n.has_workspace || n.participant_type === "CONSUMER" || route.nodes.has(n.id);

  const members = new Map<ClusterId, GraphNode[]>();
  const placeOf = new Map<string, string>(); // participant id -> visible id (itself or its collapsed cluster)
  for (const n of graph.nodes) {
    const c = pinned(n) ? null : clusterOf(n);
    if (!c) { placeOf.set(n.id, n.id); continue; }
    if (!members.has(c)) members.set(c, []);
    members.get(c)!.push(n);
    placeOf.set(n.id, expanded.has(c) ? n.id : c);
  }

  // Neighbourhood of the selection, for dimming
  const near = new Set<string>();
  if (selectedId) {
    near.add(selectedId);
    for (const e of graph.edges) {
      const a = placeOf.get(e.source)!;
      const b = placeOf.get(e.target)!;
      if (a === selectedId || e.source === selectedId) near.add(b);
      if (b === selectedId || e.target === selectedId) near.add(a);
    }
  }

  // ---- dagre layout on the top-level items ----
  const g = new dagre.graphlib.Graph({ multigraph: false });
  g.setGraph({ rankdir: "LR", nodesep: 22, ranksep: 130, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  const groupSize = new Map<ClusterId, { w: number; h: number; cols: number }>();
  const topOf = (id: string) => {
    const n = byId.get(id);
    if (!n) return id;
    const c = clusterOf(n);
    return c && !pinned(n) ? c : id;
  };
  for (const n of graph.nodes) {
    if (placeOf.get(n.id) === n.id && !(clusterOf(n) && !pinned(n))) g.setNode(n.id, { width: NODE_W, height: NODE_H });
  }
  for (const [c, list] of members) {
    if (expanded.has(c)) {
      const cols = list.length > 6 ? 2 : 1;
      const rows = Math.ceil(list.length / cols);
      const w = cols * NODE_W + (cols - 1) * 10 + PAD * 2;
      const h = HEADER + rows * NODE_H + (rows - 1) * 6 + PAD;
      groupSize.set(c, { w, h, cols });
      g.setNode(c, { width: w, height: h });
    } else {
      g.setNode(c, { width: CLUSTER_W, height: CLUSTER_H });
    }
  }
  for (const e of graph.edges) {
    const a = topOf(e.source);
    const b = topOf(e.target);
    if (a !== b) g.setEdge(a, b);
  }
  dagre.layout(g);

  // Pack the pharmacy rank into a few columns, so the map is wide rather than tall.
  // Pharmacies shown on their own (workspace or route) sit in a top row, level
  // with the consumer, so the route's last edge does not cross the clusters.
  const isRetailItem = (id: string) => id.startsWith("R:") || byId.get(id)?.participant_type === "RETAILER";
  const retail = g.nodes().filter(isRetailItem).map((id) => ({ id, n: g.node(id) })).sort((a, b) => a.n.y - b.n.y);
  if (retail.length > 5) {
    const cols = retail.length > 10 ? 3 : 2;
    const colW = Math.max(...retail.map((r) => r.n.width)) + 18;
    const left = Math.min(...retail.map((r) => r.n.x - r.n.width / 2));
    const allTop = Math.min(...g.nodes().map((id) => g.node(id).y - g.node(id).height / 2));
    const singles = retail.filter((r) => !r.id.startsWith("R:"));
    const grouped = retail.filter((r) => r.id.startsWith("R:"));
    let rowH = 0;
    singles.forEach((r, k) => {
      r.n.x = left + (k % cols) * colW + colW / 2 - 9;
      r.n.y = allTop + Math.floor(k / cols) * (NODE_H + 10) + r.n.height / 2;
      rowH = Math.max(rowH, (Math.floor(k / cols) + 1) * (NODE_H + 10));
    });
    const heights = new Array(cols).fill(allTop + rowH + (singles.length ? 14 : 0));
    for (const r of grouped) {
      const c = heights.indexOf(Math.min(...heights));
      r.n.x = left + c * colW + r.n.width / 2;
      r.n.y = heights[c] + r.n.height / 2;
      heights[c] += r.n.height + 16;
    }
    const right = left + cols * colW;
    for (const id of g.nodes()) {
      if (byId.get(id)?.participant_type === "CONSUMER") {
        const n = g.node(id);
        n.x = right + 120 + n.width / 2;
        n.y = singles.length ? allTop + NODE_H / 2 : (allTop + Math.max(...heights)) / 2;
      }
    }
  }

  const nodes: Node[] = [];
  let i = 0;
  const pnode = (n: GraphNode, position: { x: number; y: number }, parentId?: string, spawn?: { x: number; y: number }, collapsing?: boolean): Node<NodeData> => ({
    id: n.id,
    type: "participant",
    position,
    parentId,
    extent: parentId ? "parent" : undefined,
    draggable: false,
    width: NODE_W,
    height: NODE_H,
    data: {
      kind: "participant",
      node: n,
      onRoute: route.nodes.has(n.id),
      current: route.current === n.id,
      dim: !!selectedId && !near.has(n.id),
      selected: selectedId === n.id,
      tampered: tampered.has(n.id),
      floatDelay: (i++ % 7) * 0.37,
      spawn,
      collapsing,
    },
  });

  for (const n of graph.nodes) {
    if (clusterOf(n) && !pinned(n)) continue;
    const p = g.node(n.id);
    nodes.push(pnode(n, { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 }));
  }
  for (const [c, list] of members) {
    const p = g.node(c);
    const role = c.startsWith("D:") ? "DISTRIBUTOR" : "RETAILER";
    const hidden = graph.nodes.filter((n) => clusterOf(n) === c && pinned(n)).length;
    const onRoute = false;
    if (expanded.has(c)) {
      const { w, h, cols } = groupSize.get(c)!;
      nodes.push({
        id: c, type: "group", position: { x: p.x - w / 2, y: p.y - h / 2 }, draggable: false, selectable: false,
        width: w, height: h, style: { width: w, height: h },
        data: { kind: "cluster", cluster: c, label: clusterLabel(c), role, count: list.length, hidden, expanded: true,
          dim: !!selectedId && !list.some((m) => near.has(m.id)), onRoute, width: w, height: h } satisfies ClusterData,
      });
      const centre = { x: w / 2 - NODE_W / 2, y: h / 2 - NODE_H / 2 };
      list.forEach((m, j) => {
        const pos = { x: PAD + (j % cols) * (NODE_W + 10), y: HEADER + Math.floor(j / cols) * (NODE_H + 6) };
        nodes.push(pnode(m, pos, c, { x: centre.x - pos.x, y: centre.y - pos.y }, opts.collapsing.has(c)));
      });
    } else {
      nodes.push({
        id: c, type: "cluster", position: { x: p.x - CLUSTER_W / 2, y: p.y - CLUSTER_H / 2 }, draggable: false,
        width: CLUSTER_W, height: CLUSTER_H,
        data: { kind: "cluster", cluster: c, label: clusterLabel(c), role, count: list.length, hidden, expanded: false,
          dim: !!selectedId && !near.has(c), onRoute, width: CLUSTER_W, height: CLUSTER_H } satisfies ClusterData,
      });
    }
  }

  // ---- edges, merged where one end is a collapsed cluster ----
  const merged = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    const a = placeOf.get(e.source)!;
    const b = placeOf.get(e.target)!;
    const k = key(a, b);
    if (!merged.has(k)) merged.set(k, []);
    merged.get(k)!.push(e);
  }
  const edges: Edge<FlowEdgeData>[] = [];
  for (const [k, list] of merged) {
    const [a, b] = k.split(">");
    const totalPacks = list.reduce((s, e) => s + (e.metrics.total_packs || 0), 0);
    const lots = list.reduce((s, e) => s + (e.metrics.material_lots_count || 0), 0);
    const openFlags = list.reduce((s, e) => s + (e.metrics.open_flags || 0), 0);
    const volume = list[0].stage === "S_M" ? lots * 40 : totalPacks;
    const weight = Math.min(5, 1 + Math.log10(1 + volume) * 0.9);
    const routeState = route.done.has(k) ? "done" : route.moving.has(k) ? "moving" : null;
    edges.push({
      id: `e:${k}`,
      source: a,
      target: b,
      type: "flow",
      zIndex: routeState ? 5 : 0,
      data: {
        edges: list, stage: list[0].stage, totalPacks, openFlags, weight,
        route: routeState,
        dim: !!selectedId && !(near.has(a) && near.has(b) && (a === selectedId || b === selectedId)),
        tampered: tampered.has(k),
        advanceAt: opts.advance && opts.advance.key === k ? opts.advance.at : undefined,
      },
    });
  }
  return { nodes, edges };
}
