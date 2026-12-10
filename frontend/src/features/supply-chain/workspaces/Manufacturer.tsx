import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useMemo, useState, type FormEvent } from "react";
import { opsApi } from "@/api/operations";
import { qk } from "@/api/queries";
import type { CreateBatchRequest, GeneratePacksResponse } from "@/api/types";
import { Sticker } from "@/components/stickers/Sticker";
import { Button } from "@/components/ui/button";
import { ErrorBox, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { cn, fmtDate, num, plural } from "@/lib/utils";
import { Note, SectionTitle, SerialPicker, useOp } from "./common";

const BATCH_RE = /^[A-Z0-9][A-Z0-9-]{2,29}$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function ManufacturerWorkspace({ participantId }: { participantId: number | null }) {
  const [tab, setTab] = useState("lots");
  return (
    <Tabs id="mfg" value={tab} onValueChange={setTab}
      items={[{ value: "lots", label: "Raw lots" }, { value: "create", label: "Create batch" }, { value: "packs", label: "Generate packs" }, { value: "dispatch", label: "Dispatch" }]}>
      <TabPanel value="lots"><Lots /></TabPanel>
      <TabPanel value="create"><CreateBatch onCreated={() => setTab("packs")} /></TabPanel>
      <TabPanel value="packs"><Packs onDispatch={() => setTab("dispatch")} /></TabPanel>
      <TabPanel value="dispatch"><Dispatch participantId={participantId} /></TabPanel>
    </Tabs>
  );
}

function Lots() {
  const q = useQuery({ queryKey: [...qk.ops, "materials"], queryFn: opsApi.materials });
  if (q.isLoading) return <Skeleton className="h-40" />;
  return (
    <div>
      <ErrorBox error={q.error} />
      <SectionTitle aside={`${q.data?.count ?? 0} lots`}>Raw material lots received</SectionTitle>
      <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-cadet-light">
        <table className="w-full text-[12.5px]">
          <thead className="sticky top-0 bg-cadet-deep text-left text-slate-light">
            <tr><th className="px-2.5 py-2">Lot</th><th className="px-2.5 py-2">Material</th><th className="px-2.5 py-2 text-right">kg</th><th className="px-2.5 py-2">COA</th></tr>
          </thead>
          <tbody>
            {q.data?.items.map((l) => (
              <tr key={l.lot_id} className="border-t border-cadet-light/60">
                <td className="px-2.5 py-1.5 font-mono text-tan-light">{l.lot_no}<div className="font-sans text-[11px] text-slate-light">{l.supplier_name}</div></td>
                <td className="px-2.5 py-1.5">{l.material_name}</td>
                <td className="px-2.5 py-1.5 text-right tabular-nums">{num(l.quantity_received_kg)}</td>
                <td className="px-2.5 py-1.5">{l.coa_verified ? <span className="text-sage">verified</span> : <span className="text-ochre">pending</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CreateBatch({ onCreated }: { onCreated: () => void }) {
  const ref = useQuery({ queryKey: [...qk.ops, "reference"], queryFn: opsApi.reference });
  const mats = useQuery({ queryKey: [...qk.ops, "materials"], queryFn: opsApi.materials });
  const today = new Date();
  const [drug, setDrug] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [mfg, setMfg] = useState(iso(today));
  const [exp, setExp] = useState(iso(new Date(today.getFullYear() + 2, today.getMonth(), today.getDate())));
  const [qty, setQty] = useState("5");
  const [lots, setLots] = useState<number[]>([]);
  const [touched, setTouched] = useState(false);
  const op = useOp((b: CreateBatchRequest) => opsApi.createBatch(b), {
    success: (r) => `Batch ${r.batch?.batch_no ?? r.batch_id} created as PENDING`,
  });
  const errors = {
    drug: !drug ? "Pick the medicine." : null,
    batchNo: !BATCH_RE.test(batchNo) ? "3 to 30 capital letters, digits or dashes, starting with a letter or digit." : null,
    mfg: !mfg ? "Enter the manufacturing date." : mfg > iso(today) ? "The manufacturing date cannot be in the future." : null,
    exp: !exp || exp <= mfg ? "Expiry must be after the manufacturing date." : null,
    qty: !/^\d+$/.test(qty) || Number(qty) < 1 || Number(qty) > 100000 ? "A whole number from 1 to 100000." : null,
    lots: lots.length === 0 ? "Tick at least one raw material lot." : null,
  };
  const ok = Object.values(errors).every((e) => !e);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!ok) return;
    op.mutate({ drug_id: Number(drug), batch_no: batchNo, mfg_date: mfg, expiry_date: exp, quantity: Number(qty), lot_ids: lots }, { onSuccess: () => { setBatchNo(""); setLots([]); setTouched(false); } });
  };
  const err = (k: keyof typeof errors) => touched && errors[k] ? <p className="mt-1 text-[12px] text-[#e5a3a7]">{errors[k]}</p> : null;
  if (ref.isLoading) return <Skeleton className="h-64" />;
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <ErrorBox error={ref.error} />
      <div>
        <label className="field-label" htmlFor="drug">Medicine</label>
        <Select id="drug" value={drug} onValueChange={setDrug} placeholder="Choose a medicine"
          options={(ref.data?.drugs ?? []).map((d) => ({ value: String(d.drug_id), label: `${d.brand_name} (${d.generic_name})`, hint: d.strength }))} />
        {err("drug")}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="field-label" htmlFor="bno">Batch number</label>
          <input id="bno" className="input-dark font-mono" placeholder="VL-DEMO-001" value={batchNo} onChange={(e) => setBatchNo(e.target.value.toUpperCase())} />
          {err("batchNo")}
        </div>
        <div><label className="field-label" htmlFor="mfg">Manufactured</label><input id="mfg" type="date" className="input-dark" value={mfg} max={iso(today)} onChange={(e) => setMfg(e.target.value)} />{err("mfg")}</div>
        <div><label className="field-label" htmlFor="exp">Expires</label><input id="exp" type="date" className="input-dark" value={exp} onChange={(e) => setExp(e.target.value)} />{err("exp")}</div>
        <div><label className="field-label" htmlFor="qty">Packs in batch</label><input id="qty" inputMode="numeric" className="input-dark" value={qty} onChange={(e) => setQty(e.target.value)} />{err("qty")}</div>
      </div>
      <div>
        <label className="field-label">Raw material lots used</label>
        <ul className="max-h-[170px] overflow-y-auto rounded-lg border border-cadet-light bg-cadet-deep/60 p-1">
          {mats.data?.items.map((l) => (
            <li key={l.lot_id}>
              <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[12.5px] hover:bg-cadet-light/40">
                <input type="checkbox" className="accent-[#D5B893]" checked={lots.includes(l.lot_id)}
                  onChange={(e) => setLots(e.target.checked ? [...lots, l.lot_id] : lots.filter((x) => x !== l.lot_id))} />
                <span className="font-mono text-tan-light">{l.lot_no}</span>
                <span className="truncate text-slate-light">{l.material_name}</span>
                <span className="ml-auto tabular-nums text-slate-light">{num(l.quantity_received_kg)} kg</span>
              </label>
            </li>
          ))}
        </ul>
        {err("lots")}
      </div>
      <ErrorBox error={op.error} />
      {op.data && (
        <Note tone="ok">
          Batch <b className="font-mono">{op.data.batch?.batch_no}</b> is PENDING. The Operations Desk approves it next, then you can generate packs.
          <button type="button" className="ml-2 font-semibold text-tan hover:underline" onClick={onCreated}>Go to packs</button>
        </Note>
      )}
      <Button type="submit" className="w-full" busy={op.isPending}>Create batch</Button>
    </form>
  );
}

function Packs({ onDispatch }: { onDispatch: () => void }) {
  const q = useQuery({ queryKey: [...qk.ops, "my-batches"], queryFn: opsApi.myBatches, refetchInterval: 4000, refetchIntervalInBackground: false });
  const [made, setMade] = useState<GeneratePacksResponse | null>(null);
  const op = useOp((id: number) => opsApi.generatePacks(id), { success: (r) => `${plural(r.generated_count, "pack")} generated for batch ${r.batch_id}`, bounce: () => [] });
  const items = q.data?.items ?? [];
  const ready = items.filter((b) => b.qc_status === "APPROVED" && !b.generated_packs);
  const pending = items.filter((b) => b.qc_status === "PENDING");
  if (q.isLoading) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-4">
      <ErrorBox error={q.error || op.error} />
      {made && (
        <div className="rounded-xl border border-sage bg-sage/10 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-bold text-tan-light">{made.generated_count} packs made</span>
            <button className="text-[13px] font-semibold text-tan hover:underline" onClick={onDispatch}>Dispatch them</button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {made.serials.slice(0, 24).map((s, i) => (
              <motion.div key={s} initial={{ opacity: 0, y: -18, scale: 0.6 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: i * 0.06, type: "spring", stiffness: 300, damping: 18 }}
                className="flex flex-col items-center rounded-lg bg-cadet-deep/70 py-1">
                <Sticker kind="BLISTER" size={44} plinth={false} />
                <span className="font-mono text-[10.5px] text-tan-light">{s}</span>
              </motion.div>
            ))}
          </div>
        </div>
      )}
      <div>
        <SectionTitle>Approved, waiting for packs</SectionTitle>
        {ready.length === 0 ? <Note>No approved batch is waiting. New batches need approval from the Operations Desk first.</Note> : (
          <ul className="space-y-2">
            {ready.map((b) => (
              <li key={b.batch_id} className="flex items-center gap-3 rounded-lg border border-cadet-light bg-cadet-deep/50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-semibold text-tan-light">{b.batch_no}</div>
                  <div className="text-[12px] text-slate-light">{b.brand_name}, {b.quantity} packs, made {fmtDate(b.mfg_date)}</div>
                </div>
                <Button size="sm" busy={op.isPending && op.variables === b.batch_id}
                  onClick={() => op.mutate(b.batch_id, { onSuccess: (r) => setMade(r) })}>Generate packs</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {pending.length > 0 && (
        <div>
          <SectionTitle>Waiting for approval</SectionTitle>
          <ul className="space-y-1.5">
            {pending.map((b) => (
              <li key={b.batch_id} className="flex items-center justify-between rounded-lg border border-dashed border-ochre/60 px-3 py-1.5 text-[13px]">
                <span className="font-mono text-tan-light">{b.batch_no}</span>
                <span className="rounded-full bg-ochre/20 px-2 text-[11px] font-bold text-ochre">PENDING</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Dispatch({ participantId }: { participantId: number | null }) {
  const ref = useQuery({ queryKey: [...qk.ops, "reference"], queryFn: opsApi.reference });
  const batches = useQuery({ queryKey: [...qk.ops, "my-batches"], queryFn: opsApi.myBatches });
  const withStock = useMemo(() => (batches.data?.items ?? []).filter((b) => (b.packs_in_stock ?? 0) > 0), [batches.data]);
  const [batch, setBatch] = useState("");
  const activeBatch = batch || (withStock[0] ? String(withStock[0].batch_id) : "");
  const stock = useQuery({
    queryKey: [...qk.ops, "m-stock", activeBatch], enabled: !!activeBatch,
    queryFn: () => opsApi.manufacturerStock({ batch_id: Number(activeBatch), status: "IN_STOCK", limit: 500 }),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const dists = ref.data?.linked_distributors ?? [];
  const [to, setTo] = useState("");
  const toId = to || (dists.find((d) => d.participant_id === 11) ?? dists[0])?.participant_id?.toString() || "";
  const op = useOp((v: { to: number; serials: string[] }) => opsApi.manufacturerDispatch({ to_participant_id: v.to, serials: v.serials }), {
    success: (r) => `Shipment #${r.shipment_id}: ${plural(r.dispatched_count, "pack")} dispatched`,
    bounce: (r) => [participantId, r.to_participant],
  });
  const serials = stock.data?.items.map((s) => s.serial_no) ?? [];
  if (ref.isLoading || batches.isLoading) return <Skeleton className="h-56" />;
  return (
    <div className="space-y-3">
      <ErrorBox error={ref.error || batches.error || stock.error} />
      <div>
        <label className="field-label">Batch</label>
        <Select value={activeBatch} onValueChange={(v) => { setBatch(v); setPicked([]); }}
          options={withStock.map((b) => ({ value: String(b.batch_id), label: `${b.batch_no}, ${b.brand_name}`, hint: `${b.packs_in_stock} in stock` }))}
          placeholder={withStock.length ? undefined : "No batch has packs in stock"} />
      </div>
      <div>
        <label className="field-label">Send to distributor</label>
        <Select value={toId} onValueChange={setTo}
          options={dists.map((d) => ({ value: String(d.participant_id), label: d.name, hint: d.city ?? undefined }))} />
      </div>
      {stock.isLoading ? <Skeleton className="h-32" /> : <SerialPicker serials={serials} picked={picked} setPicked={setPicked} />}
      <ErrorBox error={op.error} />
      {op.data && <Note tone="ok">Shipment #{op.data.shipment_id} is on its way with {plural(op.data.dispatched_count, "pack")}. Watch the route on the graph.</Note>}
      <Button className={cn("w-full")} disabled={!picked.length || !toId} busy={op.isPending}
        onClick={() => op.mutate({ to: Number(toId), serials: picked }, { onSuccess: () => setPicked([]) })}>
        Dispatch {picked.length ? plural(picked.length, "pack") : "shipment"}
      </Button>
    </div>
  );
}
