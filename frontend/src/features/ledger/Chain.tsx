import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { LedgerBlock, LedgerStatus, PackLedger, PackStage } from "@/api/types";
import { WireCube } from "@/components/WireCube";
import { StatusBadge } from "@/components/ui/misc";
import { C } from "@/theme/tokens";
import { cn, fmtTime, shortHash } from "@/lib/utils";

export const BLOCK_LABEL: Record<string, string> = {
  LOT_RECEIPT: "Lot receipt", PRODUCTION: "Production", DISPATCH: "Dispatch", RECEIPT: "Receipt", SALE: "Sale", RECALL: "Recall",
};

type Item =
  | { kind: "block"; block: LedgerBlock; stages: PackStage[]; status: LedgerStatus }
  | { kind: "pending"; stage: PackStage; status: LedgerStatus }
  | { kind: "ghost"; label: string };

/** What comes next for a pack, shown as a faint slot. */
function nextStage(pack: PackLedger): string | null {
  const last = pack.stages[pack.stages.length - 1];
  if (!last || pack.pack.status === "SOLD") return null;
  // The first dispatch and receipt are manufacturer to distributor; the second pair is distributor to retailer
  const count = (t: string) => pack.stages.filter((s) => s.event_type === t).length;
  if (last.event_type === "MANUFACTURED") return "Dispatch to a distributor";
  if (last.event_type === "DISPATCHED") return count("DISPATCHED") > 1 ? "Receipt by the retailer" : "Receipt by the distributor";
  if (last.event_type === "RECEIVED") return count("RECEIVED") > 1 ? "Sale to a consumer" : "Dispatch to a retailer";
  return null;
}

export function buildItems(pack: PackLedger, affected: Set<number>): Item[] {
  const stagesByBlock = new Map<number, PackStage[]>();
  pack.stages.forEach((s) => {
    if (s.block_index === null) return;
    if (!stagesByBlock.has(s.block_index)) stagesByBlock.set(s.block_index, []);
    stagesByBlock.get(s.block_index)!.push(s);
  });
  // One block per index: a block shared by many packs is shown once
  const seen = new Set<number>();
  const blocks = [...pack.blocks].sort((a, b) => a.block_index - b.block_index).filter((b) => (seen.has(b.block_index) ? false : (seen.add(b.block_index), true)));
  const items: Item[] = blocks.map((b) => ({
    kind: "block", block: b, stages: stagesByBlock.get(b.block_index) ?? [],
    status: affected.has(b.block_index) || b.integrity_status === "INTEGRITY_FAILED" || b.block_hash_valid === false ? "INTEGRITY_FAILED" : "SEALED",
  }));
  const pendingIds = new Set<number>();
  for (const s of [...pack.stages, ...pack.unsealed_events]) {
    if (s.block_index === null && !pendingIds.has(s.event_id)) {
      pendingIds.add(s.event_id);
      items.push({ kind: "pending", stage: s, status: s.status === "PENDING_SYNC" ? "PENDING_SYNC" : "MYSQL_ONLY" });
    }
  }
  const next = nextStage(pack);
  if (next) items.push({ kind: "ghost", label: next });
  return items;
}

function TypeHash({ value, animate }: { value: string; animate: boolean }) {
  const short = shortHash(value, 10);
  const [n, setN] = useState(animate ? 0 : short.length);
  useEffect(() => {
    if (!animate) { setN(short.length); return; }
    setN(0);
    const t = window.setInterval(() => setN((k) => (k >= short.length ? (window.clearInterval(t), k) : k + 1)), 28);
    return () => window.clearInterval(t);
  }, [short, animate]);
  return <span className="font-mono text-[11.5px] text-slate-mist" title={value}>{short.slice(0, n)}<span className="opacity-0">{short.slice(n)}</span></span>;
}

