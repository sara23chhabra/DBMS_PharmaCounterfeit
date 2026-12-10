import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Unlink } from "lucide-react";
import { Link } from "react-router-dom";
import { graphApi } from "@/api/graph";
import type { BatchRow, NetworkGraph, PackLedger, PackStage } from "@/api/types";
import { Sticker, type StickerKind } from "@/components/stickers/Sticker";
import { ErrorBox, Hash, Skeleton } from "@/components/ui/misc";
import { cn, fmtTime, num } from "@/lib/utils";

interface Cell { kind: StickerKind; title: string; name: string; lines: string[]; done: boolean; current: boolean; broken: boolean }

/** One cell per stage of the demonstrated pack, filled from /api/ledger/latest-pack. */
export function JourneyStrip({ pack, loading, error, batch, graph, tampered }: {
  pack?: PackLedger; loading: boolean; error: unknown; batch?: BatchRow; graph?: NetworkGraph; tampered: PackStage[];
}) {
  const mfgId = pack?.manufacturer.participant_id;
  const lots = useQuery({ queryKey: ["graph", "lots", mfgId], enabled: !!mfgId, queryFn: () => graphApi.materialLots({ manufacturer_id: mfgId }), staleTime: 30_000 });
  if (loading) return <div className="border-t border-cadet-light bg-cadet px-5 py-4"><Skeleton className="h-24" /></div>;
  if (error || !pack) return <div className="border-t border-cadet-light bg-cadet px-5 py-4"><ErrorBox error={error ?? "No pack has been manufactured yet."} /></div>;

  const typeOf = (pid: number | null) => graph?.nodes.find((n) => n.participant_id === pid)?.participant_type;
  const bad = new Set(tampered.map((s) => s.event_id));
  const by = (type: string, ev: string) => pack.stages.filter((s) => s.event_type === ev && typeOf(s.to_participant) === type);
  const made = pack.stages.find((s) => s.event_type === "MANUFACTURED");
  const dDisp = by("DISTRIBUTOR", "DISPATCHED")[0];
  const dRecv = by("DISTRIBUTOR", "RECEIVED")[0];
  const rDisp = by("RETAILER", "DISPATCHED")[0];
  const rRecv = by("RETAILER", "RECEIVED")[0];
  const sold = pack.stages.find((s) => s.event_type === "SOLD");
  const srcLots = batch?.source_lots ?? [];
  const lotRows = srcLots.map((l) => ({ ...l, kg: lots.data?.items.find((x) => x.lot_id === l.lot_id)?.quantity_received_kg }));
  const isBad = (...ss: (PackStage | undefined)[]) => ss.some((s) => s && bad.has(s.event_id));

  const cells: Cell[] = [
    {
      kind: "SUPPLIER", title: "Supplier lot", name: srcLots[0]?.supplier_name ?? "Raw material",
      lines: lotRows.length ? lotRows.slice(0, 2).map((l) => `${l.lot_no}${l.kg ? `, ${num(l.kg)} kg` : ""}`) : ["Lot details loading"],
      done: true, current: false, broken: false,
    },
    {
      kind: "MANUFACTURER", title: "Manufacturer batch", name: pack.manufacturer.name,
      lines: [`Batch ${pack.batch.batch_no}`, made ? `Packed ${fmtTime(made.event_time)}` : ""],
      done: !!made, current: !dDisp, broken: isBad(made),
    },
    {
      kind: "DISTRIBUTOR", title: "Distributor receipt", name: dDisp?.to_name ?? "Not dispatched yet",
      lines: dRecv ? [`Received ${fmtTime(dRecv.event_time)}`] : dDisp ? ["In transit", `Sent ${fmtTime(dDisp.event_time)}`] : ["Waiting"],
      done: !!dRecv, current: !!dDisp && !rDisp, broken: isBad(dDisp, dRecv),
    },
    {
      kind: "RETAILER", title: "Retailer", name: rDisp?.to_name ?? "Not sent yet",
      lines: sold ? [`Sold ${fmtTime(sold.event_time)}`] : rRecv ? [`Received ${fmtTime(rRecv.event_time)}`, "On the shelf"] : rDisp ? ["In transit", `Sent ${fmtTime(rDisp.event_time)}`] : ["Waiting"],
      done: !!rRecv, current: !!rDisp && !sold, broken: isBad(rDisp, rRecv),
    },
    {
      kind: "CONSUMER", title: "Consumer", name: sold ? "Bought by a consumer" : "Not sold yet",
      lines: sold ? [fmtTime(sold.event_time)] : ["Waiting"],
      done: !!sold, current: !!sold, broken: isBad(sold),
    },
  ];
  const doneCount = cells.filter((c) => c.done).length;

  return (
    <section className="border-t border-cadet-light bg-cadet px-5 pb-4 pt-3" aria-label="Journey of the demonstrated pack">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[14px] font-bold text-tan">Role-by-role journey</h2>
        <span className="text-[13px] text-slate-light">Pack</span>
        <Hash value={pack.serial_no} n={20} className="text-tan-light" />
        <span className="text-[13px] text-slate-light">{pack.medicine.brand_name} ({pack.medicine.generic_name}), {pack.current_stage_label}</span>
        <Link to="/ledger" className="ml-auto text-[13px] font-semibold text-tan hover:underline">See its ledger blocks</Link>
      </div>
      <div className="relative grid grid-cols-5 gap-3">
        <div className="absolute left-[10%] right-[10%] top-[30px] h-[3px] rounded bg-cadet-light" aria-hidden />
        <motion.div className="absolute left-[10%] top-[30px] h-[3px] rounded bg-tan" aria-hidden initial={false}
          animate={{ width: `${(Math.max(0, doneCount - 1) / 4) * 80}%` }} transition={{ duration: 0.7 }} />
        {cells.map((c) => (
          <motion.div key={c.kind} layout
            className={cn("relative rounded-xl border bg-cadet-deep/70 px-3 pb-2.5 pt-1 text-center",
              c.broken ? "border-brick bg-mortuum/30" : c.current ? "border-tan" : c.done ? "border-cadet-light" : "border-dashed border-cadet-light opacity-60")}>
            <div className={cn("relative mx-auto w-fit", c.current && !c.broken && "idle-float")}>
              <Sticker kind={c.kind} size={52} />
              {c.broken && <span className="absolute -right-2 top-1 grid h-6 w-6 place-items-center rounded-full bg-brick text-parchment flicker" title="This stage's sealed record was changed"><Unlink className="h-3.5 w-3.5" /></span>}
            </div>
            <div className="text-[11.5px] font-semibold text-slate-light">{c.title}</div>
            <div className={cn("truncate text-[13px] font-bold", c.broken ? "text-[#e5a3a7]" : c.done ? "text-tan-light" : "text-slate-mist")}>{c.name}</div>
            {c.lines.filter(Boolean).map((l) => <div key={l} className="truncate text-[11.5px] text-slate-light">{l}</div>)}
          </motion.div>
        ))}
      </div>
    </section>
  );
}
