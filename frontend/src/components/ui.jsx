import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";

export const ROLE = {
  SUPPLIER: { label: "Supplier", color: "var(--c-supplier)" },
  MANUFACTURER: { label: "Manufacturer", color: "var(--c-manufacturer)" },
  DISTRIBUTOR: { label: "Distributor", color: "var(--c-distributor)" },
  RETAILER: { label: "Retailer", color: "var(--c-retailer)" },
  CONSUMER: { label: "Consumer", color: "var(--c-consumer)" },
};

export function RoleTag({ type }) {
  const r = ROLE[type] || { label: type, color: "var(--ink-3)" };
  return <span className="role-tag"><i style={{ background: r.color }} />{r.label}</span>;
}

export function fmtTime(v) {
  if (!v) return "—";
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(String(v).slice(0, 10) + "T00:00:00");
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
export const short = (h, n = 10) => (h ? `${h.slice(0, n)}…${h.slice(-4)}` : "—");
export const num = (v) => (v === null || v === undefined ? "—" : Number(v).toLocaleString());

// Error from the backend: its code and plain message, never a fake fallback.
export function ErrorBox({ error, title }) {
  if (!error) return null;
  const db = error.details && error.details.db_message;
  return (
    <div className="notice bad" role="alert">
      <div><span className="code-tag">{error.code}</span><b>{title || error.message}</b></div>
      {title && <div className="small" style={{ marginTop: 4 }}>{error.message}</div>}
      {db && <div className="small muted mono" style={{ marginTop: 6 }}>MySQL: {db}</div>}
    </div>
  );
}

const LEDGER_BADGE = {
  SEALED: ["ok", "Sealed in ledger"],
  VALID: ["ok", "Sealed in ledger"],
  PENDING_SYNC: ["warn pulse", "Waiting to be sealed"],
  MYSQL_ONLY: ["warn", "Recorded in MySQL only"],
  INTEGRITY_FAILED: ["bad", "Integrity failed"],
};
export function LedgerBadge({ status }) {
  const [cls, text] = LEDGER_BADGE[status] || ["", status || "Unknown"];
  return <span className={`badge ${cls}`}>{text}</span>;
}

export function Spinner() { return <span className="spin" aria-hidden="true" />; }

export function Button({ busy, children, className = "", ...rest }) {
  return (
    <button className={`btn ${className}`} disabled={busy || rest.disabled} {...rest}>
      {busy && <Spinner />}{children}
    </button>
  );
}

export function Drawer({ open, onClose, title, subtitle, actions, children, wide }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="drawer-backdrop" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside className="drawer" role="dialog" aria-label={typeof title === "string" ? title : "Details"}
            style={wide ? { width: "min(760px, 100vw)" } : undefined}
            initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}>
            <header>
              <div className="grow">
                <h2 style={{ fontSize: "1.3rem" }}>{title}</h2>
                {subtitle && <div className="muted small" style={{ marginTop: 4 }}>{subtitle}</div>}
              </div>
              {actions}
              <button className="btn ghost" onClick={onClose} aria-label="Close">Close</button>
            </header>
            <div className="body">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function Loading({ lines = 3 }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: 14, margin: "10px 0", width: `${90 - i * 15}%` }} />
      ))}
    </div>
  );
}
