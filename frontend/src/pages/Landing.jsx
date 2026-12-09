import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { get } from "../api";
import { usePoll } from "../hooks";
import { useIntegrity } from "../context";
import { ROLE, fmtTime, num } from "../components/ui";
import "./landing.css";

const STEPS = [
  { role: "SUPPLIER", name: "Raw material", codes: ["STAGE_1_PRODUCED"], line: "Lots arrive at the factory" },
  { role: "MANUFACTURER", name: "Manufacturer", codes: ["STAGE_1_PRODUCED"], line: "Batch made, each pack serialised" },
  { role: "DISTRIBUTOR", name: "Distributor", codes: ["STAGE_3_DISTRIBUTOR_RECEIVED"], line: "Received at the warehouse" },
  { role: "RETAILER", name: "Pharmacy", codes: ["STAGE_4_RETAILER_RECEIVED"], line: "Received at the shop" },
  { role: "CONSUMER", name: "Customer", codes: ["STAGE_5_SOLD"], line: "Sold and checkable by anyone" },
];

export default function Landing() {
  const health = usePoll(() => get("/health"), [], 15000);
  const graph = usePoll(() => get("/api/graph"), [], 30000);
  const ledger = usePoll(() => get("/api/ledger/status"), [], 8000);
  const latest = usePoll(() => get("/api/ledger/latest-pack").catch(() => null), [], 8000);
  const { report } = useIntegrity();
  const pack = latest.data;
  const reached = (codes) => pack && (pack.stages || []).some((s) => codes.includes(s.stage_code));

  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-copy">
          <h1>Follow one medicine pack from raw powder to the pharmacy shelf, and prove nobody rewrote its history.</h1>
          <p className="lede">
            Every handover is a row in MySQL that the database itself guards. Every row is sealed into a hash-linked
            ledger in MongoDB, so a changed record shows up at once. A customer can check any pack by its ID.
          </p>
        </div>

        <div className="hero-live panel" aria-label="The pack being demonstrated right now">
          <div className="live-head">
            <span className="muted small">Being demonstrated right now</span>
            {pack ? <span className="mono live-serial">{pack.serial_no}</span> : <span className="muted">No pack made yet</span>}
            {pack && <span className="small">{pack.medicine.brand_name} ({pack.medicine.generic_name}), batch <span className="mono">{pack.batch.batch_no}</span></span>}
          </div>
          <ol className="live-steps">
            {STEPS.map((s, i) => {
              const done = s.role === "SUPPLIER" ? !!pack : reached(s.codes);
              return (
                <motion.li key={s.role} className={done ? "done" : ""} style={{ "--role": ROLE[s.role].color }}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.18, duration: 0.35 }}>
                  <span className="live-dot" aria-hidden="true" />
                  <span className="live-name">{s.name}</span>
                  <span className="live-line">{s.line}</span>
                </motion.li>
              );
            })}
          </ol>
          <div className="live-foot small">
            <span>{pack ? <>Now: <b>{pack.current_stage_label}</b>. {pack.sync_summary.sealed_events} of {pack.sync_summary.total_events} events sealed.</> : "Log in as the manufacturer to start a journey."}</span>
            <Link to="/ledger">See its blocks</Link>
          </div>
        </div>
      </section>

      <section className="snapshot" aria-label="System status">
        <Stat label="Participants" value={graph.data ? num(graph.data.summary.total_nodes) : "…"} />
        <Stat label="Trading links" value={graph.data ? num(graph.data.summary.total_edges) : "…"} />
        <Stat label="Ledger blocks" value={ledger.data ? num(ledger.data.mongo_ledger.total_blocks) : "…"}
          note={ledger.data ? (ledger.data.is_synced ? "all records sealed" : `${ledger.data.unsynced.total} waiting to be sealed`) : ""} />
        <Stat label="Ledger check" value={report ? (report.passed ? "Intact" : "Failed") : "…"} bad={report && !report.passed}
          note={report ? `checked ${fmtTime(report.checked_at)}` : ""} />
        <Stat label="Databases" value={health.data ? `${health.data.mysql ? "MySQL up" : "MySQL down"}, ${health.data.mongodb ? "MongoDB up" : "MongoDB down"}` : health.error ? "API unreachable" : "…"}
          bad={!!health.error || (health.data && (!health.data.mysql || !health.data.mongodb))} />
      </section>

      <section className="launch" aria-label="Pages">
        <Link to="/supply-chain" className="launch-card">
          <h2>Supply chain</h2>
          <p>The whole network as a live map. Log in as a manufacturer, distributor, pharmacy or the operations desk and move real packs. The admin can simulate tampering here.</p>
          <span className="go">Open the map</span>
        </Link>
        <Link to="/ledger" className="launch-card">
          <h2>Ledger explorer</h2>
          <p>The demonstrated pack's blocks, linked by their hashes, growing as each step is sealed. Browse earlier deliveries or the whole ledger.</p>
          <span className="go">Open the ledger</span>
        </Link>
        <Link to="/verify" className="launch-card">
          <h2>Verify a pack</h2>
          <p>What a customer sees: type a Pack ID and get a verdict, the pack's journey, and where it was tampered with, if it was.</p>
          <span className="go">Check a pack</span>
        </Link>
      </section>
    </div>
  );
}

function Stat({ label, value, note, bad }) {
  return (
    <div className={`stat ${bad ? "bad" : ""}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <span className="stat-note">{note}</span>}
    </div>
  );
}