/** The link between two items. Broken links split and pull apart with a spark. */
function ChainLink({ broken, pending, draw }: { broken: boolean; pending: boolean; draw: boolean }) {
  const reduce = useReducedMotion();
  const color = broken ? C.brick : pending ? C.slate : C.tan;
  return (
    <div className="relative mt-[46px] h-6 w-14 shrink-0" aria-hidden>
      <svg viewBox="0 0 56 24" className="h-6 w-14 overflow-visible">
        <motion.path d="M0,12 L26,12" stroke={color} strokeWidth="2.5" strokeDasharray={pending ? "4 4" : "2 4"} strokeLinecap="round" fill="none"
          initial={draw && !reduce ? { pathLength: 0 } : false} animate={{ pathLength: 1, x: broken ? -6 : 0, rotate: broken ? -8 : 0 }}
          transition={{ duration: 0.4, type: broken ? "spring" : "tween" }} />
        <motion.path d="M30,12 L56,12" stroke={color} strokeWidth="2.5" strokeDasharray={pending ? "4 4" : "2 4"} strokeLinecap="round" fill="none"
          initial={draw && !reduce ? { pathLength: 0 } : false} animate={{ pathLength: 1, x: broken ? 6 : 0, rotate: broken ? 8 : 0 }}
          transition={{ duration: 0.4, delay: draw ? 0.2 : 0, type: broken ? "spring" : "tween" }} />
        {!broken && !pending && <path d="M26,12 L30,12" stroke={color} strokeWidth="2.5" />}
        {broken && (
          <>
            <circle cx="28" cy="12" r="5" fill={C.brick} className="breathe" />
            {!reduce && [0, 1, 2, 3].map((i) => (
              <motion.circle key={i} cx="28" cy="12" r="1.6" fill={C.parchment}
                initial={{ x: 0, y: 0, opacity: 1 }} animate={{ x: Math.cos(i * 1.6) * 14, y: Math.sin(i * 1.6) * 12, opacity: 0 }}
                transition={{ duration: 0.6, delay: 0.1 }} />
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

export function Chain({ pack, affected, onOpen, focusIndex, liveKey }: {
  pack: PackLedger; affected: Set<number>; onOpen: (index: number) => void; focusIndex: number | null; liveKey: string;
}) {
  const items = buildItems(pack, affected);
  const scroller = useRef<HTMLDivElement>(null);
  const seen = useRef<{ key: string; ids: Set<number> } | null>(null);
  // Blocks that appear after the first render of this pack get the assembly animation
  const fresh = new Set<number>();
  if (!seen.current || seen.current.key !== liveKey) seen.current = { key: liveKey, ids: new Set(items.flatMap((i) => (i.kind === "block" ? [i.block.block_index] : []))) };
  else items.forEach((i) => { if (i.kind === "block" && !seen.current!.ids.has(i.block.block_index)) fresh.add(i.block.block_index); });
  useEffect(() => { fresh.forEach((f) => seen.current!.ids.add(f)); });

  const firstBad = items.findIndex((i) => i.kind === "block" && i.status === "INTEGRITY_FAILED");
  const blockCount = items.filter((i) => i.kind === "block").length;

  // Keep the newest sealed block (or the focused one) in view
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = focusIndex !== null ? el.querySelector(`[data-block="${focusIndex}"]`) : firstBad >= 0 ? el.querySelector("[data-bad='1']") : el.querySelector("[data-last='1']");
    if (!target) return;
    const t = target as HTMLElement;
    if (focusIndex !== null) { t.scrollIntoView({ behavior: "smooth", inline: "center", block: "center" }); return; }
    // Scroll the strip sideways only, so the page itself does not jump
    el.scrollTo({ left: t.offsetLeft - el.clientWidth / 2 + t.clientWidth / 2, behavior: "smooth" });
  }, [blockCount, focusIndex, firstBad]);

  // Drag to scroll
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const onDown = (e: PointerEvent) => { if (scroller.current) drag.current = { x: e.clientX, left: scroller.current.scrollLeft, moved: false }; };
  const onMove = (e: PointerEvent) => {
    if (!drag.current || !scroller.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 4) drag.current.moved = true;
    scroller.current.scrollLeft = drag.current.left - dx;
  };
  const onKey = (e: KeyboardEvent) => {
    if (!scroller.current) return;
    if (e.key === "ArrowRight") scroller.current.scrollBy({ left: 240, behavior: "smooth" });
    if (e.key === "ArrowLeft") scroller.current.scrollBy({ left: -240, behavior: "smooth" });
  };

  return (
    <div ref={scroller} tabIndex={0} onKeyDown={onKey} onPointerDown={onDown} onPointerMove={onMove}
      onPointerUp={() => setTimeout(() => (drag.current = null), 0)} onPointerLeave={() => (drag.current = null)}
      className="relative cursor-grab overflow-x-auto pb-3 active:cursor-grabbing" aria-label="Ledger blocks of this pack. Use the arrow keys to scroll.">
      <div className="flex w-max items-start px-2 pt-2">
        <AnimatePresence initial={false}>
          {items.map((it, i) => {
            const prev = items[i - 1];
            const isBlock = it.kind === "block";
            const isFresh = isBlock && fresh.has(it.block.block_index);
            const broken = !!prev && ((isBlock && it.status === "INTEGRITY_FAILED") || (prev.kind === "block" && prev.status === "INTEGRITY_FAILED"));
            const downstream = firstBad >= 0 && i > firstBad && !(isBlock && it.status === "INTEGRITY_FAILED");
            const key = it.kind === "block" ? `b${it.block.block_index}` : it.kind === "pending" ? `p${it.stage.event_id}` : "ghost";
            return (
              <motion.div key={key} layout className="flex items-start"
                initial={{ opacity: 0, x: 40 }} animate={{ opacity: downstream ? 0.42 : 1, x: 0 }} exit={{ opacity: 0, scale: 0.8 }}
                transition={{ type: "spring", stiffness: 200, damping: 24 }}>
                {i > 0 && <ChainLink broken={broken} pending={it.kind !== "block"} draw={isFresh} />}
                {it.kind === "block" ? (
                  <motion.button data-block={it.block.block_index} data-bad={it.status === "INTEGRITY_FAILED" ? "1" : undefined}
                    data-last={i === blockCount - 1 ? "1" : undefined}
                    onClick={() => { if (!drag.current?.moved) onOpen(it.block.block_index); }}
                    animate={it.status === "INTEGRITY_FAILED" ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }} transition={{ duration: 0.5 }}
                    className={cn("group flex w-[178px] flex-col items-center rounded-xl2 border px-3 pb-3 pt-2 text-center transition-colors",
                      it.status === "INTEGRITY_FAILED" ? "border-brick bg-mortuum/35 shadow-glow-red" : "border-transparent hover:border-tan/50 hover:bg-cadet-light/30",
                      focusIndex === it.block.block_index && "ring-2 ring-tan")}>
                    <WireCube state={it.status === "INTEGRITY_FAILED" ? "INTEGRITY_FAILED" : "SEALED"} seed={it.block.block_hash} size={92} assemble={isFresh} />
                    <div className="mt-1 text-[13px] font-bold text-tan-light">{it.stages.map((s) => s.label).join(", ") || BLOCK_LABEL[it.block.block_type]}</div>
                    <div className="text-[11.5px] text-slate-light">{it.block.block_type} <span className="font-mono">#{it.block.block_index}</span></div>
                    <TypeHash value={it.block.block_hash} animate={isFresh} />
                    <div className="text-[11px] text-slate-light">{fmtTime(it.block.timestamp)}</div>
                    <StatusBadge status={it.status} className="mt-1.5" />
                  </motion.button>
                ) : it.kind === "pending" ? (
                  <div className="flex w-[178px] flex-col items-center rounded-xl2 border border-dashed border-slate/60 px-3 pb-3 pt-2 text-center">
                    <WireCube state={it.status} seed={`p${it.stage.event_id}`} size={92} />
                    <div className="mt-1 text-[13px] font-bold text-slate-mist">{it.stage.label}</div>
                    <div className="text-[11.5px] text-slate-light">{it.status === "PENDING_SYNC" ? "Sealing now" : "In MySQL, not sealed yet"}</div>
                    <div className="text-[11px] text-slate-light">{fmtTime(it.stage.event_time)}</div>
                    <StatusBadge status={it.status} className="mt-1.5" />
                  </div>
                ) : (
                  <div className="flex w-[160px] flex-col items-center px-3 pb-3 pt-2 text-center opacity-50">
                    <div className="grid h-[102px] w-[92px] place-items-center rounded-lg border-2 border-dashed border-slate/60">
                      <span className="text-[11px] text-slate-light">next</span>
                    </div>
                    <div className="mt-1 text-[12.5px] font-semibold text-slate-light">{it.label}</div>
                    <div className="text-[11px] text-slate">appears once it is sealed</div>
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
