import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { AlertOctagon, BadgeCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { graphApi } from "@/api/graph";
import { opsApi } from "@/api/operations";
import { qk } from "@/api/queries";
import type { NetworkGraph, RecallResponse, SellResponse } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Button } from "@/components/ui/button";
import { Empty, ErrorBox, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/sheet";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { fmtDate, plural } from "@/lib/utils";
import { Note, SectionTitle, SerialPicker, ShipmentReceiver, useOp } from "./common";

/* ---------------- distributor (p_11): receive, then send on to its pharmacies ---------------- */
export function DistributorWorkspace({ participantId }: { participantId: number | null }) {
  const [tab, setTab] = useState("incoming");
  return (
    <Tabs id="dist" value={tab} onValueChange={setTab} items={[{ value: "incoming", label: "Incoming" }, { value: "send", label: "Send to pharmacy" }]}>
      <TabPanel value="incoming">
        <ShipmentReceiver list={opsApi.distributorIncoming} receive={opsApi.distributorReceive} toId={participantId}
          emptyText="No shipment from a manufacturer is waiting. Dispatch one from the manufacturer workspace." />
      </TabPanel>
      <TabPanel value="send"><DistributorDispatch participantId={participantId} /></TabPanel>
    </Tabs>
  );
}

function DistributorDispatch({ participantId }: { participantId: number | null }) {
  const ref = useQuery({ queryKey: [...qk.ops, "d-reference"], queryFn: opsApi.distributorReference });
  const stock = useQuery({ queryKey: [...qk.ops, "d-own-stock"], queryFn: () => opsApi.distributorStock(200), refetchInterval: 4000, refetchIntervalInBackground: false });
  const retailers = useMemo(() => [...(ref.data?.linked_retailers ?? [])].sort((a, b) => Number(b.participant_id === 23) - Number(a.participant_id === 23) || a.name.localeCompare(b.name)), [ref.data]);
  const [to, setTo] = useState("");
  const toId = to || retailers[0]?.participant_id?.toString() || "";
  const items = stock.data?.items ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const op = useOp((v: { to: number; serials: string[] }) => opsApi.distributorDispatch({ to_participant_id: v.to, serials: v.serials }), {
    success: (r) => `Shipment #${r.shipment_id}: ${plural(r.dispatched_count, "pack")} sent to the pharmacy`,
    bounce: (r) => [participantId, r.to_participant],
  });
  if (ref.isLoading) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-3">
      <Note>You can send only your own in-stock packs, and only to pharmacies you have a trading link with. MySQL checks both.</Note>
      <div>
        <label className="field-label">To pharmacy</label>
        <Select value={toId} onValueChange={setTo} options={retailers.map((r) => ({ value: String(r.participant_id), label: r.name, hint: r.city ?? undefined }))}
          placeholder={retailers.length ? undefined : "No linked pharmacy"} />
      </div>
      <ErrorBox error={ref.error || stock.error || op.error} />
      {stock.isLoading ? <Skeleton className="h-32" /> : items.length === 0 ? (
        <Empty title="Nothing in stock">Receive a shipment from a manufacturer first.</Empty>
      ) : (
        <SerialPicker serials={items.map((i) => i.serial_no)} picked={picked} setPicked={setPicked}
          meta={(s) => { const it = items.find((i) => i.serial_no === s); return it ? `${it.brand_name}, ${it.batch_no}` : null; }} />
      )}
      {op.data && <Note tone="ok">Shipment #{op.data.shipment_id} dispatched. The pharmacy confirms receipt in its own workspace.</Note>}
      <Button className="w-full" disabled={!picked.length || !toId} busy={op.isPending}
        onClick={() => op.mutate({ to: Number(toId), serials: picked }, { onSuccess: () => setPicked([]) })}>
        Dispatch {picked.length ? plural(picked.length, "pack") : "to pharmacy"}
      </Button>
    </div>
  );
}

/* ---------------- retailer (p_23): receive, stock, sell ---------------- */
export function RetailerWorkspace({ participantId }: { participantId: number | null }) {
  const [tab, setTab] = useState("incoming");
  return (
    <Tabs id="ret" value={tab} onValueChange={setTab} items={[{ value: "incoming", label: "Incoming" }, { value: "stock", label: "Stock and sales" }]}>
      <TabPanel value="incoming">
        <ShipmentReceiver list={opsApi.retailerIncoming} receive={opsApi.retailerReceive} toId={participantId}
          emptyText="No shipment from a distributor is waiting. The Operations Desk sends them." />
      </TabPanel>
      <TabPanel value="stock"><Sell participantId={participantId} /></TabPanel>
    </Tabs>
  );
}

function Sell({ participantId }: { participantId: number | null }) {
  const q = useQuery({ queryKey: [...qk.ops, "r-stock"], queryFn: () => opsApi.retailerStock(300), refetchInterval: 4000, refetchIntervalInBackground: false });
  const [serial, setSerial] = useState("");
  const [last, setLast] = useState<SellResponse | null>(null);
  const op = useOp((s: string) => opsApi.sell(s), {
    success: (r) => (r.sold ? `Pack ${r.serial_no} sold` : `Sale of ${r.serial_no} refused`),
    bounce: (r) => (r.sold ? [participantId, "p_103"] : [participantId]),
    refused: (r) => (r.sold ? null : `${r.result}: this Pack ID was already sold. An anomaly flag was raised.`),
  });
  const sell = (s: string) => op.mutate(s.trim().toUpperCase(), { onSuccess: (r) => { setLast(r); setSerial(""); } });
  const valid = /^[A-Z0-9]{4,20}$/.test(serial.trim().toUpperCase());
  // Newest batches first, so the packs that just arrived are at the top
  const items = useMemo(() => [...(q.data?.items ?? [])].sort((a, b) => (b.mfg_date ?? "").localeCompare(a.mfg_date ?? "")), [q.data]);
  return (
    <div className="space-y-3">
      <AnimatePresence mode="wait">
        {last && last.sold && (
          <motion.div key={`ok${last.serial_no}`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            className="flex items-center gap-3 rounded-xl border border-sage bg-sage/15 p-3">
            <motion.div initial={{ scale: 2, rotate: -25, opacity: 0 }} animate={{ scale: 1, rotate: -8, opacity: 1 }} transition={{ type: "spring", stiffness: 300, damping: 15 }}
              className="display rounded border-[3px] border-double border-sage px-2 text-xl text-[#b5c7b0]">Sold</motion.div>
            <div className="text-sm text-tan-light">Pack <span className="font-mono">{last.serial_no}</span> handed to the consumer.</div>
          </motion.div>
        )}
        {last && !last.sold && (
          <motion.div key={`bad${last.serial_no}`} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: [0, -6, 6, -4, 0] }} exit={{ opacity: 0 }}
            className="relative overflow-hidden rounded-xl border-2 border-brick bg-mortuum p-4 text-parchment">
            <Pattern variant="B" className="inset-0" opacity={0.25} drift={4} />
            <div className="relative flex gap-3">
              <AlertOctagon className="h-7 w-7 shrink-0" />
              <div>
                <div className="display text-xl">Counterfeit clone alert</div>
                <p className="mt-1 text-[13px]">Pack <span className="font-mono">{last.serial_no}</span> was already sold once. A second sale of the same Pack ID means a copy is in circulation. The sale was refused and an anomaly flag was raised ({last.result}).</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div>
        <label className="field-label" htmlFor="sell">Sell by Pack ID</label>
        <div className="flex gap-2">
          <input id="sell" className="input-dark font-mono" placeholder="Pack ID" value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} />
          <Button disabled={!valid} busy={op.isPending && op.variables === serial.trim().toUpperCase()} onClick={() => sell(serial)}>Sell pack</Button>
        </div>
        <p className="mt-1 text-[12px] text-slate-light">Try an ID that was already sold to see the clone alert.</p>
      </div>
      <ErrorBox error={q.error || op.error} />
      <SectionTitle aside={`${q.data?.count ?? 0} in stock`}>On the shelf</SectionTitle>
      {q.isLoading ? <Skeleton className="h-40" /> : items.length === 0 ? <Empty title="The shelf is empty">Receive a shipment first.</Empty> : (
        <ul className="max-h-[46vh] space-y-1 overflow-y-auto">
          {items.map((s) => (
            <li key={s.serial_no} className="flex items-center gap-2 rounded-lg border border-cadet-light bg-cadet-deep/50 px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[12.5px] text-tan-light">{s.serial_no}</div>
                <div className="truncate text-[11.5px] text-slate-light">{s.brand_name} {s.strength}, batch {s.batch_no}, expires {fmtDate(s.expiry_date)}</div>
              </div>
              <Button size="sm" variant="secondary" busy={op.isPending && op.variables === s.serial_no} onClick={() => sell(s.serial_no)}>Sell</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- operations desk (app) and admin ---------------- */
export function DeskWorkspace({ graph }: { graph?: NetworkGraph }) {
  const [tab, setTab] = useState("approve");
  return (
    <Tabs id="desk" value={tab} onValueChange={setTab}
      items={[{ value: "approve", label: "Approve batches" }, { value: "dispatch", label: "Distributor to pharmacy" }, { value: "recall", label: "Recall" }]}>
      <TabPanel value="approve"><Approve /></TabPanel>
      <TabPanel value="dispatch"><DeskDispatch graph={graph} /></TabPanel>
      <TabPanel value="recall"><Recall /></TabPanel>
    </Tabs>
  );
}

function Approve() {
  const q = useQuery({ queryKey: [...qk.ops, "pending"], queryFn: opsApi.pendingBatches, refetchInterval: 4000, refetchIntervalInBackground: false });
  const [approved, setApproved] = useState<Record<number, boolean>>({});
  const op = useOp((id: number) => opsApi.approve(id), { success: (r) => `Batch ${r.batch_id} approved`, bounce: () => [] });
  // Keep approved rows on screen for a moment so the chip can morph to APPROVED
  const [kept, setKept] = useState<NonNullable<typeof q.data>["items"]>([]);
  const items = [...(q.data?.items ?? []), ...kept.filter((k) => !(q.data?.items ?? []).some((i) => i.batch_id === k.batch_id))];
  if (q.isLoading) return <Skeleton className="h-32" />;
  return (
    <div className="space-y-2">
      <ErrorBox error={q.error || op.error} />
      {items.length === 0 ? <Empty icon={<BadgeCheck className="h-8 w-8 text-slate" />} title="No batch is waiting">New batches from the manufacturer appear here as PENDING.</Empty> : (
        <ul className="space-y-2">
          {items.map((b) => {
            const done = approved[b.batch_id];
            return (
              <motion.li layout key={b.batch_id} className="flex items-center gap-3 rounded-lg border border-cadet-light bg-cadet-deep/50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-semibold text-tan-light">{b.batch_no}</div>
                  <div className="text-[12px] text-slate-light">{b.brand_name} {b.strength}, {b.quantity} packs{b.manufacturer_name ? `, ${b.manufacturer_name}` : ""}</div>
                </div>
                <motion.span layout animate={{ backgroundColor: done ? "rgba(126,148,121,0.25)" : "rgba(184,138,78,0.2)", color: done ? "#b5c7b0" : "#B88A4E" }}
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span key={done ? "a" : "p"} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="inline-block">
                      {done ? "APPROVED" : "PENDING"}
                    </motion.span>
                  </AnimatePresence>
                </motion.span>
                {!done && <Button size="sm" busy={op.isPending && op.variables === b.batch_id}
                  onClick={() => op.mutate(b.batch_id, { onSuccess: () => { setApproved((a) => ({ ...a, [b.batch_id]: true })); setKept((k) => [...k, b]); window.setTimeout(() => setKept((k) => k.filter((x) => x.batch_id !== b.batch_id)), 5000); } })}>
                  Approve
                </Button>}
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DeskDispatch({ graph }: { graph?: NetworkGraph }) {
  const distributors = (graph?.nodes ?? []).filter((n) => n.participant_type === "DISTRIBUTOR").sort((a, b) => Number(b.has_workspace) - Number(a.has_workspace) || a.label.localeCompare(b.label));
  const [from, setFrom] = useState("");
  const fromId = from || (distributors.find((d) => d.participant_id === 11) ?? distributors[0])?.participant_id?.toString() || "";
  const retailers = useMemo(() => {
    if (!graph || !fromId) return [];
    const ids = new Set(graph.edges.filter((e) => e.stage === "D_R" && e.from_participant === Number(fromId)).map((e) => e.to_participant));
    return graph.nodes.filter((n) => ids.has(n.participant_id)).sort((a, b) => Number(b.has_workspace) - Number(a.has_workspace) || a.label.localeCompare(b.label));
  }, [graph, fromId]);
  const [to, setTo] = useState("");
  const toId = (to && retailers.some((r) => String(r.participant_id) === to) ? to : "") || (retailers.find((r) => r.participant_id === 23) ?? retailers[0])?.participant_id?.toString() || "";
  const stock = useQuery({
    queryKey: [...qk.ops, "d-stock", fromId], enabled: !!fromId,
    queryFn: () => graphApi.packSummary({ current_owner: Number(fromId), status: "IN_STOCK", limit: 200 }),
  });
  // Newest batch first, so the packs that just arrived are at the top
  const items = useMemo(() => [...(stock.data?.items ?? [])].sort((a, b) => b.batch_id - a.batch_id), [stock.data]);
  const [picked, setPicked] = useState<string[]>([]);
  const op = useOp((v: { from: number; to: number; serials: string[] }) => opsApi.deskDispatch({ from_participant_id: v.from, to_participant_id: v.to, serials: v.serials }), {
    success: (r) => `Shipment #${r.shipment_id}: ${plural(r.dispatched_count, "pack")} sent to the pharmacy`,
    bounce: (r) => [r.from_participant, r.to_participant],
  });
  return (
    <div className="space-y-3">
      <Note>Distributors normally send their own packs from their workspace. The desk can also dispatch from any distributor's stock, as a backup.</Note>
      <div>
        <label className="field-label">From distributor</label>
        <Select value={fromId} onValueChange={(v) => { setFrom(v); setTo(""); setPicked([]); }}
          options={distributors.map((d) => ({ value: String(d.participant_id), label: d.label, hint: `${d.metrics.packs_in_stock} in stock` }))} />
      </div>
      <div>
        <label className="field-label">To pharmacy</label>
        <Select value={toId} onValueChange={setTo} options={retailers.map((r) => ({ value: String(r.participant_id), label: r.label, hint: r.city ?? undefined }))}
          placeholder={retailers.length ? undefined : "This distributor has no linked pharmacy"} />
      </div>
      <ErrorBox error={stock.error || op.error} />
      {stock.isLoading ? <Skeleton className="h-32" /> : (
        <SerialPicker serials={items.map((i) => i.serial_no)} picked={picked} setPicked={setPicked}
          meta={(s) => { const it = items.find((i) => i.serial_no === s); return it ? `${it.brand_name}, ${it.batch_no}` : null; }} />
      )}
      {op.data && <Note tone="ok">Shipment #{op.data.shipment_id} dispatched. The pharmacy confirms receipt in its own workspace.</Note>}
      <Button className="w-full" disabled={!picked.length || !toId} busy={op.isPending}
        onClick={() => op.mutate({ from: Number(fromId), to: Number(toId), serials: picked }, { onSuccess: () => setPicked([]) })}>
        Dispatch {picked.length ? plural(picked.length, "pack") : "to pharmacy"}
      </Button>
    </div>
  );
}

function Recall() {
  const q = useQuery({ queryKey: [...qk.ops, "approved-batches"], queryFn: () => graphApi.batches({ qc_status: "APPROVED" }) });
  const [batch, setBatch] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<RecallResponse | null>(null);
  const op = useOp((id: number) => opsApi.recall(id), { success: (r) => `Batch ${r.batch_id} recalled`, bounce: (r) => r.affected_participants.map((a) => a.participant_id as number) });
  const items = [...(q.data?.items ?? [])].sort((a, b) => b.batch_id - a.batch_id);
  const chosen = items.find((b) => String(b.batch_id) === batch);
  if (q.isLoading) return <Skeleton className="h-32" />;
  return (
    <div className="space-y-3">
      <Note tone="warn">A recall marks the batch RECALLED and lists every participant still holding its packs. It cannot be undone from here.</Note>
      <ErrorBox error={q.error || op.error} />
      <div>
        <label className="field-label">Approved batch</label>
        <Select value={batch} onValueChange={setBatch} placeholder="Choose a batch"
          options={items.map((b) => ({ value: String(b.batch_id), label: `${b.batch_no}, ${b.brand_name}`, hint: b.manufacturer_name }))} />
      </div>
      <Button variant="danger" className="w-full" disabled={!batch} onClick={() => setConfirm(true)}>Recall batch</Button>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Recall this batch?" confirmLabel="Recall batch" busy={op.isPending}
        onConfirm={() => op.mutate(Number(batch), { onSuccess: (r) => { setResult(r); setConfirm(false); setBatch(""); } })}>
        Batch <b className="font-mono">{chosen?.batch_no}</b> ({chosen?.brand_name}) will be marked RECALLED for every holder.
      </ConfirmDialog>
      {result && (
        <div className="rounded-xl border border-brick bg-mortuum/30 p-3">
          <div className="font-bold text-parchment">Batch {result.batch_id} recalled</div>
          {result.affected_participants.length === 0 ? <p className="mt-1 text-[13px] text-slate-mist">No one is holding packs from this batch.</p> : (
            <table className="mt-2 w-full text-[12.5px]">
              <thead className="text-left text-slate-light"><tr>{Object.keys(result.affected_participants[0]).map((k) => <th key={k} className="py-1 pr-2 font-semibold">{k.replace(/_/g, " ")}</th>)}</tr></thead>
              <tbody>{result.affected_participants.map((a, i) => <tr key={i} className="border-t border-brick/40">{Object.values(a).map((v, j) => <td key={j} className="py-1 pr-2">{String(v)}</td>)}</tr>)}</tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
