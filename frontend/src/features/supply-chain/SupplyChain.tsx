import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Edge, type Node } from "@xyflow/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PanelRightOpen, X } from "lucide-react";
import { graphApi } from "@/api/graph";
import { qk, useGraph, useIntegrity, useLatestPack } from "@/api/queries";
import type { GraphNode } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Sticker } from "@/components/stickers/Sticker";
import { ErrorBox, Skeleton } from "@/components/ui/misc";
import { sessionLabel } from "@/components/TopBar";
import { useSession } from "@/store/session";
import { useUi } from "@/store/ui";
import { C } from "@/theme/tokens";
import { buildGraph, routeOf, tamperMarks, type ClusterId, type FlowEdgeData } from "./layout";
import { EdgeMarkers, edgeTypes, nodeTypes } from "./nodes";
import { EdgeInspector, NodeInspector } from "./Inspectors";
import { JourneyStrip } from "./JourneyStrip";
import { TamperBar } from "./TamperBar";
import { ManufacturerWorkspace } from "./workspaces/Manufacturer";
import { DeskWorkspace, DistributorWorkspace, RetailerWorkspace } from "./workspaces/Others";

export default function SupplyChain() {
  return (
    <ReactFlowProvider>
      <Page />
    </ReactFlowProvider>
  );
}

