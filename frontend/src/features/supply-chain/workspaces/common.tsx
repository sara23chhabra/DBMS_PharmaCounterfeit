import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, PackageCheck, PackageX, Truck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { qk, useRefreshAll } from "@/api/queries";
import type { IncomingShipment, Paged, ReceiveResponse, ReceiptSummary } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Empty, ErrorBox, Skeleton } from "@/components/ui/misc";
import { useUi } from "@/store/ui";
import { cn, fmtTime } from "@/lib/utils";

/**
 * Runs one backend operation: busy state, a toast with the result, an
 * immediate refetch of the graph, ledger and integrity, and a bounce on the
 * graph nodes involved.
 */
export function useOp<TVars, TRes>(
  fn: (v: TVars) => Promise<TRes>,
  opts: { success: (r: TRes, v: TVars) => string; bounce?: (r: TRes, v: TVars) => (number | string | null | undefined)[]; refused?: (r: TRes) => string | null },
) {
  const refresh = useRefreshAll();
  const bounce = useUi((s) => s.bounce);
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      const refused = opts.refused?.(r);
      if (refused) toast.error(opts.success(r, v), { description: refused });
      else toast.success(opts.success(r, v), { description: "Recorded in MySQL. The ledger seals it in the background." });
      if (opts.bounce) bounce(opts.bounce(r, v));
      refresh();
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.code : "Operation failed", { description: e instanceof Error ? e.message : String(e) });
    },
  });
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "ok" }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2 text-[13px]",
      tone === "warn" ? "border-ochre bg-ochre/10 text-tan-light" : tone === "ok" ? "border-sage bg-sage/15 text-tan-light" : "border-cadet-light bg-cadet-deep/60 text-slate-mist")}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h3 className="text-[14px] font-bold text-tan-light">{children}</h3>
      {aside && <div className="text-[12px] text-slate-light">{aside}</div>}
    </div>
  );
}

/** A tickable list of serials with a tick-all toggle. */
export function SerialPicker({
  serials, picked, setPicked, meta, max = 400,
}: { serials: string[]; picked: string[]; setPicked: (v: string[]) => void; meta?: (s: string) => ReactNode; max?: number }) {
  const all = picked.length === serials.length && serials.length > 0;
  const shown = serials.slice(0, max);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
        <span className="text-slate-light">{picked.length} of {serials.length} selected</span>
        {serials.length > 0 && (
          <button type="button" className="font-semibold text-tan hover:underline" onClick={() => setPicked(all ? [] : serials)}>
            {all ? "Clear all" : `Tick all ${serials.length}`}
          </button>
        )}
      </div>
      <ul className="max-h-[220px] overflow-y-auto rounded-lg border border-cadet-light bg-cadet-deep/60 p-1">
        {shown.map((s) => {
          const on = picked.includes(s);
          return (
            <li key={s}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1 hover:bg-cadet-light/40">
                <input type="checkbox" className="sr-only" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== s) : [...picked, s])} />
                <motion.span animate={{ backgroundColor: on ? "#D5B893" : "rgba(0,0,0,0)", borderColor: on ? "#D5B893" : "#617891" }}
                  className="grid h-4 w-4 shrink-0 place-items-center rounded border">
                  <AnimatePresence>{on && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}><Check className="h-3 w-3 text-cadet" strokeWidth={3} /></motion.span>}</AnimatePresence>
                </motion.span>
                <span className="font-mono text-[12.5px] text-tan-light">{s}</span>
                {meta && <span className="ml-auto truncate text-[11.5px] text-slate-light">{meta(s)}</span>}
              </label>
            </li>
          );
        })}
        {serials.length > max && <li className="px-2 py-1 text-[12px] text-slate-light">Showing the first {max}.</li>}
      </ul>
    </div>
  );
}

