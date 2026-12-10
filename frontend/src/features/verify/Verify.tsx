import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, CircleCheck, CircleX, MapPinOff, RotateCcw, SearchX, Unlink } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { graphApi } from "@/api/graph";
import { integrityApi } from "@/api/integrity";
import { verifyApi } from "@/api/verify";
import type { IntegrityReport, RouteStep, Verdict, VerifyResponse } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Sticker, type StickerKind } from "@/components/stickers/Sticker";
import { WireCube } from "@/components/WireCube";
import { Button } from "@/components/ui/button";
import { ErrorBox } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { isAdmin, useSession } from "@/store/session";
import { C } from "@/theme/tokens";
import { cn, fmtDate, fmtTime, sleep } from "@/lib/utils";

const PACK_RE = /^[A-Z0-9]{4,20}$/;

interface Result { v: VerifyResponse; integrity: IntegrityReport | null }

export default function Verify() {
  const [params, setParams] = useSearchParams();
  const [serial, setSerial] = useState(params.get("pack") ?? "");
  const [city, setCity] = useState("");
  const [touched, setTouched] = useState(false);
  const { user } = useSession();
  // City names for the optional selector, fetched once (this does not touch scan logs)
  const cities = useQuery({
    queryKey: ["verify", "cities"], staleTime: Infinity,
    queryFn: async () => [...new Set((await graphApi.participants("RETAILER")).map((p) => p.city).filter(Boolean) as string[])].sort(),
  });
  // Verify writes a scan log, so it runs only on submit and never polls
  const check = useMutation({
    mutationFn: async (s: string): Promise<Result> => {
      const [v, integrity] = await Promise.all([
        verifyApi.verify(s, city),
        integrityApi.status().catch(() => null),
        sleep(1500), // long enough to show the checking sequence
      ]);
      return { v, integrity };
    },
  });
  const reset = useMutation({
    mutationFn: (s: string) => verifyApi.resetScans(s),
    onSuccess: () => toast.success("Recorded checks cleared for this pack"),
    onError: (e) => toast.error(e instanceof ApiError ? e.code : "Reset failed", { description: e instanceof Error ? e.message : "" }),
  });
  const value = serial.trim().toUpperCase();
  const invalid = !PACK_RE.test(value);
  const noCity = !city;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid || noCity) return;
    params.set("pack", value);
    setParams(params, { replace: true });
    check.mutate(value);
  };

  return (
    <div className="min-h-[calc(100vh-var(--topbar-h))] bg-parchment text-cadet">
      <section className="relative overflow-hidden border-b border-tan bg-tan-light">
        <Pattern className="inset-y-0 right-0 w-[42%]" opacity={0.16} tone="light" drift={6} />
        <div className="relative mx-auto max-w-[1100px] px-6 pb-9 pt-12">
          <h1 className="display text-[clamp(40px,5vw,60px)] leading-none text-cadet">Check your medicine</h1>
          <p className="mt-3 max-w-[56ch] text-[16px] text-coffee">
            Type the Pack ID printed on the pack and choose your city. We show where it has been, where it was sold, and whether its record was ever changed.
          </p>
          <form onSubmit={submit} noValidate className="mt-7 grid gap-3 md:grid-cols-[1fr_220px_auto] md:items-start">
            <div>
              <label htmlFor="pack" className="mb-1.5 block text-[13px] font-bold text-coffee">Pack ID</label>
              <input id="pack" value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false}
                placeholder="for example N2XBG8CSPTQX" aria-invalid={touched && invalid} aria-describedby="pack-help"
                className={cn("h-14 w-full rounded-xl border-2 bg-parchment px-4 font-mono text-[20px] tracking-[0.12em] text-cadet placeholder:font-sans placeholder:text-[15px] placeholder:tracking-normal placeholder:text-slate focus:outline-none",
                  touched && invalid ? "border-mortuum" : "border-coffee-light focus:border-cadet")} />
              <p id="pack-help" className={cn("mt-1 text-[12.5px]", touched && invalid ? "font-semibold text-mortuum" : "text-slate")}>
                {touched && invalid ? "A Pack ID is 4 to 20 letters and digits, with no spaces." : "Letters and digits only. Pasting works too."}
              </p>
            </div>
            <div>
              <label htmlFor="city" className="mb-1.5 block text-[13px] font-bold text-coffee">Your city</label>
              <Select id="city" tone="light" value={city} onValueChange={setCity} placeholder="Choose your city"
                className={cn("h-14 rounded-xl border-2", touched && noCity && "border-mortuum")}
                options={(cities.data ?? []).map((c) => ({ value: c, label: c }))} />
              {touched && noCity && <p className="mt-1 text-[12.5px] font-semibold text-mortuum">Choose the city you are in.</p>}
            </div>
            <div className="md:pt-[26px]">
              <Button type="submit" size="lg" variant="light" className="h-14 w-full px-8 text-[16px]" busy={check.isPending}>Check pack</Button>
            </div>
          </form>
          {isAdmin(user) && value && !invalid && (
            <button onClick={() => reset.mutate(value)} disabled={reset.isPending}
              className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-coffee underline-offset-4 hover:underline">
              <RotateCcw className="h-3.5 w-3.5" /> Reset demo scan count for {value}
            </button>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-[1100px] px-6 py-10">
        <AnimatePresence mode="wait">
          {check.isPending ? (
            <Checking key="checking" />
          ) : check.error ? (
            <motion.div key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><ErrorBox tone="light" error={check.error} /></motion.div>
          ) : check.data ? (
            <ResultView key={check.data.v.serial_no + check.submittedAt} r={check.data} />
          ) : (
            <Idle key="idle" />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Idle() {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col items-center py-10 text-center">
      <div className="idle-float"><Sticker kind="BOTTLE" size={150} /></div>
      <h2 className="display mt-3 text-[28px] text-cadet">Nothing checked yet</h2>
      <p className="mt-1 max-w-[46ch] text-slate">The Pack ID is usually printed near the barcode. Every check is recorded, so a pack checked many times in different places gets flagged.</p>
    </motion.div>
  );
}

const SEQ: StickerKind[] = ["MANUFACTURER", "DISTRIBUTOR", "RETAILER", "CONSUMER"];
function Checking() {
  const reduce = useReducedMotion();
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="py-8" aria-live="polite">
      <p className="text-center font-semibold text-coffee">Checking the route and the ledger</p>
      <div className="relative mx-auto mt-6 flex max-w-[640px] justify-between">
        <div className="absolute left-8 right-8 top-[34px] h-[2px] bg-tan" />
        {SEQ.map((k, i) => (
          <div key={k} className="relative flex flex-col items-center">
            <Sticker kind={k} size={72} />
            <motion.div initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.25 + i * 0.3 }}>
              <WireCube state="SEALED" seed={`chk${i}`} size={30} />
            </motion.div>
          </div>
        ))}
        {!reduce && (
          <motion.div className="absolute top-[-6px]" initial={{ left: "0%" }} animate={{ left: "88%" }} transition={{ duration: 1.4, ease: "easeInOut" }}>
            <Sticker kind="BLISTER" size={40} plinth={false} />
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}

const VERDICT: Record<Verdict, { label: string; text: string; ring: string; ink: string; bg: string }> = {
  GENUINE: { label: "Genuine", text: "This pack is registered and its record checks out.", ring: "border-sage", ink: "text-[#4f6a4b]", bg: "bg-sage/10" },
  SUSPICIOUS: { label: "Suspicious", text: "This pack is registered, but something about it needs a closer look. Ask your pharmacist before using it.", ring: "border-ochre", ink: "text-[#8a5f28]", bg: "bg-ochre/10" },
  FAKE: { label: "Not genuine", text: "This pack failed verification. Do not use it; return it to the pharmacy and report it.", ring: "border-mortuum", ink: "text-mortuum", bg: "bg-mortuum/5" },
};

/** Role of the holder at each step: the first dispatch and receipt are the distributor's, the second pair the retailer's. */
function stepRoles(t: RouteStep[]) {
  let d = 0;
  let r = 0;
  return t.map((s) => {
    if (s.event_type === "MANUFACTURED") return "MANUFACTURER";
    if (s.event_type === "DISPATCHED") return ++d > 1 ? "RETAILER" : "DISTRIBUTOR";
    if (s.event_type === "RECEIVED") return ++r > 1 ? "RETAILER" : "DISTRIBUTOR";
    if (s.event_type === "SOLD") return "CONSUMER";
    return "DISTRIBUTOR";
  }) as StickerKind[];
}
const ROLE_WORD: Record<string, string> = { MANUFACTURER: "the Manufacturer", DISTRIBUTOR: "the Distributor", RETAILER: "the Retailer", CONSUMER: "the Consumer" };
const holderBefore: Record<string, string> = { MANUFACTURER: "MANUFACTURER", DISTRIBUTOR: "MANUFACTURER", RETAILER: "DISTRIBUTOR", CONSUMER: "RETAILER" };

function stepTitle(s: RouteStep) {
  if (s.event_type === "MANUFACTURED") return `Made by ${s.receiver_name}`;
  if (s.event_type === "DISPATCHED") return `Sent from ${s.sender_name} to ${s.receiver_name}`;
  if (s.event_type === "RECEIVED") return `Received by ${s.receiver_name}`;
  if (s.event_type === "SOLD") return `Sold by ${s.sender_name}`;
  return s.event_type.toLowerCase();
}

interface Flag { index: number; kind: "tamper" | "missing" | "continuity" | "duplicate"; text: string }

/** Works out which step (if any) the problem belongs to, from the backend's own findings. */
function pinpoint(v: VerifyResponse, integrity: IntegrityReport | null): Flag[] {
  const t = v.timeline;
  const roles = stepRoles(t);
  const text = [...v.verification.reasons, ...v.ledger_verification.warnings].join(" \n ");
  const affected = new Set(integrity && !integrity.passed ? integrity.affected_block_indices : []);
  const flags: Flag[] = [];
  t.forEach((s, i) => {
    const between = `between ${ROLE_WORD[holderBefore[roles[i]]]} and ${ROLE_WORD[roles[i]]}`;
    const mentioned = new RegExp(`\\b(event|event_id)\\s*${s.event_id}\\b`).test(text) || (s.block_index != null && new RegExp(`\\bblock\\s*#?${s.block_index}\\b`).test(text));
    if ((s.block_index != null && affected.has(s.block_index)) || mentioned) {
      flags.push({ index: i, kind: "tamper", text: s.event_type === "MANUFACTURED" ? "The record changed at the Manufacturer, when the pack was made." : `The record changed ${between}.` });
    } else if (!s.ledger_synced && s.block_index == null) {
      flags.push({ index: i, kind: "missing", text: `This step ${between} is in MySQL but not sealed in the ledger.` });
    }
    const prev = t[i - 1];
    if (prev && s.event_type !== "SOLD" && s.sender_name && prev.receiver_name && s.sender_name !== prev.receiver_name && s.event_type === "DISPATCHED") {
      flags.push({ index: i, kind: "continuity", text: `The route skips a step: ${s.sender_name} sent a pack that was last recorded with ${prev.receiver_name}.` });
    }
  });
  const soldIdx = t.findIndex((s) => s.event_type === "SOLD");
  if (soldIdx >= 0) {
    v.verification.reasons
      .filter((r) => /but is being checked in|already checked in .* after it was sold|previous SOLD/i.test(r))
      .forEach((r) => flags.push({ index: soldIdx, kind: "duplicate", text: `${r} The same Pack ID far from where it was sold can mean a copied pack.` }));
  }
  return flags;
}

function ResultView({ r }: { r: Result }) {
  const { v, integrity } = r;
  const verdict = v.verification.verdict;
  const vd = VERDICT[verdict];
  const flags = pinpoint(v, integrity);
  const tamperFlags = flags.filter((f) => f.kind !== "duplicate");
  const firstBad = tamperFlags.length ? Math.min(...tamperFlags.map((f) => f.index)) : -1;
  const notFound = !v.pack;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-6">
      <div className={cn("relative overflow-hidden rounded-xl2 border-2 p-6", vd.ring, vd.bg)}>
        {verdict === "FAKE" && <Pattern variant="B" className="inset-y-0 right-0 w-[30%]" opacity={0.18} tone="light" drift={4} />}
        <div className="relative flex flex-wrap items-center gap-6">
          <motion.div initial={{ scale: 2.6, rotate: -28, opacity: 0 }} animate={{ scale: 1, rotate: -7, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.1 }}
            className={cn("display rounded-lg border-[5px] border-double px-6 py-2 text-[42px] leading-none", vd.ring, vd.ink)}>
            {vd.label}
          </motion.div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[18px] font-bold text-cadet">{v.serial_no}</div>
            <p className="mt-1 max-w-[60ch] text-[15.5px] text-cadet">{vd.text}</p>
            <ul className="mt-3 space-y-1.5">
              {v.verification.reasons.map((reason, i) => (
                <motion.li key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.45 + i * 0.1 }} className="flex items-start gap-2 text-[14px]">
                  {verdict === "GENUINE" ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" /> : verdict === "SUSPICIOUS" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ochre" /> : <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-mortuum" />}
                  <span>{reason}</span>
                </motion.li>
              ))}
            </ul>
          </div>
          <div className="text-right text-[12.5px] text-slate">Checked {v.scan_info.total_scans_recorded} time{v.scan_info.total_scans_recorded === 1 ? "" : "s"}</div>
        </div>
      </div>

      {v.sale && <SaleCard sale={v.sale} verdict={verdict} />}

      {tamperFlags.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}
          className="flex gap-3 rounded-xl border-2 border-mortuum bg-mortuum px-5 py-4 text-parchment">
          <Unlink className="mt-0.5 h-6 w-6 shrink-0" />
          <div>
            <div className="display text-[22px]">Where this pack was compromised</div>
            <ul className="mt-1 space-y-1 text-[14.5px]">{tamperFlags.map((f, i) => <li key={i}>{f.text}</li>)}</ul>
          </div>
        </motion.div>
      )}

      {notFound ? (
        <div className="flex flex-col items-center rounded-xl2 border border-tan bg-tan-light/60 py-10 text-center">
          <motion.div initial={{ rotate: -10, scale: 0.7 }} animate={{ rotate: [-10, 8, -4, 0], scale: 1 }} transition={{ duration: 0.8 }}>
            <SearchX className="h-14 w-14 text-coffee" />
          </motion.div>
          <h2 className="display mt-3 text-[28px] text-cadet">No pack has this ID</h2>
          <p className="mt-1 max-w-[50ch] text-slate">The ID is not registered by any manufacturer in the system. Check the spelling; if it is right, the pack was not made by a registered manufacturer.</p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Timeline steps={v.timeline} flags={flags} firstBad={firstBad} />
          <div className="space-y-6">
            <Provenance v={v} />
            <LedgerSummary v={v} integrity={integrity} />
          </div>
        </div>
      )}
    </motion.div>
  );
}

