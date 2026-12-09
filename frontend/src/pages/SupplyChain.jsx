import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Background, Controls, MiniMap, ReactFlow, useEdgesState, useNodesState } from "@xyflow/react";
import { get, post } from "../api";
import { usePoll } from "../hooks";
import { useIntegrity, useSession, useToast } from "../context";
import { buildGraph, routeOf } from "../graph/buildGraph";
import { nodeTypes } from "../graph/nodes";
import { Button, Drawer, ErrorBox, Loading, RoleTag, ROLE, fmtDate, fmtTime, num } from "../components/ui";
import IntegrityBanner from "../components/Integrity";
import { labelFor } from "../components/TopBar";
import Manufacturer from "../workspaces/Manufacturer";
import { Desk, Distributor, Retailer } from "../workspaces/Others";
import "./supplychain.css";

const WORKSPACE_OF_ROLE = { role_manufacturer: "manufacturer", role_distributor: "distributor", role_retailer: "retailer", role_app: "app", role_admin: "admin" };

export default function SupplyChain() {
  const { user } = useSession();
  const integrity = useIntegrity();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();

  const graph = usePoll(() => get("/api/graph"), [], 5000);
  const latest = usePoll(
    () => get("/api/ledger/latest-pack").catch((e) => (e.code === "NO_PACKS_AVAILABLE" ? null : Promise.reject(e))),
    [], 4000,
  );
  const pack = latest.data;
  const batchId = pack && pack.batch ? pack.batch.batch_id : null;
  const manId = pack && pack.manufacturer ? pack.manufacturer.participant_id : null;
  const sources = usePoll(
    () => (batchId
      ? get(`/api/graph/batches?manufacturer_id=${manId}`).then((r) => ((r.items.find((b) => b.batch_id === batchId) || {}).source_lots || []))
      : Promise.resolve([])),
    [batchId, manId],
  );
  const supplierIds = useMemo(() => [...new Set((sources.data || []).map((l) => l.supplier_id))], [sources.data]);
  const route = useMemo(() => routeOf(pack, supplierIds), [pack, supplierIds]);

  const [expanded, setExpanded] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const [edgeSel, setEdgeSel] = useState(null);

  const built = useMemo(
    () => (graph.data ? buildGraph(graph.data, { expanded, route, selectedId: selected }) : { nodes: [], edges: [] }),
    [graph.data, expanded, route, selected],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  useEffect(() => { setNodes(built.nodes); setEdges(built.edges); }, [built, setNodes, setEdges]);

  const workspaceOpen = params.get("workspace") === "open" && !!user && !!WORKSPACE_OF_ROLE[user.role];
  const setWorkspace = (open) => { const p = new URLSearchParams(params); if (open) p.set("workspace", "open"); else p.delete("workspace"); setParams(p); };

  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // after an operation: refresh now, then again once the background seal has run
  const onChanged = useCallback(() => {
    graph.reload(); latest.reload();
    timers.current.push(setTimeout(() => { latest.reload(); graph.reload(); }, 1500));
    timers.current.push(setTimeout(() => { latest.reload(); integrity.refresh(); }, 4000));
  }, [graph, latest, integrity]);

  const onNodeClick = (_, n) => {
    if (n.type === "cluster") {
      setExpanded((s) => { const x = new Set(s); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x; });
      return;
    }
    setEdgeSel(null);
    setSelected(n.id === selected ? null : n.id);
  };

  const selNode = graph.data && selected ? graph.data.nodes.find((n) => n.id === selected) : null;

  return (
    <div className="sc">
      <div className="sc-top">
        <div className="sc-title">
          <h1>Supply chain</h1>
          <p className="muted small">
            {graph.data
              ? `${graph.data.summary.total_nodes} participants and ${graph.data.summary.total_edges} trading links, live from MySQL. Click a participant to inspect it, or a state to unfold its pharmacies.`
              : "Loading the network from MySQL."}
          </p>
        </div>
        <div className="sc-actions">
          {user && WORKSPACE_OF_ROLE[user.role] && (
            <button className="btn primary" onClick={() => setWorkspace(true)}>Open my workspace</button>
          )}
          <TamperControls pack={pack} onDone={() => { latest.reload(); }} />
        </div>
      </div>
      <JourneyStrip pack={pack} sources={sources.data} loading={latest.loading} />
      <div className="sc-banner"><IntegrityBanner compact /></div>
      <Legend />
      <div className="sc-canvas">
        {graph.error && !graph.data && <div style={{ padding: 24 }}><ErrorBox error={graph.error} /></div>}
        {!graph.data && graph.loading && <div style={{ padding: 24 }}><Loading lines={6} /></div>}
        {graph.data && (
          <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} edgesFocusable elementsSelectable
            onNodeClick={onNodeClick} onEdgeClick={(_, e) => { setSelected(null); setEdgeSel(e); }}
            onPaneClick={() => { setSelected(null); }}
            fitView fitViewOptions={{ padding: 0.04 }} minZoom={0.2} maxZoom={1.8}>
            <Background gap={22} size={1} color="#c9d6d0" />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap pannable zoomable position="bottom-right" nodeColor={(n) => (n.type === "cluster" ? "#8b3a8f" : (ROLE[n.data.p.participant_type] || {}).color || "#999")} maskColor="rgba(238,243,240,0.7)" />
          </ReactFlow>
        )}
      </div>

      <NodeInspector node={selNode} user={user} onClose={() => setSelected(null)}
        onOpenWorkspace={() => { setSelected(null); setWorkspace(true); }}
        onLogin={(n) => nav(`/login?role=${WORKSPACE_OF_ROLE[n.workspace_role]}&pid=${n.participant_id}&next=/supply-chain`)} />
      <EdgeInspector edge={edgeSel} onClose={() => setEdgeSel(null)} />
      <Drawer open={workspaceOpen} onClose={() => setWorkspace(false)} wide
        title={user ? `${labelFor(WORKSPACE_OF_ROLE[user.role])} workspace` : "Workspace"}
        subtitle={user ? `${user.participant_name || "System account"} (${user.username})` : null}>
        {user && <Workspace user={user} graph={graph.data} latestPack={pack} onChanged={onChanged} />}
      </Drawer>
    </div>
  );
}

