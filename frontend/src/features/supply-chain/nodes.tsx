import { memo, useEffect, useRef } from "react";
import { BaseEdge, EdgeLabelRenderer, Handle, Position, getBezierPath, type EdgeProps, type NodeProps } from "@xyflow/react";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronRight, KeyRound } from "lucide-react";
import { Sticker } from "@/components/stickers/Sticker";
import { useUi } from "@/store/ui";
import { C } from "@/theme/tokens";
import { cn, num } from "@/lib/utils";
import type { ClusterData, FlowEdgeData, NodeData } from "./layout";

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

export const ParticipantNode = memo(function ParticipantNode({ data }: NodeProps) {
  const d = data as NodeData;
  const n = d.node;
  const reduce = useReducedMotion();
  const bounceAt = useUi((s) => s.bounces[n.id]);
  const controls = useAnimationControls();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (bounceAt && !reduce) controls.start({ y: [0, -14, 0, -5, 0], transition: { duration: 0.7 } });
  }, [bounceAt, controls, reduce]);

  const stat =
    n.participant_type === "SUPPLIER" ? `${num(n.metrics.material_lots_count)} lots`
      : n.participant_type === "MANUFACTURER" ? `${num(n.metrics.batches_count)} batches`
        : n.participant_type === "CONSUMER" ? `${num(n.metrics.packs_sold)} bought`
          : `${num(n.metrics.packs_in_stock)} in stock`;

  return (
    <motion.div
      initial={d.spawn && !reduce ? { x: d.spawn.x, y: d.spawn.y, opacity: 0, scale: 0.5 } : false}
      animate={d.collapsing && d.spawn ? { x: d.spawn.x, y: d.spawn.y, opacity: 0, scale: 0.5 } : { x: 0, y: 0, opacity: d.dim ? 0.22 : 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 24 }}
      className="group relative flex h-full w-full flex-col items-center"
      title={`${n.label}${n.city ? `, ${n.city}` : ""}`}>
      <Handle type="target" position={Position.Left} style={{ ...hidden, top: 34 }} />
      <Handle type="source" position={Position.Right} style={{ ...hidden, top: 34 }} />
      <motion.div animate={controls} className="relative">
        {(d.current || d.tampered) && (
          <span className={cn("pulse-ring absolute left-1/2 top-[8px] h-[48px] w-[72px] -translate-x-1/2 rounded-[50%] border-2",
            d.tampered ? "border-brick" : "border-tan")} />
        )}
        <div className={cn("idle-float transition-transform duration-200 group-hover:scale-110", d.tampered && "flicker")}
          style={{ animationDelay: `${d.floatDelay}s` }}>
          <Sticker kind={n.participant_type} size={70} plinthColor={d.tampered ? C.brick : undefined} />
        </div>
        {n.has_workspace && (
          <span className="absolute -right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-tan text-cadet shadow-plate-sm" title="Has a login workspace">
            <KeyRound className="h-3 w-3" />
          </span>
        )}
      </motion.div>
      <div className={cn("-mt-1 max-w-full rounded-md border px-1.5 py-0.5 text-center leading-tight",
        d.selected ? "border-tan bg-cadet" : d.onRoute ? "border-tan/60 bg-cadet-deep/90" : "border-transparent bg-cadet-deep/80")}>
        <div className={cn("truncate text-[11.5px] font-bold", d.onRoute ? "text-tan" : "text-tan-light")}>{n.label}</div>
        <div className="truncate text-[10px] text-slate-light">{n.city ? `${n.city}, ` : ""}{stat}</div>
      </div>
    </motion.div>
  );
});

export const ClusterNode = memo(function ClusterNode({ data }: NodeProps) {
  const d = data as ClusterData;
  return (
    <motion.div animate={{ opacity: d.dim ? 0.25 : 1 }}
      className="flex h-full w-full items-center gap-2 rounded-2xl border border-coffee-light bg-coffee px-2 text-tan-light shadow-plate-sm hover:border-tan">
      <Handle type="target" position={Position.Left} style={hidden} />
      <Handle type="source" position={Position.Right} style={hidden} />
      <Sticker kind={d.role} size={50} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-bold leading-tight text-tan">{d.label}</div>
        <div className="text-[11px] leading-tight text-tan-light/80">{d.count} {d.role === "RETAILER" ? "pharmacies" : "distributors"}</div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-tan" aria-label="Expand" />
    </motion.div>
  );
});