/** Where and when the pack was sold, so the buyer can recognise their own purchase. */
function SaleCard({ sale, verdict }: { sale: NonNullable<VerifyResponse["sale"]>; verdict: Verdict }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}
      className="flex items-start gap-4 rounded-xl2 border border-coffee-light bg-tan-light/70 px-5 py-4">
      <Sticker kind="RETAILER" size={64} />
      <div className="min-w-0">
        <div className="text-[13px] font-bold text-coffee">Sold to a customer</div>
        <div className="display text-[24px] leading-tight text-cadet">
          {sale.seller_name ?? "A registered pharmacy"}{sale.seller_city ? `, ${sale.seller_city}` : ""}
        </div>
        <div className="text-[14px] text-cadet">{fmtTime(sale.sold_at)}</div>
        <p className="mt-1 max-w-[62ch] text-[14px] text-slate">
          {verdict === "GENUINE"
            ? "If you bought it there, at that time, this is your pack."
            : "If you bought it there, at that time, this is your pack, but the same Pack ID has also been checked far from that pharmacy. Ask the pharmacist to confirm it."}
        </p>
      </div>
    </motion.div>
  );
}

function Timeline({ steps, flags, firstBad }: { steps: RouteStep[]; flags: Flag[]; firstBad: number }) {
  const reduce = useReducedMotion();
  const roles = stepRoles(steps);
  const flagAt = (i: number) => flags.filter((f) => f.index === i);
  const per = 0.35;
  return (
    <section className="rounded-xl2 border border-tan bg-tan-light/50 p-5">
      <h2 className="display text-[26px] text-cadet">Where this pack has been</h2>
      {steps.length === 0 ? <p className="mt-3 flex items-center gap-2 text-slate"><MapPinOff className="h-4 w-4" /> No movement has been recorded.</p> : (
        <ol className="relative mt-4">
          {steps.map((s, i) => {
            const fs = flagAt(i);
            const bad = fs.some((f) => f.kind !== "duplicate");
            const dup = fs.some((f) => f.kind === "duplicate");
            const dim = firstBad >= 0 && i > firstBad && !bad;
            const last = i === steps.length - 1;
            return (
              <motion.li key={s.event_id} className="relative flex gap-4 pb-5"
                initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: dim ? 0.45 : 1, y: 0 }} transition={{ delay: 0.3 + i * per }}>
                {!last && (
                  <div className="absolute left-[33px] top-[58px] h-[calc(100%-50px)] w-[3px]">
                    {bad || (firstBad >= 0 && i + 1 === firstBad) ? (
                      <>
                        <motion.div className="absolute top-0 h-[40%] w-full rounded bg-mortuum" initial={{ y: 0 }} animate={{ y: -4 }} transition={{ delay: 0.3 + i * per + 0.3 }} />
                        <motion.div className="absolute left-[-4px] top-[44%] h-[11px] w-[11px] rounded-full bg-mortuum breathe" />
                        <motion.div className="absolute bottom-0 h-[40%] w-full rounded bg-mortuum" initial={{ y: 0 }} animate={{ y: 4 }} transition={{ delay: 0.3 + i * per + 0.3 }} />
                      </>
                    ) : (
                      <motion.div className="w-full origin-top rounded bg-coffee-light" style={{ height: "100%" }}
                        initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.45 + i * per, duration: per }} />
                    )}
                  </div>
                )}
                <div className="relative shrink-0">
                  <Sticker kind={roles[i]} size={68} plinthColor={bad ? C.mortuum : dup ? C.ochre : undefined} />
                </div>
                <div className={cn("min-w-0 flex-1 rounded-lg px-3 py-2", bad ? "border-2 border-mortuum bg-mortuum/10" : dup ? "border-2 border-ochre bg-ochre/10" : "")}>
                  <div className={cn("font-bold", bad ? "text-mortuum" : "text-cadet")}>{stepTitle(s)}</div>
                  <div className="text-[13px] text-slate">{fmtTime(s.event_time)}{s.receiver_city ? `, ${s.receiver_city}` : ""}</div>
                  <div className="mt-0.5 text-[12.5px] text-coffee">
                    {s.block_index != null ? <>Sealed in ledger block <span className="font-mono">#{s.block_index}</span></> : "Not sealed in the ledger yet"}
                  </div>
                  {fs.map((f, k) => <div key={k} className={cn("mt-1 text-[13px] font-semibold", f.kind === "duplicate" ? "text-[#8a5f28]" : "text-mortuum")}>{f.text}</div>)}
                </div>
              </motion.li>
            );
          })}
          {!reduce && steps.length > 1 && (
            <motion.div className="pointer-events-none absolute left-[18px]" initial={{ top: 0, opacity: 1 }}
              animate={{ top: `calc(${((firstBad >= 0 ? firstBad : steps.length - 1) / steps.length) * 100}% + 6px)`, opacity: [1, 1, 0] }}
              transition={{ duration: 0.3 + steps.length * per, ease: "easeInOut" }}>
              <Sticker kind="BLISTER" size={32} plinth={false} />
            </motion.div>
          )}
        </ol>
      )}
    </section>
  );
}