function Workspace({ user, graph, latestPack, onChanged }) {
  switch (user.role) {
    case "role_manufacturer": return <Manufacturer user={user} onChanged={onChanged} />;
    case "role_distributor": return <Distributor user={user} onChanged={onChanged} />;
    case "role_retailer": return <Retailer user={user} onChanged={onChanged} />;
    case "role_app":
    case "role_admin": return <Desk graph={graph} latestPack={latestPack} onChanged={onChanged} />;
    default: return <div className="empty">This login has no workspace.</div>;
  }
}

/* ---------------- journey of the demonstrated pack ---------------- */
function JourneyStrip({ pack, sources, loading }) {
  if (!pack) {
    return <div className="journey-strip empty-strip">{loading ? "Loading the demonstrated pack." : "No pack has been made yet. Log in as the manufacturer to register a batch."}</div>;
  }
  const st = (code) => (pack.stages || []).find((s) => s.stage_code === code);
  const toD = st("STAGE_2_DISPATCHED_TO_DISTRIBUTOR");
  const atD = st("STAGE_3_DISTRIBUTOR_RECEIVED");
  const toR = st("STAGE_4_DISPATCHED_TO_RETAILER");
  const atR = st("STAGE_4_RETAILER_RECEIVED");
  const sold = st("STAGE_5_SOLD");
  const suppliers = [...new Set((sources || []).map((l) => l.supplier_name))];
  const cells = [
    { role: "SUPPLIER", title: "Raw materials", done: suppliers.length > 0,
      text: suppliers.length ? suppliers.join(", ") : "No lots recorded", sub: `${(sources || []).length} lot${(sources || []).length === 1 ? "" : "s"}` },
    { role: "MANUFACTURER", title: "Made", done: true, text: pack.manufacturer.name, sub: `Batch ${pack.batch.batch_no}` },
    { role: "DISTRIBUTOR", title: "Distributor", done: !!atD, now: !!toD && !atD,
      text: toD ? toD.to_name : "Not dispatched yet", sub: atD ? `Received ${fmtTime(atD.event_time)}` : toD ? "On its way" : "" },
    { role: "RETAILER", title: "Pharmacy", done: !!atR, now: !!toR && !atR,
      text: toR ? toR.to_name : "Not yet", sub: atR ? `Received ${fmtTime(atR.event_time)}` : toR ? "On its way" : "" },
    { role: "CONSUMER", title: "Customer", done: !!sold, text: sold ? "Sold" : "Not sold yet", sub: sold ? fmtTime(sold.event_time) : "" },
  ];
  return (
    <div className="journey-strip" aria-label="Journey of the demonstrated pack">
      <div className="js-pack">
        <span className="muted small">Demonstrated pack</span>
        <span className="mono js-serial">{pack.serial_no}</span>
        <span className="small">{pack.medicine.brand_name} ({pack.medicine.generic_name})</span>
      </div>
      <ol className="js-steps">
        {cells.map((c) => (
          <li key={c.role} className={c.done ? "done" : c.now ? "now" : "todo"} style={{ "--role": ROLE[c.role].color }}>
            <span className="js-step-title">{c.title}</span>
            <span className="js-step-text">{c.text}</span>
            {c.sub && <span className="js-step-sub">{c.sub}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------------- tamper / revert (admin only) ---------------- */
function TamperControls({ pack, onDone }) {
  const { user } = useSession();
  const integrity = useIntegrity();
  const toast = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const report = integrity.report;
  const tampered = report && report.tamper_state && report.tamper_state.any_tampered;
  const lastBlock = pack && pack.blocks && pack.blocks.length ? Math.max(...pack.blocks.map((b) => b.block_index)) : 0;

  // each tamper / revert returns the backend's fresh integrity check, shown at once
  const run = async (path, body, okText) => {
    setBusy(true);
    try {
      const r = await post(path, body);
      integrity.accept(r.integrity);
      onDone();
      toast(okText(r), r.integrity && r.integrity.passed ? "ok" : "bad");
    } catch (e) {
      toast(`${e.code}: ${e.message}`, "bad");
    } finally {
      setBusy(false);
    }
  };

  const isAdmin = user && user.role === "role_admin";
  return (
    <div className="tamper" aria-label="Tamper demo">
      <span className={`badge ${report ? (report.passed ? "ok" : "bad pulse") : ""}`}>
        {report ? (report.passed ? "Ledger verified" : "Integrity failed") : "Checking ledger"}
      </span>
      {isAdmin ? (
        <>
          <Button className="small danger" busy={busy} disabled={tampered}
            onClick={() => run("/api/integrity/tamper/block", { block_index: lastBlock },
              (r) => `Block #${r.tampered_block_index} edited in MongoDB. ${r.integrity.passed ? "No problem was detected." : `${r.integrity.counts.total} problem(s) detected.`}`)}>
            Tamper a ledger block
          </Button>
          <Button className="small danger" busy={busy} disabled={tampered}
            onClick={() => run("/api/integrity/tamper/mysql", undefined,
              (r) => `Changed event ${r.tampered_records.event_id}, lot ${r.tampered_records.lot_id} and batch ${r.tampered_records.batch_id} in MySQL.`)}>
            Tamper a database record
          </Button>
          <Button className="small" busy={busy} disabled={!tampered}
            onClick={() => run("/api/integrity/revert", { target: "all" },
              (r) => (r.integrity.passed ? "Original values restored. The ledger checks out again." : "Restored, but the check still fails."))}>
            Revert tampering
          </Button>
        </>
      ) : (
        <button className="btn small" onClick={() => nav("/login?role=admin&next=/supply-chain")}>Log in as admin to tamper</button>
      )}
    </div>
  );
}

/* ---------------- inspectors ---------------- */
function NodeInspector({ node, user, onClose, onOpenWorkspace, onLogin }) {
  const pid = node ? node.participant_id : null;
  const q = usePoll(() => (pid ? get(`/api/graph/participants/${pid}`) : Promise.resolve(null)), [pid], pid ? 8000 : 0);
  const [tab, setTab] = useState("links");
  useEffect(() => { setTab("links"); }, [pid]);
  const d = q.data;
  const p = d && d.participant;
  const mine = user && p && user.participant_id === p.participant_id;

  return (
    <Drawer open={!!node} onClose={onClose} title={node ? node.label : ""}
      subtitle={node ? <><RoleTag type={node.participant_type} /> {node.city ? `in ${node.city}, ${node.state}` : ""}</> : null}>
      {q.loading && !d && <Loading lines={6} />}
      <ErrorBox error={q.error} />
      {p && (
        <>
          {p.has_workspace ? (
            mine
              ? <button className="btn primary" onClick={onOpenWorkspace}>Open my workspace</button>
              : <button className="btn primary" onClick={() => onLogin(p)}>Log in to its workspace</button>
          ) : (
            <p className="small muted">
              {p.participant_type === "SUPPLIER"
                ? "Suppliers have no login, so this view is read only."
                : p.participant_type === "CONSUMER"
                  ? "All customers are one participant here. Customers check packs on the Verify page."
                  : "This participant has no login of its own, so it has no workspace."}
            </p>
          )}
          <dl className="kv" style={{ marginTop: 16 }}>
            {p.license_no && <><dt>Licence</dt><dd><span className="mono">{p.license_no}</span>, {String(p.license_status).toLowerCase()}, valid till {fmtDate(p.license_valid_till)}</dd></>}
            <dt>Material lots</dt><dd>{num(d.metrics.material_lots_count)}</dd>
            <dt>Batches</dt><dd>{num(d.metrics.batches_count)}</dd>
            <dt>Packs in stock</dt><dd>{num(d.metrics.packs_in_stock)}</dd>
            <dt>Packs in transit</dt><dd>{num(d.metrics.packs_in_transit)}</dd>
            <dt>Shipments in, out</dt><dd>{num(d.metrics.incoming_shipments)}, {num(d.metrics.outgoing_shipments)}</dd>
          </dl>
          <div className="tabs" role="tablist" style={{ marginTop: 18 }}>
            {[["links", "Connections"], ["lots", "Material lots"], ["batches", "Batches"], ["ship", "Shipments"]].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          {tab === "links" && (
            <>
              <Rows title="Receives from" rows={d.upstream_links} empty="Nobody sends to this participant."
                render={(l) => <><b>{l.from_name}</b> <span className="muted">{l.from_city}</span><div className="small muted">{l.total_shipments} shipments, {num(l.total_packs)} packs{l.open_flags ? `, ${l.open_flags} open flags` : ""}</div></>} />
              <Rows title="Sends to" rows={d.downstream_links} empty="This participant sends to nobody."
                render={(l) => <><b>{l.to_name}</b> <span className="muted">{l.to_city}</span><div className="small muted">{l.total_shipments} shipments, {num(l.total_packs)} packs{l.open_flags ? `, ${l.open_flags} open flags` : ""}</div></>} />
            </>
          )}
          {tab === "lots" && <Rows rows={d.material_lots} empty="No material lots."
            render={(l) => <><span className="mono small">{l.lot_no}</span> <b>{l.material_name}</b><div className="small muted">{num(l.quantity_received_kg)} kg from {l.supplier_name} to {l.manufacturer_name}, {fmtDate(l.received_date)}</div></>} />}
          {tab === "batches" && <Rows rows={d.batches} empty="No batches."
            render={(b) => <><span className="mono small">{b.batch_no}</span> <b>{b.brand_name}</b> {b.strength}<div className="small muted">{b.quantity} packs, {String(b.qc_status).toLowerCase()}, made {fmtDate(b.mfg_date)}</div></>} />}
          {tab === "ship" && <Rows rows={d.recent_shipments} empty="No shipments."
            render={(s) => <><span className="mono small">#{s.shipment_id}</span> <b>{s.from_name}</b> to <b>{s.to_name}</b><div className="small muted">{s.pack_count} packs, {String(s.status).toLowerCase()}, {fmtTime(s.ship_time)}</div></>} />}
        </>
      )}
    </Drawer>
  );
}

function Rows({ title, rows, empty, render }) {
  return (
    <>
      {title && <h3 className="section-title">{title}</h3>}
      {(!rows || rows.length === 0) ? <p className="muted small">{empty}</p> : (
        <ul className="plain-list">{rows.slice(0, 40).map((r, i) => <li key={i}>{render(r)}</li>)}</ul>
      )}
      {rows && rows.length > 40 && <p className="small muted">And {rows.length - 40} more.</p>}
    </>
  );
}

function EdgeInspector({ edge, onClose }) {
  const data = edge && edge.data;
  const raw = data && data.raw;
  const merged = data && data.merged;
  const STAGE = { S_M: "Raw materials, supplier to manufacturer", M_D: "Manufacturer to distributor", D_R: "Distributor to pharmacy", R_E: "Pharmacy to customer" };
  return (
    <Drawer open={!!edge} onClose={onClose}
      title={raw ? `${raw.from_name} to ${raw.to_name}` : merged ? `${merged.length} trading links` : ""}
      subtitle={data ? STAGE[data.stage] : null}>
      {raw && <EdgeFacts m={raw.metrics} stage={raw.stage} />}
      {merged && (
        <>
          <p className="small muted">These links lead into a state whose pharmacies are folded. Click the state on the map to unfold it.</p>
          <ul className="plain-list" style={{ marginTop: 12 }}>
            {merged.map((e) => (
              <li key={e.id}><b>{e.from_name}</b> to <b>{e.to_name}</b>
                <div className="small muted">{e.metrics.total_shipments} shipments, {num(e.metrics.total_packs)} packs{e.metrics.open_flags ? `, ${e.metrics.open_flags} open flags` : ""}</div></li>
            ))}
          </ul>
        </>
      )}
    </Drawer>
  );
}

function EdgeFacts({ m, stage }) {
  if (stage === "S_M") {
    return (
      <dl className="kv">
        <dt>Material lots</dt><dd>{m.material_lots_count}</dd>
        <dt>Received</dt><dd>{num(m.total_material_received_kg)} kg</dd>
        <dt>Materials</dt><dd>{m.materials.join(", ") || "—"}</dd>
      </dl>
    );
  }
  return (
    <dl className="kv">
      <dt>Shipments</dt><dd>{num(m.total_shipments)}{m.active_shipments ? `, ${m.active_shipments} on the way now` : ""}</dd>
      <dt>Packs moved</dt><dd>{num(m.total_packs)}</dd>
      <dt>Partial deliveries</dt><dd>{num(m.partial_shipments)}</dd>
      <dt>Packs missing on arrival</dt><dd>{Number(m.mismatch_rate).toFixed(2)}%</dd>
      <dt>Open anomaly flags</dt><dd>{num(m.open_flags)}</dd>
    </dl>
  );
}

function Legend() {
  return (
    <div className="legend" aria-label="Legend">
      {Object.entries(ROLE).map(([k, r]) => <span key={k}><i style={{ background: r.color }} />{r.label}</span>)}
      <span><i className="route-line" />Route of the demonstrated pack</span>
    </div>
  );
}