function Page() {
  const graph = useGraph();
  const pack = useLatestPack();
  const integrity = useIntegrity();
  const qc = useQueryClient();
  const { user } = useSession();
  const { workspaceOpen, setWorkspaceOpen, bounce } = useUi();
  const [params, setParams] = useSearchParams();

  // The demonstrated pack's batch gives the supplier lots at the start of the route
  const mfgId = pack.data?.manufacturer.participant_id;
  const batches = useQuery({
    queryKey: ["graph", "batches", mfgId], enabled: !!mfgId,
    queryFn: () => graphApi.batches({ manufacturer_id: mfgId }), staleTime: 10_000,
  });
  const batch = batches.data?.items.find((b) => b.batch_id === pack.data?.batch.batch_id);

  const [expanded, setExpanded] = useState<Set<ClusterId>>(() => new Set());
  const [collapsing, setCollapsing] = useState<Set<ClusterId>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [edgeSel, setEdgeSel] = useState<FlowEdgeData | null>(null);
  const [advance, setAdvance] = useState<{ key: string; at: number } | null>(null);

  // ?workspace=open after a login docks the workspace panel
  useEffect(() => {
    if (params.get("workspace") === "open") {
      if (user) setWorkspaceOpen(true);
      params.delete("workspace");
      setParams(params, { replace: true });
    }
  }, [params, setParams, user, setWorkspaceOpen]);
  useEffect(() => { if (!user) setWorkspaceOpen(false); }, [user, setWorkspaceOpen]);

  const route = useMemo(() => routeOf(pack.data, batch, graph.data), [pack.data, batch, graph.data]);
  const tamper = useMemo(() => tamperMarks(pack.data, route, integrity.data), [pack.data, route, integrity.data]);

  // When the pack moves along a new edge, send a token along it and bounce the receiver
  const prevEdges = useRef<Set<string> | null>(null);
  const prevSerial = useRef<string | null>(null);
  useEffect(() => {
    if (!pack.data || !graph.data) return;
    const now = new Set([...route.done, ...route.moving]);
    if (prevEdges.current && prevSerial.current === pack.data.serial_no) {
      const added = [...now].filter((k) => !prevEdges.current!.has(k));
      if (added.length) {
        const k = added[added.length - 1];
        setAdvance({ key: k, at: Date.now() });
        bounce([k.split(">")[1]]);
      }
    }
    prevEdges.current = now;
    prevSerial.current = pack.data.serial_no;
  }, [route, pack.data, graph.data, bounce]);

  const built = useMemo(() => {
    if (!graph.data) return { nodes: [] as Node[], edges: [] as Edge[] };
    return buildGraph(graph.data, { expanded, collapsing, route, selectedId: selected, tampered: tamper.marks, advance });
  }, [graph.data, expanded, collapsing, route, selected, tamper.marks, advance]);

  const byId = useMemo(() => new Map((graph.data?.nodes ?? []).map((n) => [n.id, n])), [graph.data]);
  const selectedNode: GraphNode | null = selected ? byId.get(selected) ?? null : null;

  const toggleCluster = (c: ClusterId) => {
    if (expanded.has(c)) {
      setCollapsing((s) => new Set(s).add(c));
      window.setTimeout(() => {
        setExpanded((s) => { const n = new Set(s); n.delete(c); return n; });
        setCollapsing((s) => { const n = new Set(s); n.delete(c); return n; });
      }, 320);
    } else {
      setExpanded((s) => new Set(s).add(c));
    }
  };

  const ws = user && (
    user.workspace_type === "manufacturer" ? <ManufacturerWorkspace participantId={user.participant_id} />
      : user.workspace_type === "distributor" ? <DistributorWorkspace participantId={user.participant_id} />
        : user.workspace_type === "retailer" ? <RetailerWorkspace participantId={user.participant_id} />
          : <DeskWorkspace graph={graph.data} />
  );
  const wsKind = user?.participant_type ?? (user?.role === "role_admin" ? "VIAL" : "BLISTER");

  return (
    <div className="flex min-h-[calc(100vh-var(--topbar-h))] flex-col bg-cadet-deep">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-cadet-light px-5 pb-3 pt-4">
        <div className="min-w-0 flex-1">
          <h1 className="display text-[32px] leading-none text-tan">Overall Supply Chain Journey</h1>
          <p className="mt-1.5 text-[13.5px] text-slate-light">
            {graph.data ? `${graph.data.summary.total_nodes} participants and ${graph.data.summary.total_edges} trading links, live from MySQL. ` : "Loading the network. "}
            Click a participant to inspect it, or a state to unfold its pharmacies.
          </p>
        </div>
        {user && !workspaceOpen && (
          <button onClick={() => setWorkspaceOpen(true)}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-tan px-3 text-sm font-bold text-cadet shadow-plate-sm hover:bg-tan-light">
            <PanelRightOpen className="h-4 w-4" /> Open my workspace
          </button>
        )}
        <TamperBar pack={pack.data} integrity={integrity.data} onResult={(r) => qc.setQueryData(qk.integrity, r)} />
      </div>

      <div className="relative flex min-h-[560px] flex-1">
        <div className="relative min-w-0 flex-1">
          <Pattern className="bottom-0 left-0 h-[46%] w-[26%]" opacity={0.14} />
          {graph.isLoading ? (
            <div className="grid h-full place-items-center"><Skeleton className="h-[60%] w-[80%]" /></div>
          ) : graph.isError ? (
            <div className="grid h-full place-items-center px-6"><ErrorBox error={graph.error} className="max-w-lg" /></div>
          ) : (
            <Canvas refitKey={String(!!user && workspaceOpen)} nodes={built.nodes} edges={built.edges}
              onNode={(n) => {
                if (n.type === "cluster") toggleCluster(n.id);
                else if (n.type === "participant") { setEdgeSel(null); setSelected(selected === n.id ? null : n.id); }
              }}
              onGroupHeader={toggleCluster}
              onEdge={(e) => { setSelected(null); setEdgeSel(e.data as FlowEdgeData); }}
              onPane={() => setSelected(null)} />
          )}
        </div>

        <AnimatePresence>
          {user && workspaceOpen && (
            <motion.aside key="ws" initial={{ width: 0, opacity: 0 }} animate={{ width: 460, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 32 }}
              className="relative shrink-0 overflow-hidden border-l border-cadet-light bg-cadet" aria-label="Role workspace">
              <div className="flex h-full w-[460px] flex-col">
                <header className="flex items-center gap-3 border-b border-cadet-light px-4 py-3">
                  <Sticker kind={wsKind} size={46} plinthColor={user.role === "role_admin" ? C.mortuum : user.role === "role_app" ? C.coffee : undefined} />
                  <div className="min-w-0 flex-1">
                    <div className="display truncate text-[20px] leading-tight text-tan">{sessionLabel(user)}</div>
                    <div className="text-[12px] text-slate-light">Workspace for <span className="font-mono">{user.username}</span></div>
                  </div>
                  <button onClick={() => setWorkspaceOpen(false)} className="rounded p-1.5 text-slate-light hover:bg-cadet-light hover:text-tan" aria-label="Close workspace">
                    <X className="h-5 w-5" />
                  </button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">{ws}</div>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <Legend />
      <JourneyStrip pack={pack.data} loading={pack.isLoading} error={pack.error} batch={batch} graph={graph.data} tampered={tamper.stages} />

      <NodeInspector node={selectedNode} onClose={() => setSelected(null)} />
      <EdgeInspector data={edgeSel} onClose={() => setEdgeSel(null)} />
    </div>
  );
}

function Canvas({ nodes, edges, onNode, onEdge, onPane, onGroupHeader, refitKey }: {
  refitKey: string;
  nodes: Node[]; edges: Edge[]; onNode: (n: Node) => void; onEdge: (e: Edge) => void; onPane: () => void; onGroupHeader: (id: string) => void;
}) {
  const rf = useReactFlow();
  const fitted = useRef(false);
  // React Flow 12 measures nodes through onNodesChange, so the props go through local state
  const [ns, setNs, onNodesChange] = useNodesState<Node>([]);
  const [es, setEs, onEdgesChange] = useEdgesState<Edge>([]);
  useEffect(() => {
    setNs((prev) => {
      const m = new Map(prev.map((n) => [n.id, n]));
      return nodes.map((n) => ({ ...n, measured: m.get(n.id)?.measured }));
    });
  }, [nodes, setNs]);
  useEffect(() => { setEs(edges); }, [edges, setEs]);
  // Refit when the workspace dock opens or closes, after its slide finishes
  const firstKey = useRef(refitKey);
  useEffect(() => {
    if (firstKey.current === refitKey) return;
    firstKey.current = refitKey;
    const t = window.setTimeout(() => rf.fitView({ padding: 0.06, duration: 400 }), 450);
    return () => window.clearTimeout(t);
  }, [refitKey, rf]);
  useEffect(() => {
    if (!fitted.current && nodes.length) {
      fitted.current = true;
      window.setTimeout(() => rf.fitView({ padding: 0.06, duration: 500 }), 120);
    }
  }, [nodes.length, rf]);
  return (
    <>
      <EdgeMarkers />
      <ReactFlow nodes={ns} edges={es} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable minZoom={0.15} maxZoom={2}
        onNodeClick={(e, n) => {
          if (n.type === "group") {
            if ((e.target as HTMLElement).closest("[data-collapse]")) onGroupHeader(n.id);
            return;
          }
          onNode(n);
        }}
        onEdgeClick={(_, e) => onEdge(e)} onPaneClick={onPane}
        proOptions={{ hideAttribution: false }} panOnScroll={false} zoomOnPinch panOnDrag>
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.2} color="#34476A" />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap pannable zoomable position="bottom-right" style={{ width: 150, height: 96 }} maskColor="rgba(13,19,28,0.6)"
          nodeColor={(n) => (n.type === "cluster" || n.type === "group" ? C.coffee : (n.data as { onRoute?: boolean }).onRoute ? C.tan : C.slate)} />
      </ReactFlow>
    </>
  );
}

function Legend() {
  const items: [string, string][] = [["SUPPLIER", "Supplier"], ["MANUFACTURER", "Manufacturer"], ["DISTRIBUTOR", "Distributor"], ["RETAILER", "Retailer"], ["CONSUMER", "Consumer"]];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-cadet-light bg-cadet-deep px-5 py-1.5 text-[12px] text-slate-mist">
      {items.map(([k, l]) => (
        <span key={k} className="inline-flex items-center gap-1"><Sticker kind={k as "SUPPLIER"} size={22} />{l}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-5 rounded bg-tan" />Demo pack route</span>
      <span className="inline-flex items-center gap-1.5"><span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-brick text-[8px] font-bold text-parchment">n</span>Open flags</span>
    </div>
  );
}