function Provenance({ v }: { v: VerifyResponse }) {
  const m = v.medicine;
  const b = v.batch;
  const mf = v.manufacturer;
  if (!m || !b) return null;
  return (
    <section className="rounded-xl2 border border-coffee-light bg-coffee p-5 text-tan-light">
      <h2 className="display text-[26px] leading-tight text-tan">{m.brand_name}</h2>
      <div className="text-[14px]">{m.generic_name}, {m.strength}, {m.dosage_form.toLowerCase()}, {m.units_per_pack} per pack</div>
      {b.is_expired && <div className="mt-3 flex items-center gap-2 rounded-lg bg-mortuum px-3 py-2 text-[13.5px] font-semibold text-parchment"><AlertTriangle className="h-4 w-4" /> This pack expired on {fmtDate(b.expiry_date)}. Do not use it.</div>}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[13.5px]">
        <dt className="text-tan-light/70">Batch</dt><dd className="font-mono">{b.batch_no}</dd>
        <dt className="text-tan-light/70">Made</dt><dd>{fmtDate(b.mfg_date)}</dd>
        <dt className="text-tan-light/70">Expires</dt><dd>{fmtDate(b.expiry_date)}</dd>
        <dt className="text-tan-light/70">Quality check</dt><dd>{b.qc_status.toLowerCase()}</dd>
        {mf && <><dt className="text-tan-light/70">Manufacturer</dt><dd>{mf.name}, {mf.city}</dd>
          <dt className="text-tan-light/70">Licence</dt><dd>{mf.license_status.toLowerCase()}</dd></>}
        <dt className="text-tan-light/70">GTIN</dt><dd className="font-mono">{m.gtin}</dd>
        <dt className="text-tan-light/70">Pack price</dt><dd>Rs {m.pack_price.toFixed(2)}</dd>
      </dl>
    </section>
  );
}