export const GroupNode = memo(function GroupNode({ data }: NodeProps) {
  const d = data as ClusterData;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: d.dim ? 0.35 : 1, scale: 1 }}
      className="h-full w-full rounded-2xl border border-coffee-light bg-coffee/35" style={{ width: d.width, height: d.height }}>
      <Handle type="target" position={Position.Left} style={hidden} />
      <Handle type="source" position={Position.Right} style={hidden} />
      <div data-collapse title="Fold this group" className="flex h-[34px] cursor-pointer items-center gap-2 rounded-t-2xl border-b border-coffee-light bg-coffee px-3 text-[12.5px] font-bold text-tan">
        <ChevronDown className="h-4 w-4" aria-hidden />
        <span className="truncate">{d.label}</span>
        <span className="ml-auto font-medium text-tan-light/80">{d.count}</span>
      </div>
    </motion.div>
  );
});

export const FlowEdge = memo(function FlowEdge(p: EdgeProps) {
  const d = p.data as FlowEdgeData;
  const reduce = useReducedMotion();
  const [path, lx, ly] = getBezierPath({ sourceX: p.sourceX, sourceY: p.sourceY, targetX: p.targetX, targetY: p.targetY, sourcePosition: p.sourcePosition, targetPosition: p.targetPosition, curvature: 0.35 });
  const onRoute = d.route !== null;
  const color = d.tampered ? C.brick : onRoute ? C.tan : C.slate;
  const width = onRoute ? Math.max(3, d.weight + 1) : d.weight;
  const opacity = d.dim ? 0.06 : onRoute ? 1 : 0.42;
  const marker = d.tampered ? "url(#arrow-brick)" : onRoute ? "url(#arrow-tan)" : "url(#arrow-slate)";
  return (
    <>
      <BaseEdge id={p.id} path={path} markerEnd={marker} interactionWidth={14}
        style={{ stroke: color, strokeWidth: width, opacity, strokeDasharray: d.route === "moving" ? "8 7" : undefined }}
        className={cn(d.route === "moving" && "flow-dash", d.tampered && "flicker")} />
      {onRoute && !reduce && !d.dim && (
        <g>
          {[0, 1, 2].map((k) => (
            <rect key={k} width={11} height={5} rx={2.5} x={-5.5} y={-2.5} fill={d.tampered ? C.parchment : C.tanLight}>
              <animateMotion dur={d.route === "moving" ? "1.6s" : "2.8s"} begin={`${k * (d.route === "moving" ? 0.53 : 0.93)}s`} repeatCount="indefinite" path={path} rotate="auto" />
            </rect>
          ))}
        </g>
      )}
      {d.advanceAt && !reduce && (
        <g key={d.advanceAt}>
          <circle r={9} fill={C.tan} stroke={C.ink} strokeWidth={1.5}>
            <animateMotion dur="1.2s" begin="0s" fill="freeze" repeatCount="1" path={path} />
            <animate attributeName="opacity" values="1;1;0" keyTimes="0;0.85;1" dur="1.4s" fill="freeze" />
          </circle>
        </g>
      )}
      {d.openFlags > 0 && !d.dim && (
        <EdgeLabelRenderer>
          <div className="nodrag nopan pointer-events-none absolute grid h-[18px] min-w-[18px] place-items-center rounded-full border border-parchment/70 bg-brick px-1 text-[10px] font-bold text-parchment"
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }} title={`${d.openFlags} open anomaly flags`}>
            {d.openFlags}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

/** Arrowhead markers, defined once per canvas. */
export function EdgeMarkers() {
  const m = (id: string, fill: string) => (
    <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill={fill} />
    </marker>
  );
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>{m("arrow-slate", C.slate)}{m("arrow-tan", C.tan)}{m("arrow-brick", C.brick)}</defs>
    </svg>
  );
}

export const nodeTypes = { participant: ParticipantNode, cluster: ClusterNode, group: GroupNode };
export const edgeTypes = { flow: FlowEdge };
