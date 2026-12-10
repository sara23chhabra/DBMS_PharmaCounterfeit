import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { ledgerApi } from "@/api/ledger";
import type { LedgerBlock } from "@/api/types";
import { WireCube } from "@/components/WireCube";
import { Button } from "@/components/ui/button";
import { ErrorBox, Hash, Skeleton, StatusBadge } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { cn, fmtTime } from "@/lib/utils";
import { BLOCK_LABEL } from "./Chain";

/** Stored and recomputed hash, character by character; differing characters in brick. */
function HashCompare({ stored, recomputed }: { stored: string; recomputed: string }) {
  const row = (label: string, v: string, other: string) => (
    <div>
      <div className="mb-1 text-[12px] text-slate-light">{label}</div>
      <div className="flex flex-wrap font-mono text-[12.5px] leading-5">
        {v.split("").map((ch, i) => (
          <span key={i} className={cn("w-[8.4px] text-center", ch !== other[i] ? "rounded-sm bg-brick text-parchment" : "text-slate-mist")}>{ch}</span>
        ))}
      </div>
    </div>
  );
  return (
    <div className="space-y-2 rounded-lg border border-cadet-light bg-cadet-deep/70 p-3">
      {row("Stored block_hash", stored, recomputed)}
      {row("Recomputed now", recomputed, stored)}
    </div>
  );
}

export function BlockDrawer({ index, onClose, packBlock, affected }: {
  index: number | null; onClose: () => void; packBlock?: LedgerBlock; affected: Set<number>;
}) {
  const last = useRef(index);
  if (index !== null) last.current = index;
  const idx = index ?? last.current;
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ["ledger", "block", idx, offset], enabled: idx !== null, queryFn: () => ledgerApi.block(idx!, 25, offset), refetchInterval: 5000, refetchIntervalInBackground: false });
  const b = q.data;
  const failed = !!b && (b.block_hash_valid === false || b.integrity_status === "INTEGRITY_FAILED" || affected.has(b.block_index));
  const linkOk = b?.prev_block_context?.prev_link_valid !== false;
  const data = b?.context?.data ?? {};
  return (
    <Sheet open={index !== null} onOpenChange={(v) => { if (!v) { onClose(); setOffset(0); } }} width={560}
      title={b ? `Block #${b.block_index}: ${BLOCK_LABEL[b.block_type] ?? b.block_type}` : `Block #${idx ?? ""}`}
      subtitle={b ? <>Sealed {fmtTime(b.timestamp)}. Reference <span className="font-mono">{b.ref_key}</span></> : undefined}>
      {q.isLoading ? <Skeleton className="h-72" /> : q.error ? <ErrorBox error={q.error} /> : b && (
        <div className="space-y-5">
          <div className="flex items-center gap-4">
            <WireCube state={failed ? "INTEGRITY_FAILED" : "SEALED"} seed={b.block_hash} size={96} />
            <div className="space-y-1.5">
              <StatusBadge status={failed ? "INTEGRITY_FAILED" : "SEALED"} />
              <dl className="kv">
                <dt>block_index</dt><dd className="font-mono">{b.block_index}</dd>
                <dt>block_type</dt><dd className="font-mono">{b.block_type}</dd>
                <dt>ref_key</dt><dd className="font-mono">{b.ref_key}</dd>
                <dt>timestamp</dt><dd>{fmtTime(b.timestamp)}</dd>
              </dl>
            </div>
          </div>
          {failed && <div className="rounded-lg border border-brick bg-mortuum/40 px-3 py-2 text-[13px] text-parchment">What is stored in this block no longer matches what was sealed.</div>}

          <section>
            <h3 className="mb-2 font-bold text-tan-light">Hashes</h3>
            {b.recomputed_block_hash ? <HashCompare stored={b.block_hash} recomputed={b.recomputed_block_hash} /> : <Hash value={b.block_hash} full />}
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-cadet-light bg-cadet-deep/60 px-3 py-2">
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 14 }}
                className={cn("grid h-7 w-7 place-items-center rounded-full", linkOk ? "bg-sage text-ink" : "bg-brick text-parchment")}>
                {linkOk ? <Check className="h-4 w-4" strokeWidth={3} /> : <X className="h-4 w-4" strokeWidth={3} />}
              </motion.span>
              <div className="min-w-0 text-[13px]">
                <div className="text-tan-light">Link to block #{b.prev_block_context?.prev_block_index ?? "none"} {linkOk ? "matches" : "is broken"}</div>
                <div className="flex flex-wrap items-center gap-1 text-slate-light">prev_block_hash <Hash value={b.prev_block_hash} n={10} /></div>
              </div>
            </div>
          </section>

          {Object.keys(data).length > 0 && (
            <section>
              <h3 className="mb-2 font-bold text-tan-light">What this block records</h3>
              <dl className="kv rounded-lg border border-cadet-light bg-cadet-deep/60 p-3">
                {Object.entries(data).map(([k, v]) => (<div key={k} className="contents"><dt>{k.replace(/_/g, " ")}</dt><dd className="break-words">{String(v)}</dd></div>))}
              </dl>
            </section>
          )}

          {packBlock?.relevant_items && (
            <section>
              <h3 className="mb-1 font-bold text-tan-light">Records for this pack ({packBlock.relevant_items_count ?? packBlock.relevant_items.length} of {packBlock.total_items_count ?? b.items_count})</h3>
              {(packBlock.total_items_count ?? 0) > (packBlock.relevant_items_count ?? 0) && (
                <p className="mb-2 text-[12.5px] text-slate-light">Packs moved together share one block, so it also holds records for other packs.</p>
              )}
              <ItemTable items={packBlock.relevant_items} />
            </section>
          )}

          <section>
            <h3 className="mb-1 font-bold text-tan-light">All records in the block ({b.items_count})</h3>
            <ItemTable items={b.items} />
            {b.items_count > 25 && (
              <div className="mt-2 flex items-center justify-between text-[12.5px] text-slate-light">
                <span>{offset + 1} to {Math.min(offset + 25, b.items_count)} of {b.items_count}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</Button>
                  <Button size="sm" variant="ghost" disabled={offset + 25 >= b.items_count} onClick={() => setOffset(offset + 25)}>Next</Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </Sheet>
  );
}

function ItemTable({ items }: { items: { kind: string; id: number; hash: string; serial_no?: string; event_type?: string }[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-cadet-light">
      <table className="w-full text-[12.5px]">
        <thead className="bg-cadet-deep text-left text-slate-light"><tr><th className="px-2.5 py-1.5">Kind</th><th className="px-2.5 py-1.5">Record</th><th className="px-2.5 py-1.5">Event</th><th className="px-2.5 py-1.5">Hash</th></tr></thead>
        <tbody>
          {items.map((it) => (
            <tr key={`${it.kind}${it.id}`} className="border-t border-cadet-light/60">
              <td className="px-2.5 py-1">{it.kind}</td>
              <td className="px-2.5 py-1 font-mono text-tan-light">{it.serial_no ?? it.id}</td>
              <td className="px-2.5 py-1">{it.event_type?.toLowerCase() ?? ""}</td>
              <td className="px-2.5 py-1"><Hash value={it.hash} n={6} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
