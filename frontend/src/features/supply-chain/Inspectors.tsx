import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Eye, KeyRound, ScanSearch } from "lucide-react";
import { Link } from "react-router-dom";
import { graphApi } from "@/api/graph";
import { qk } from "@/api/queries";
import type { GraphNode } from "@/api/types";
import { Sticker } from "@/components/stickers/Sticker";
import { Button } from "@/components/ui/button";
import { ErrorBox, Skeleton } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { useSession } from "@/store/session";
import { useUi } from "@/store/ui";
import { ROLE_LABEL } from "@/theme/tokens";
import { fmtDate, fmtTime, num, plural } from "@/lib/utils";
import type { FlowEdgeData } from "./layout";

const STAGE_LABEL: Record<string, string> = { S_M: "Supplier to manufacturer", M_D: "Manufacturer to distributor", D_R: "Distributor to pharmacy", R_E: "Pharmacy to consumer" };

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-cadet-light bg-cadet-deep/60 px-3 py-2">
      <div className="text-[11.5px] text-slate-light">{label}</div>
      <div className="display text-[22px] leading-tight text-tan">{typeof value === "number" ? num(value) : value}</div>
    </div>
  );
}

export function NodeInspector({ node: current, onClose }: { node: GraphNode | null; onClose: () => void }) {
  // Keep the last node so the drawer can animate out with its content
  const last = useRef(current);
  if (current) last.current = current;
  const node = current ?? last.current;
  const open = !!current;
  const pid = node?.participant_id ?? 0;
  const q = useQuery({ queryKey: qk.participant(pid), queryFn: () => graphApi.participant(pid), enabled: open && node?.participant_type !== "CONSUMER", refetchInterval: 6000, refetchIntervalInBackground: false });
  const { user } = useSession();
  const setWorkspaceOpen = useUi((s) => s.setWorkspaceOpen);
  if (!node) return null;
  const t = node.participant_type;
  const mine = user && user.participant_id === node.participant_id;
  const d = q.data;

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()} modal={false} width={460}
      title={node.label}
      subtitle={<>{ROLE_LABEL[t]}{node.city ? `, ${node.city}` : ""}{node.state ? `, ${node.state}` : ""}</>}>
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <motion.div initial={{ scale: 0.6, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} className="idle-float"><Sticker kind={t} size={104} /></motion.div>
          <div className="space-y-2">
            {t === "SUPPLIER" && <span className="inline-flex items-center gap-1.5 rounded-full border border-slate px-2.5 py-0.5 text-[12px] text-slate-mist"><Eye className="h-3.5 w-3.5" /> Read-only, suppliers have no login</span>}
            {node.has_workspace && (mine ? (
              <Button onClick={() => { setWorkspaceOpen(true); onClose(); }}><KeyRound className="h-4 w-4" /> Open role workspace</Button>
            ) : (
              <Button asChild><Link to={`/login?role=${t}&pid=${node.participant_id}&next=/supply-chain`}><KeyRound className="h-4 w-4" /> Open role workspace</Link></Button>
            ))}
            {node.has_workspace && !mine && <p className="text-[12px] text-slate-light">Opens the {ROLE_LABEL[t].toLowerCase()} login for <span className="font-mono">{node.login_username}</span>.</p>}
            {t === "CONSUMER" && <Button asChild variant="secondary"><Link to="/verify"><ScanSearch className="h-4 w-4" /> Verify a pack</Link></Button>}
            {node.license_status && <div className="text-[12.5px] text-slate-light">Licence <span className="text-tan-light">{node.license_status.toLowerCase()}</span></div>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {t === "SUPPLIER" && <Stat label="Material lots" value={node.metrics.material_lots_count} />}
          {t === "MANUFACTURER" && <><Stat label="Batches" value={node.metrics.batches_count} /><Stat label="Lots received" value={node.metrics.material_lots_count} /></>}
          {t !== "SUPPLIER" && t !== "CONSUMER" && <><Stat label="Packs in stock" value={node.metrics.packs_in_stock} /><Stat label="Packs in transit" value={node.metrics.packs_in_transit} /></>}
          {(t === "RETAILER" || t === "CONSUMER") && <Stat label="Packs sold" value={node.metrics.packs_sold} />}
          {t !== "SUPPLIER" && t !== "CONSUMER" && <><Stat label="Shipments in" value={node.metrics.incoming_shipments} /><Stat label="Shipments out" value={node.metrics.outgoing_shipments} /></>}
        </div>

        {t !== "CONSUMER" && (q.isLoading ? <Skeleton className="h-40" /> : q.error ? <ErrorBox error={q.error} /> : d && (
          <>
            <LinkList title="Receives from" rows={d.upstream_links.map((l) => ({ id: l.link_id, name: l.from_name ?? "", city: l.from_city, stage: l.link_type, packs: l.total_packs, flags: l.open_flags }))} />
            <LinkList title="Supplies to" rows={d.downstream_links.map((l) => ({ id: l.link_id, name: l.to_name ?? "", city: l.to_city, stage: l.link_type, packs: l.total_packs, flags: l.open_flags }))} />
            {d.material_lots.length > 0 && (
              <section>
                <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">Material lots ({d.material_lots.length})</h3>
                <ul className="space-y-1 text-[12.5px]">
                  {d.material_lots.slice(0, 8).map((l) => (
                    <li key={l.lot_id} className="flex justify-between gap-2 rounded bg-cadet-deep/60 px-2 py-1">
                      <span className="font-mono text-tan-light">{l.lot_no}</span><span className="truncate text-slate-light">{l.material_name}</span><span className="tabular-nums">{num(l.quantity_received_kg)} kg</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.batches.length > 0 && (
              <section>
                <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">Recent batches</h3>
                <ul className="space-y-1 text-[12.5px]">
                  {d.batches.slice(0, 6).map((b) => (
                    <li key={b.batch_id} className="flex justify-between gap-2 rounded bg-cadet-deep/60 px-2 py-1">
                      <span className="font-mono text-tan-light">{b.batch_no}</span><span className="truncate text-slate-light">{b.brand_name}, {fmtDate(b.mfg_date)}</span><span>{b.qc_status}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.recent_shipments.length > 0 && (
              <section>
                <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">Recent shipments</h3>
                <ul className="space-y-1 text-[12.5px]">
                  {d.recent_shipments.slice(0, 6).map((s) => (
                    <li key={s.shipment_id} className="rounded bg-cadet-deep/60 px-2 py-1">
                      <div className="flex justify-between"><span className="text-tan-light">#{s.shipment_id}, {plural(s.pack_count, "pack")}</span><span>{s.status}</span></div>
                      <div className="truncate text-slate-light">{s.from_name} to {s.to_name}, {fmtTime(s.ship_time)}</div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ))}
      </div>
    </Sheet>
  );
}

function LinkList({ title, rows }: { title: string; rows: { id: number; name: string; city?: string; stage: string; packs: number; flags: number }[] }) {
  if (!rows.length) return null;
  return (
    <section>
      <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">{title} ({rows.length})</h3>
      <ul className="max-h-[180px] space-y-1 overflow-y-auto text-[12.5px]">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-2 rounded bg-cadet-deep/60 px-2 py-1">
            <span className="min-w-0 flex-1 truncate text-tan-light">{r.name}<span className="text-slate-light">{r.city ? `, ${r.city}` : ""}</span></span>
            {r.packs > 0 && <span className="tabular-nums text-slate-light">{num(r.packs)} packs</span>}
            {r.flags > 0 && <span className="rounded-full bg-brick px-1.5 text-[10.5px] font-bold text-parchment">{r.flags}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EdgeInspector({ data: current, onClose }: { data: FlowEdgeData | null; onClose: () => void }) {
  const last = useRef(current);
  if (current) last.current = current;
  const data = current ?? last.current;
  const open = !!current;
  if (!data) return null;
  const list = data.edges;
  const single = list.length === 1 ? list[0] : null;
  const sum = (f: (m: (typeof list)[0]["metrics"]) => number) => list.reduce((s, e) => s + (f(e.metrics) || 0), 0);
  const shipments = sum((m) => m.total_shipments);
  const partial = sum((m) => m.partial_shipments);
  const sm = data.stage === "S_M";
  const mismatch = single ? single.metrics.mismatch_rate : shipments ? (partial / shipments) * 100 : 0;
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()} modal={false} width={440}
      title={single ? <span className="inline-flex flex-wrap items-center gap-1.5">{single.from_name} <ArrowRight className="h-4 w-4" /> {single.to_name}</span> : `${list.length} links`}
      subtitle={STAGE_LABEL[data.stage]}>
      <div className="space-y-4">
        {data.route && <div className="rounded-lg border border-tan bg-tan/10 px-3 py-2 text-[13px] text-tan-light">The demonstrated pack {data.route === "done" ? "travelled along this link." : "is on this link right now."}</div>}
        {data.tampered && <div className="rounded-lg border border-brick bg-mortuum/40 px-3 py-2 text-[13px] text-parchment">A sealed record for this step failed the integrity check.</div>}
        <div className="grid grid-cols-2 gap-2">
          {sm ? (
            <>
              <Stat label="Material lots" value={sum((m) => m.material_lots_count)} />
              <Stat label="Received, kg" value={Math.round(sum((m) => m.total_material_received_kg))} />
            </>
          ) : (
            <>
              <Stat label="Shipments" value={shipments} />
              <Stat label="Packs shipped" value={sum((m) => m.total_packs)} />
              <Stat label="Active now" value={sum((m) => m.active_shipments)} />
              <Stat label="Partial arrivals" value={partial} />
              <Stat label="Packs missing on arrival" value={`${mismatch.toFixed(2)}%`} />
            </>
          )}
          <Stat label="Open anomaly flags" value={data.openFlags} />
        </div>
        {sm && (
          <section>
            <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">Materials</h3>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set(list.flatMap((e) => e.metrics.materials))].map((m) => <span key={m} className="rounded-full bg-coffee px-2 py-0.5 text-[12px] text-tan-light">{m}</span>)}
            </div>
          </section>
        )}
        {!single && (
          <section>
            <h3 className="mb-1.5 text-[13px] font-bold text-tan-light">Links in this bundle</h3>
            <ul className="max-h-[300px] space-y-1 overflow-y-auto text-[12.5px]">
              {list.map((e) => (
                <li key={e.id} className="flex items-center gap-2 rounded bg-cadet-deep/60 px-2 py-1">
                  <span className="min-w-0 flex-1 truncate text-tan-light">{e.from_name} to {e.to_name}</span>
                  <span className="tabular-nums text-slate-light">{num(e.metrics.total_packs)}</span>
                  {e.metrics.open_flags > 0 && <span className="rounded-full bg-brick px-1.5 text-[10.5px] font-bold text-parchment">{e.metrics.open_flags}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Sheet>
  );
}
