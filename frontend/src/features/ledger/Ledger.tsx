import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, RadioTower, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useUi } from "@/store/ui";
import { useSearchParams } from "react-router-dom";
import { ledgerApi } from "@/api/ledger";
import { qk, useIntegrity } from "@/api/queries";
import type { BlockType, IntegrityReport, PackLedger } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Button } from "@/components/ui/button";
import { Empty, ErrorBox, Hash, Skeleton, StatusBadge } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { cn, fmtDate, fmtTime, num } from "@/lib/utils";
import { BLOCK_LABEL, Chain } from "./Chain";
import { BlockDrawer } from "./BlockDrawer";

const CATEGORY_TEXT: Record<string, string> = {
  CHAIN_BROKEN: "The chain is broken",
  HASH_MISMATCH: "A record no longer matches its sealed hash",
  LEDGER_MISSING: "A record is missing from the ledger",
};

export default function Ledger() {
  const [params, setParams] = useSearchParams();
  const serial = params.get("pack");
  const integrity = useIntegrity();
  const affected = useMemo(() => new Set(integrity.data?.affected_block_indices ?? []), [integrity.data]);
  const failing = !!integrity.data && !integrity.data.passed;
  const [open, setOpen] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);

  const pack = useQuery({
    queryKey: serial ? qk.pack(serial) : qk.latestPack,
    queryFn: () => (serial ? ledgerApi.pack(serial) : ledgerApi.latestPack()),
    refetchInterval: (q) => ((q.state.data as PackLedger | undefined)?.sync_summary.is_fully_synced ? 5000 : 3000),
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });
  // Reload the chain as soon as the integrity verdict changes
  const checked = integrity.data?.checked_at;
  useEffect(() => { if (checked) pack.refetch(); }, [checked]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (s: string | null) => {
    if (s) params.set("pack", s); else params.delete("pack");
    setParams(params, { replace: true });
  };
  const packBlock = pack.data?.blocks.find((b) => b.block_index === open);

  return (
    <div className="relative min-h-[calc(100vh-var(--topbar-h))] bg-cadet">
      <IntegrityBanner report={integrity.data} packBlocks={pack.data?.blocks.map((b) => b.block_index) ?? []}
        onFocus={(i) => { setFocus(i); if (pack.data?.blocks.some((b) => b.block_index === i)) window.setTimeout(() => setFocus(null), 2500); else setOpen(i); }} />
      <div className="mx-auto max-w-[1440px] px-5 pb-16 pt-7">
        <h1 className="display text-[40px] leading-none text-tan">Simulated Hash-Linked Ledger</h1>
        <p className="mt-2 max-w-[78ch] text-slate-light">
          Each operation is sealed into a block in one MongoDB collection, and each block stores the hash of the one before it.
          This is a simulation of a ledger, not a decentralised public blockchain.
        </p>

        <div className="mt-7 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            {pack.isLoading ? <Skeleton className="h-[420px]" /> : pack.error ? <ErrorBox error={pack.error} /> : pack.data && (
              <>
                <PackHeader pack={pack.data} live={!serial} onLive={() => choose(null)} />
                <div className="relative overflow-hidden rounded-xl2 border border-cadet-light bg-cadet-deep">
                  <Pattern variant="B" className="inset-0" opacity={0.28} show={failing} drift={6} />
                  <div className="relative flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4">
                    <h2 className="text-[15px] font-bold text-tan-light">Blocks for this pack</h2>
                    <span className="text-[12.5px] text-slate-light">
                      {pack.data.sync_summary.sealed_events} of {pack.data.sync_summary.total_events} events sealed. Drag or use the arrow keys to scroll.
                    </span>
                  </div>
                  <div className="relative">
                    <Chain pack={pack.data} affected={affected} onOpen={setOpen} focusIndex={focus} liveKey={pack.data.serial_no} />
                  </div>
                </div>
                <StageList pack={pack.data} affected={affected} onOpen={setOpen} />
              </>
            )}
          </div>
          <Deliveries selected={serial ?? pack.data?.serial_no ?? null} onSelect={(s) => choose(s)} />
        </div>

        <Explorer onOpen={setOpen} affected={affected} />
      </div>
      <BlockDrawer index={open} onClose={() => setOpen(null)} packBlock={packBlock} affected={affected} />
    </div>
  );
}

