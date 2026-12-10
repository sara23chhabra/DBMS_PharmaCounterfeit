import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { AlertTriangle, Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/api/client";
import type { LedgerStatus } from "@/api/types";
import { cn, shortHash } from "@/lib/utils";

const STATUS_TEXT: Record<LedgerStatus, string> = {
  MYSQL_ONLY: "MySQL only",
  PENDING_SYNC: "Pending sync",
  SEALED: "Sealed",
  INTEGRITY_FAILED: "Integrity failed",
};
const STATUS_CLASS: Record<LedgerStatus, string> = {
  MYSQL_ONLY: "border-dashed border-slate text-slate-light bg-transparent",
  PENDING_SYNC: "border-ochre text-ochre bg-ochre/10",
  SEALED: "border-sage text-[#a7bba2] bg-sage/15",
  INTEGRITY_FAILED: "border-brick text-[#e08a90] bg-brick/20",
};
const STATUS_CLASS_LIGHT: Record<LedgerStatus, string> = {
  MYSQL_ONLY: "border-dashed border-slate text-slate",
  PENDING_SYNC: "border-ochre text-coffee bg-ochre/15",
  SEALED: "border-sage text-[#4f6a4b] bg-sage/15",
  INTEGRITY_FAILED: "border-mortuum text-mortuum bg-mortuum/10",
};

/** The four ledger statuses. The label cross-fades when the status changes. */
export function StatusBadge({ status, tone = "dark", className }: { status: LedgerStatus; tone?: "dark" | "light"; className?: string }) {
  return (
    <motion.span layout
      className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-bold",
        (tone === "dark" ? STATUS_CLASS : STATUS_CLASS_LIGHT)[status], className)}>
      {status === "PENDING_SYNC" && <Loader2 className="h-3 w-3 spin" aria-hidden />}
      {status === "SEALED" && <Check className="h-3 w-3" aria-hidden />}
      {status === "INTEGRITY_FAILED" && <AlertTriangle className="h-3 w-3" aria-hidden />}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {STATUS_TEXT[status]}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

/** A truncated hash or ID with the full value on hover and a copy button. */
export function Hash({ value, n = 8, className, copy = true, full = false }: { value?: string | null; n?: number; className?: string; copy?: boolean; full?: boolean }) {
  const [done, setDone] = useState(false);
  if (!value) return <span className="text-slate">none</span>;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 font-mono text-[12px]", className)} title={value}>
      <span className={full ? "break-all" : "truncate"}>{full ? value : shortHash(value, n)}</span>
      {copy && (
        <button type="button" aria-label="Copy full value" className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {});
          }}>
          {done ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        </button>
      )}
    </span>
  );
}

/** Backend error with its code; the MySQL message is shown when present. */
export function ErrorBox({ error, tone = "dark", className }: { error: unknown; tone?: "dark" | "light"; className?: string }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : new ApiError(0, "ERROR", error instanceof Error ? error.message : String(error));
  const db = e.details && typeof e.details.db_message === "string" ? e.details.db_message : null;
  return (
    <motion.div role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
      className={cn("rounded-lg border px-3.5 py-2.5 text-sm",
        tone === "dark" ? "border-brick bg-mortuum/40 text-parchment" : "border-mortuum bg-mortuum/10 text-mortuum", className)}>
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="min-w-0">
          <span className="font-mono text-[11px] font-bold tracking-wide opacity-80">{e.code}</span>
          <div>{e.message}</div>
          {db && db !== e.message && <div className="mt-1 text-[12px] opacity-75">MySQL said: {db}</div>}
        </div>
      </div>
    </motion.div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("breathe rounded-lg bg-cadet-light/60", className)} />;
}

/** Counts up from 0 on first show, then glides to each new value. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toLocaleString("en-IN"));
  useEffect(() => {
    if (reduce) { mv.set(value); return; }
    const c = animate(mv, value, { duration: 1.1, ease: [0.2, 0.7, 0.2, 1] });
    return () => c.stop();
  }, [value, reduce, mv]);
  return <motion.span className={className}>{text}</motion.span>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      {icon}
      <div className="font-semibold text-tan-light">{title}</div>
      {children && <div className="max-w-sm text-sm text-slate-light">{children}</div>}
    </div>
  );
}
