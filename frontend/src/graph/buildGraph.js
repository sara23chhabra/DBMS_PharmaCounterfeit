/*
  Turns GET /api/graph into React Flow nodes and edges.

  Layout: one column per stage, left to right (supplier, manufacturer,
  distributor, retailer, consumer). Nothing is hard-coded: every node and edge
  comes from the API.

  The 80 retailers are grouped into one cluster per state, so the map stays
  readable. A retailer is drawn on its own when its cluster is expanded, when
  it has a login (workspace), or when the demonstrated pack passes through it.
  Edges into a collapsed cluster are merged into one edge with a count.
*/

const COL_X = { SUPPLIER: 0, MANUFACTURER: 330, DISTRIBUTOR: 660, RETAILER: 1010, CONSUMER: 1370 };
const ROW = { SUPPLIER: 92, MANUFACTURER: 110, DISTRIBUTOR: 66, RETAILER: 66 };
export const NODE_W = 210;

const byStateThenName = (a, b) =>
  (a.state || "").localeCompare(b.state || "") || a.label.localeCompare(b.label);

export function buildGraph(graph, { expanded, route, selectedId }) {
  const nodes = graph.nodes;
  const edges = graph.edges;
  const routeNodes = route ? route.nodes : new Set();
  const routeEdges = route ? route.edges : new Set();

  // neighbours of the selected node, for highlighting
  const near = new Set();
  if (selectedId) {
    near.add(selectedId);
    edges.forEach((e) => {
      if (e.source === selectedId) near.add(e.target);
      if (e.target === selectedId) near.add(e.source);
    });
  }

  const visibleRetailer = (n) => n.has_workspace || routeNodes.has(n.id) || expanded.has(clusterId(n));

  const out = [];
  const place = (list, type, makeNode) => {
    const gap = ROW[type] || 70;
    const top = -((list.length - 1) * gap) / 2;
    list.forEach((item, i) => out.push(makeNode(item, COL_X[type], top + i * gap)));
  };

  const pick = (t) => nodes.filter((n) => n.participant_type === t).sort(byStateThenName);

  ["SUPPLIER", "MANUFACTURER", "DISTRIBUTOR"].forEach((t) =>
    place(pick(t), t, (n, x, y) => participantNode(n, x, y, { routeNodes, near, selectedId })),
  );

  // retailers: clusters per state, plus retailers shown on their own
  const retailers = pick("RETAILER");
  const clusters = new Map();
  retailers.forEach((r) => {
    const cid = clusterId(r);
    if (!clusters.has(cid)) clusters.set(cid, { id: cid, state: r.state || "Unknown", members: [] });
    clusters.get(cid).members.push(r);
  });
  const column = [];
  [...clusters.values()].sort((a, b) => a.state.localeCompare(b.state)).forEach((c) => {
    const open = expanded.has(c.id);
    const shown = c.members.filter(visibleRetailer);
    const hidden = c.members.length - shown.length;
    column.push({ kind: "cluster", c, open, hidden });
    shown.forEach((r) => column.push({ kind: "retailer", r }));
  });
  const rTop = -((column.length - 1) * ROW.RETAILER) / 2;
  column.forEach((item, i) => {
    const y = rTop + i * ROW.RETAILER;
    if (item.kind === "cluster") {
      out.push({
        id: item.c.id, type: "cluster", position: { x: COL_X.RETAILER, y },
        data: { state: item.c.state, total: item.c.members.length, hidden: item.hidden, open: item.open,
          onRoute: item.c.members.some((m) => routeNodes.has(m.id)) },
      });
    } else {
      out.push(participantNode(item.r, COL_X.RETAILER + 26, y, { routeNodes, near, selectedId }));
    }
  });

  pick("CONSUMER").forEach((n) => out.push(participantNode(n, COL_X.CONSUMER, -30, { routeNodes, near, selectedId })));

  // edges
  const shownIds = new Set(out.map((n) => n.id));
  const retailerCluster = new Map(retailers.map((r) => [r.id, clusterId(r)]));
  const merged = new Map();
  const outEdges = [];
  edges.forEach((e) => {
    let source = e.source;
    let target = e.target;
    if (!shownIds.has(source) && retailerCluster.has(source)) source = retailerCluster.get(source);
    if (!shownIds.has(target) && retailerCluster.has(target)) target = retailerCluster.get(target);
    const isRoute = routeEdges.has(`${e.source}>${e.target}`);
    if (source === e.source && target === e.target) {
      outEdges.push(flowEdge(e.id, source, target, e.stage, { route: isRoute, raw: e, near, selectedId }));
      return;
    }
    const key = `${source}>${target}`;
    if (!merged.has(key)) merged.set(key, { id: `m_${key}`, source, target, stage: e.stage, list: [] });
    merged.get(key).list.push(e);
  });
  merged.forEach((m) => outEdges.push(flowEdge(m.id, m.source, m.target, m.stage, { merged: m.list, near, selectedId })));

  return { nodes: out, edges: outEdges };
}

export const clusterId = (r) => `c_${(r.state || "unknown").replace(/\W+/g, "_")}`;

function participantNode(n, x, y, { routeNodes, near, selectedId }) {
  return {
    id: n.id,
    type: "participant",
    position: { x, y },
    data: {
      p: n,
      onRoute: routeNodes.has(n.id),
      selected: selectedId === n.id,
      dimmed: !!selectedId && !near.has(n.id),
    },
  };
}

const STAGE_COLOR = { S_M: "var(--c-supplier)", M_D: "var(--c-manufacturer)", D_R: "var(--c-distributor)", R_E: "var(--c-retailer)" };

function flowEdge(id, source, target, stage, { route, raw, merged, near, selectedId }) {
  const touchesSelected = selectedId && (source === selectedId || target === selectedId);
  const dim = selectedId && !touchesSelected;
  return {
    id,
    source,
    target,
    animated: !!route,
    data: { stage, raw, merged, route: !!route },
    style: {
      stroke: route ? "var(--teal)" : touchesSelected ? "var(--ink)" : STAGE_COLOR[stage] || "var(--rule)",
      strokeWidth: route ? 3.5 : touchesSelected ? 2 : 1.2,
      opacity: dim ? 0.12 : route ? 1 : 0.45,
    },
    labelStyle: { fontSize: 11, fill: "var(--ink-2)" },
    labelBgStyle: { fill: "var(--paper)" },
    zIndex: route ? 10 : 0,
  };
}

/* Route of the demonstrated pack, from GET /api/ledger/latest-pack plus the
   batch's raw-material suppliers. Only stages that really happened count. */
export function routeOf(pack, supplierIds) {
  if (!pack) return null;
  const nodesSet = new Set();
  const edgesSet = new Set();
  const m = pack.manufacturer ? `p_${pack.manufacturer.participant_id}` : null;
  if (m) nodesSet.add(m);
  (supplierIds || []).forEach((s) => { nodesSet.add(`p_${s}`); if (m) edgesSet.add(`p_${s}>${m}`); });
  (pack.stages || []).forEach((s) => {
    if (s.from_participant && s.to_participant) {
      nodesSet.add(`p_${s.from_participant}`);
      nodesSet.add(`p_${s.to_participant}`);
      edgesSet.add(`p_${s.from_participant}>p_${s.to_participant}`);
    }
  });
  return { nodes: nodesSet, edges: edgesSet };
}