export function ReceiptResult({ r }: { r: ReceiptSummary }) {
  const partial = r.status === "PARTIAL";
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className={cn("rounded-xl border p-3", partial ? "border-ochre bg-ochre/10" : "border-sage bg-sage/15")}>
      <div className="flex items-center gap-2 font-bold text-tan-light">
        {partial ? <PackageX className="h-5 w-5 text-ochre" /> : <PackageCheck className="h-5 w-5 text-sage" />}
        Shipment #{r.shipment_id}: {r.status}
      </div>
      <dl className="kv mt-2 text-[13px]">
        <dt>Received</dt><dd>{r.received}</dd>
        <dt>Missing</dt><dd>{r.missing}</dd>
        <dt>Unknown Pack IDs</dt><dd>{r.unknown_serials}</dd>
        <dt>Not on the list</dt><dd>{r.extra_serials}</dd>
      </dl>
      {partial && <p className="mt-2 text-[12.5px] text-tan-light">Each problem was saved as an anomaly flag; it shows as a red marker on this link in the graph.</p>}
    </motion.div>
  );
}

/**
 * Incoming shipments for a distributor or retailer: pick one, check off each
 * serial that physically arrived, confirm. Unticked serials count as missing.
 */
export function ShipmentReceiver({
  list, receive, emptyText, toId,
}: {
  list: () => Promise<Paged<IncomingShipment>>;
  receive: (id: number, serials: string[]) => Promise<ReceiveResponse>;
  emptyText: string;
  toId?: number | null;
}) {
  const q = useQuery({ queryKey: [...qk.ops, "incoming", toId], queryFn: list, refetchInterval: 4000, refetchIntervalInBackground: false });
  const [openId, setOpenId] = useState<number | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [last, setLast] = useState<ReceiptSummary | null>(null);
  const items = q.data?.items ?? [];
  const open = items.find((s) => s.shipment_id === openId) ?? null;
  const serials = open?.items?.map((i) => i.serial_no) ?? [];
  useEffect(() => { setChecked(serials); setExtra(""); /* new shipment: everything ticked */ }, [openId, serials.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const op = useOp(
    (v: { id: number; serials: string[] }) => receive(v.id, v.serials),
    { success: (r) => `Shipment #${r.receipt.shipment_id} ${r.receipt.status.toLowerCase()}`, bounce: () => [toId, open?.from_participant] },
  );
  const extras = extra.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);

  if (q.isLoading) return <Skeleton className="h-32" />;
  return (
    <div className="space-y-3">
      <ErrorBox error={q.error} />
      {last && <ReceiptResult r={last} />}
      {items.length === 0 ? (
        <Empty icon={<Truck className="h-8 w-8 text-slate" />} title="Nothing on the way">{emptyText}</Empty>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => (
            <li key={s.shipment_id} className={cn("rounded-xl border bg-cadet-deep/50", openId === s.shipment_id ? "border-tan" : "border-cadet-light")}>
              <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left" onClick={() => setOpenId(openId === s.shipment_id ? null : s.shipment_id)}>
                <Truck className="h-5 w-5 shrink-0 text-tan" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-tan-light">Shipment #{s.shipment_id} from {s.sender_name}</div>
                  <div className="text-[12px] text-slate-light">{s.pack_count} packs, dispatched {fmtTime(s.ship_time)}</div>
                </div>
                <span className="rounded-full border border-ochre px-2 text-[11px] font-bold text-ochre">{s.status}</span>
              </button>
              <AnimatePresence initial={false}>
                {openId === s.shipment_id && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="space-y-3 border-t border-cadet-light p-3">
                      <p className="text-[12.5px] text-slate-light">Untick any pack that did not arrive. It will be recorded as missing.</p>
                      <SerialPicker serials={serials} picked={checked} setPicked={setChecked}
                        meta={(sn) => open?.items?.find((i) => i.serial_no === sn)?.brand_name} />
                      <div>
                        <label className="field-label" htmlFor="extra">Packs that arrived but are not on the list (optional)</label>
                        <input id="extra" className="input-dark font-mono text-[13px]" placeholder="Pack IDs, separated by spaces"
                          value={extra} onChange={(e) => setExtra(e.target.value)} />
                      </div>
                      <Button className="w-full" busy={op.isPending}
                        onClick={() => op.mutate({ id: s.shipment_id, serials: [...checked, ...extras] }, {
                          onSuccess: (r) => { setLast(r.receipt); setOpenId(null); },
                        })}>
                        Confirm receipt
                      </Button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