function PackHeader({ pack, live, onLive }: { pack: PackLedger; live: boolean; onLive: () => void }) {
  const kv = (label: string, v: React.ReactNode) => (
    <div className="min-w-0">
      <div className="text-[12px] text-slate-light">{label}</div>
      <div className="mt-0.5 font-semibold text-tan-light">{v}</div>
    </div>
  );
  return (
    <motion.div layout className="rounded-xl2 border border-cadet-light bg-cadet-deep/70 p-5">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-light">
            {live ? <><RadioTower className="h-3.5 w-3.5 text-sage" /> Currently Demonstrated Pack, live</> : "Selected delivery"}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={pack.serial_no} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
              className="mt-1 font-mono text-[26px] font-bold tracking-wide text-tan">{pack.serial_no}</motion.div>
          </AnimatePresence>
          {!live && <button onClick={onLive} className="mt-1 text-[13px] font-semibold text-tan hover:underline">Back to the live pack</button>}
        </div>
        <div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {kv("Medicine", `${pack.medicine.brand_name} (${pack.medicine.generic_name})`)}
          {kv("Batch", <span className="font-mono">{pack.batch.batch_no}</span>)}
          {kv("Manufacturer", pack.manufacturer.name)}
          {kv("Stage", pack.current_stage_label)}
          {kv("Ledger sync", <StatusBadge status={pack.ledger_status} />)}
        </div>
      </div>
    </motion.div>
  );
}