function LedgerSummary({ v, integrity }: { v: VerifyResponse; integrity: IntegrityReport | null }) {
  const lv = v.ledger_verification;
  const affected = new Set(integrity && !integrity.passed ? integrity.affected_block_indices : []);
  const ok = lv.chain_and_hashes_valid && !lv.block_indices.some((b) => affected.has(b));
  return (
    <section className={cn("rounded-xl2 border-2 bg-parchment p-5", ok ? "border-tan" : "border-mortuum")}>
      <h2 className="display text-[24px] text-cadet">Ledger security summary</h2>
      <p className="mt-1 text-[13.5px] text-slate">{ok ? "Every sealed record of this pack matches its hash, and the chain is unbroken." : "At least one sealed record of this pack no longer matches the ledger."}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1 rounded-lg bg-cadet p-3">
        {lv.block_indices.map((b, i) => (
          <div key={b} className="flex items-center gap-1">
            {i > 0 && <span className={cn("h-0 w-3 border-t-2 border-dotted", affected.has(b) ? "border-brick" : "border-tan")} />}
            <div className="flex flex-col items-center">
              <WireCube state={affected.has(b) ? "INTEGRITY_FAILED" : "SEALED"} seed={`v${b}`} size={34} />
              <span className="font-mono text-[10px] text-slate-mist">#{b}</span>
            </div>
          </div>
        ))}
        {lv.block_indices.length === 0 && <span className="text-[13px] text-slate-mist">No ledger blocks for this pack.</span>}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-[13.5px]">
        <dt className="text-slate">Chain and hashes valid</dt><dd className={ok ? "font-semibold text-[#4f6a4b]" : "font-semibold text-mortuum"}>{ok ? "yes" : "no"}</dd>
        <dt className="text-slate">Sealed steps</dt><dd>{lv.sealed_events}</dd>
        <dt className="text-slate">Waiting to be sealed</dt><dd>{lv.unsealed_events}</dd>
      </dl>
      {lv.warnings.length > 0 && <ul className="mt-2 list-disc pl-5 text-[13px] text-mortuum">{lv.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      <p className="mt-3 text-[12px] text-slate">{lv.ledger_note}</p>
    </section>
  );
}