function StageList({ pack, affected, onOpen }: { pack: PackLedger; affected: Set<number>; onOpen: (i: number) => void }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {pack.stages.map((s, i) => {
        const bad = s.block_index !== null && affected.has(s.block_index);
        const status = bad ? "INTEGRITY_FAILED" : s.status;
        return (
          <li key={s.event_id}>
            <button disabled={s.block_index === null} onClick={() => s.block_index !== null && onOpen(s.block_index)}
              className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors",
                bad ? "border-brick bg-mortuum/30" : "border-cadet-light bg-cadet-deep/50 hover:border-tan/60")}>
              <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold", bad ? "bg-brick text-parchment" : s.status === "SEALED" ? "bg-tan text-cadet" : "border border-dashed border-slate text-slate-light")}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold text-tan-light">{s.label}</div>
                <div className="truncate text-[11.5px] text-slate-light">{fmtTime(s.event_time)}{s.to_name && s.event_type !== "MANUFACTURED" ? `, ${s.to_name}` : ""}</div>
              </div>
              <StatusBadge status={status} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Slides down under the top bar while the backend reports findings; clears only on passed: true. */
function IntegrityBanner({ report, packBlocks, onFocus }: { report?: IntegrityReport; packBlocks: number[]; onFocus: (i: number) => void }) {
  const failing = !!report && !report.passed;
  const restoredAt = useUi((st) => st.restoredAt);
  const [, tick] = useState(0);
  useEffect(() => { if (!restoredAt) return; const t = window.setTimeout(() => tick((n) => n + 1), 12_000); return () => window.clearTimeout(t); }, [restoredAt]);
  const restored = !!restoredAt && Date.now() - restoredAt < 12_000;
  return (
    <AnimatePresence initial={false}>
      {failing && report && (
        <motion.div key="fail" initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-b-2 border-brick bg-mortuum">
          <div className="relative">
            <Pattern variant="B" className="inset-0" opacity={0.22} drift={4} />
            <div className="relative mx-auto max-w-[1440px] px-5 py-4 text-parchment">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5" />
                <span className="display text-[22px]">Ledger integrity alert</span>
                <span className="text-[13px] opacity-80">
                  {report.counts.CHAIN_BROKEN} chain broken, {report.counts.HASH_MISMATCH} hash mismatch, {report.counts.LEDGER_MISSING} missing. Checked {fmtTime(report.checked_at)}.
                </span>
              </div>
              <ul className="mt-2 grid gap-1.5 md:grid-cols-2">
                {report.findings.map((f, i) => (
                  <li key={i}>
                    <button onClick={() => f.affected_block_index !== null && onFocus(f.affected_block_index)} disabled={f.affected_block_index === null}
                      className="w-full rounded-lg border border-brick/70 bg-ink/30 px-3 py-2 text-left hover:bg-ink/50">
                      <div className="text-[13px]"><b className="font-mono text-[11px]">{f.category}</b> {CATEGORY_TEXT[f.category]}. {f.message}</div>
                      {(f.expected_hash || f.actual_hash) && (
                        <div className="mt-1 flex flex-wrap gap-x-4 text-[12px] opacity-90">
                          <span>expected <Hash value={f.expected_hash} n={10} copy={false} /></span>
                          <span>actual <Hash value={f.actual_hash} n={10} copy={false} /></span>
                        </div>
                      )}
                      {f.affected_block_index !== null && (
                        <div className="mt-1 text-[12px] font-semibold text-tan">
                          {packBlocks.includes(f.affected_block_index) ? `Show block #${f.affected_block_index}` : `Open block #${f.affected_block_index} (not part of this pack)`}
                        </div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </motion.div>
      )}
      {!failing && restored && (
        <motion.div key="ok" initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-b border-sage bg-sage/25">
          <div className="mx-auto flex max-w-[1440px] items-center gap-2 px-5 py-2.5 text-tan-light">
            <ShieldCheck className="h-5 w-5 text-sage" /> Integrity restored. The backend re-checked every block and found no problems.
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Deliveries({ selected, onSelect }: { selected: string | null; onSelect: (s: string) => void }) {
  const [transit, setTransit] = useState(false);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const size = 7;
  useEffect(() => { const t = window.setTimeout(() => { setTerm(search.trim()); setPage(0); }, 350); return () => window.clearTimeout(t); }, [search]);
  const q = useQuery({
    queryKey: [...qk.packs, transit, term, page],
    queryFn: () => ledgerApi.packs({ include_in_transit: transit, search: term || undefined, limit: size, offset: page * size }),
    refetchInterval: 8000, refetchIntervalInBackground: false, placeholderData: keepPreviousData,
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / size)) : 1;
  return (
    <aside className="panel-coffee h-fit p-4 xl:sticky xl:top-[calc(var(--topbar-h)+16px)]">
      <h2 className="display text-[24px] text-tan">Previous completed deliveries</h2>
      <p className="mt-1 text-[13px] text-tan-light/80">Packs sold to a consumer, newest first. Choose one to load its blocks.</p>
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-coffee-light" />
        <input className="w-full rounded-lg border border-coffee-light bg-coffee-dark px-8 py-2 font-mono text-[13px] text-tan-light placeholder:font-sans placeholder:text-tan-light/50 focus:border-tan focus:outline-none"
          placeholder="Search Pack ID or batch" value={search} onChange={(e) => setSearch(e.target.value.toUpperCase())} aria-label="Search deliveries" />
      </div>
      <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px] text-tan-light">
        <input type="checkbox" className="accent-[#D5B893]" checked={transit} onChange={(e) => { setTransit(e.target.checked); setPage(0); }} />
        Include packs still in transit or in stock
      </label>
      <ErrorBox error={q.error} className="mt-2" />
      <ul className="mt-3 space-y-1.5">
        {!q.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 bg-coffee-light/40" />) : q.data?.items.length === 0 ? (
          <Empty title="No pack matches">Try another Pack ID.</Empty>
        ) : q.data?.items.map((d, i) => (
          <motion.li key={d.serial_no} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }}>
            <button onClick={() => onSelect(d.serial_no)}
              className={cn("w-full rounded-lg border px-3 py-2 text-left transition-colors", selected === d.serial_no ? "border-tan bg-coffee-dark" : "border-coffee-light/60 hover:border-tan/70 hover:bg-coffee-dark/60")}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-bold text-tan">{d.serial_no}</span>
                <span className={cn("text-[11px] font-bold", d.ledger_integrity_status === "VALID" ? "text-[#b5c7b0]" : "text-[#f0a7ab]")}>
                  {d.ledger_integrity_status === "VALID" ? d.ledger_sync_status.replace("_", " ").toLowerCase() : "integrity failed"}
                </span>
              </div>
              <div className="truncate text-[12.5px] text-tan-light">{d.medicine.brand_name} ({d.medicine.generic_name})</div>
              <div className="truncate text-[11.5px] text-tan-light/70">{d.final_recorded_stage_label}, {fmtDate(d.last_event_time)}</div>
            </button>
          </motion.li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between text-[12.5px] text-tan-light/80">
        <span>{q.data ? `${num(q.data.total)} packs` : ""}</span>
        <div className="flex items-center gap-1">
          <button className="rounded p-1 hover:bg-coffee-dark disabled:opacity-40" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span>{page + 1} / {num(pages)}</span>
          <button className="rounded p-1 hover:bg-coffee-dark disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </aside>
  );
}

const TYPES: BlockType[] = ["LOT_RECEIPT", "PRODUCTION", "DISPATCH", "RECEIPT", "SALE", "RECALL"];

function Explorer({ onOpen, affected }: { onOpen: (i: number) => void; affected: Set<number> }) {
  const [type, setType] = useState("");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const [find, setFind] = useState("");
  const [status, setStatus] = useState("");
  const [jump, setJump] = useState("");
  const size = 15;
  const q = useQuery({
    queryKey: [...qk.blocks, type, order, page],
    queryFn: () => ledgerApi.blocks({ page, page_size: size, block_type: type || undefined, order }),
    refetchInterval: 6000, refetchIntervalInBackground: false, placeholderData: keepPreviousData,
  });
  const f = find.trim().toLowerCase();
  const rows = (q.data?.items ?? []).filter((b) => {
    const bad = !b.block_hash_valid || affected.has(b.block_index);
    if (status === "failed" && !bad) return false;
    if (status === "valid" && bad) return false;
    return !f || b.ref_key.toLowerCase().includes(f) || b.block_hash.includes(f) || b.prev_block_hash.includes(f);
  });
  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="display text-[30px] text-tan">Complete ledger explorer</h2>
          <p className="text-[13px] text-slate-light">{q.data ? `${num(q.data.total_blocks)} blocks across the whole ledger.` : "Loading blocks."}</p>
        </div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (/^\d+$/.test(jump)) onOpen(Number(jump)); }}>
          <div>
            <label className="field-label" htmlFor="jump">Open block number</label>
            <input id="jump" inputMode="numeric" className="input-dark h-10 w-[150px] font-mono" value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, ""))} placeholder="4962" />
          </div>
          <Button type="submit" variant="outline" disabled={!jump}>Open</Button>
        </form>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div><label className="field-label">Block type</label>
          <Select value={type} onValueChange={(v) => { setType(v); setPage(1); }} placeholder="All types" options={TYPES.map((t) => ({ value: t, label: BLOCK_LABEL[t] }))} /></div>
        <div><label className="field-label">Order</label>
          <Select value={order} onValueChange={(v) => { setOrder(v as "asc" | "desc"); setPage(1); }} options={[{ value: "desc", label: "Newest first" }, { value: "asc", label: "Oldest first" }]} /></div>
        <div><label className="field-label">Status on this page</label>
          <Select value={status} onValueChange={setStatus} placeholder="Any status" options={[{ value: "valid", label: "Hash verified" }, { value: "failed", label: "Integrity failed" }]} /></div>
        <div><label className="field-label" htmlFor="find">Search this page</label>
          <input id="find" className="input-dark h-10 font-mono text-[13px]" placeholder="ref key or hash" value={find} onChange={(e) => setFind(e.target.value)} /></div>
      </div>
      <ErrorBox error={q.error} className="mt-3" />
      <div className="mt-3 overflow-x-auto rounded-xl2 border border-cadet-light">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead className="bg-cadet-deep text-left text-slate-light">
            <tr><th className="px-3 py-2.5">Block</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Reference</th><th className="px-3 py-2.5">Sealed</th><th className="px-3 py-2.5">Hash</th><th className="px-3 py-2.5">Previous</th><th className="px-3 py-2.5 text-right">Records</th><th className="px-3 py-2.5">Status</th></tr>
          </thead>
          <tbody>
            {q.isLoading ? (
              <tr><td colSpan={8} className="p-3"><Skeleton className="h-60" /></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8}><Empty title="No block on this page matches">Clear the search or change the filters.</Empty></td></tr>
            ) : rows.map((b, i) => {
              const bad = !b.block_hash_valid || affected.has(b.block_index);
              return (
                <motion.tr key={b.block_index} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}
                  onClick={() => onOpen(b.block_index)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(b.block_index)}
                  className={cn("cursor-pointer border-t border-cadet-light/60 hover:bg-cadet-light/30", bad && "border-l-4 border-l-brick bg-mortuum/20")}>
                  <td className="px-3 py-2 font-mono text-tan">#{b.block_index}</td>
                  <td className="px-3 py-2">{BLOCK_LABEL[b.block_type]}</td>
                  <td className="px-3 py-2 font-mono text-[12px]">{b.ref_key}</td>
                  <td className="px-3 py-2 text-slate-light">{fmtTime(b.timestamp)}</td>
                  <td className="px-3 py-2"><Hash value={b.block_hash} n={8} /></td>
                  <td className="px-3 py-2"><Hash value={b.prev_block_hash} n={8} /></td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.items_count}</td>
                  <td className="px-3 py-2"><StatusBadge status={bad ? "INTEGRITY_FAILED" : "SEALED"} /></td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {q.data && (
        <div className="mt-3 flex items-center justify-end gap-2 text-[13px] text-slate-light">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /> Previous</Button>
          <span>Page {num(page)} of {num(q.data.total_pages)}</span>
          <Button size="sm" variant="ghost" disabled={page >= q.data.total_pages} onClick={() => setPage(page + 1)}>Next <ChevronRight className="h-4 w-4" /></Button>
        </div>
      )}
    </section>
  );
}
