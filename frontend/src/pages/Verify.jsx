import { motion } from "framer-motion";
import { useState } from "react";
import { del, get, qs } from "../api";
import { useIntegrity, useSession, useToast } from "../context";
import { usePoll } from "../hooks";
import { Button, ErrorBox, fmtDate, fmtTime } from "../components/ui";
import "./verify.css";

const SERIAL = /^[A-Z0-9]{4,20}$/;

const VERDICT = {
  GENUINE: { cls: "ok", head: "Genuine", line: "This pack is registered, every step of its journey is recorded, and its ledger records are intact." },
  SUSPICIOUS: { cls: "warn", head: "Suspicious", line: "This pack is registered, but something about it needs a closer look. Ask your pharmacist before using it." },
  FAKE: { cls: "bad", head: "Not genuine", line: "This pack failed verification. Do not use it; return it to the pharmacy and report it." },
};

const STEP = {
  MANUFACTURED: (t) => `Made by ${t.sender_name}`,
  DISPATCHED: (t) => `Sent from ${t.sender_name} to ${t.receiver_name}`,
  RECEIVED: (t) => `Received by ${t.receiver_name}`,
  SOLD: (t) => `Sold by ${t.sender_name}`,
  RECALLED: () => "Recalled by the manufacturer",
};

/*
  Public page for the end customer. The verdict and its reasons come from
  ledger/verify.py through GET /api/verify/{serial}; this page only displays
  them. It is not polled: each check is one request, because every check is
  recorded as a scan.
*/
export default function Verify() {
  const { user } = useSession();
  const integrity = useIntegrity();
  const toast = useToast();
  const [value, setValue] = useState("");
  const [city, setCity] = useState("");
  const [fieldErr, setFieldErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const cities = usePoll(() => get("/api/graph/participants?participant_type=RETAILER"), []);
  const cityList = [...new Set((cities.data || []).map((p) => p.city).filter(Boolean))].sort();

  const check = async (e) => {
    e.preventDefault();
    const s = value.trim().toUpperCase();
    if (!s) { setFieldErr("Type the Pack ID printed on your pack."); return; }
    if (!SERIAL.test(s)) { setFieldErr("A Pack ID is 4 to 20 letters and digits, with no spaces, like G9KUAN4ASVSX."); return; }
    setFieldErr("");
    setBusy(true);
    setError(null);
    try {
      const r = await get(`/api/verify/${s}${qs({ city })}`);
      setResult(r);
      integrity.refresh();
    } catch (err) {
      setError(err);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  const resetScans = async () => {
    if (!result) return;
    try {
      const r = await del(`/api/verify/demo/scan-logs/${result.serial_no}`);
      toast(`Removed ${r.deleted_scans} recorded scan(s) of ${r.serial_no}.`, "ok");
    } catch (err) { toast(`${err.code}: ${err.message}`, "bad"); }
  };

  const isAdmin = user && user.role === "role_admin";

  return (
    <div className="verify">
      <section className={`verify-hero ${result ? "compact" : ""}`}>
        <h1>Check your medicine</h1>
        <p className="muted">Type the Pack ID printed on the pack. We check where it has been and whether its record was ever changed.</p>
        <form className="verify-form" onSubmit={check} noValidate>
          <div className="field" style={{ flex: "1 1 320px", marginBottom: 0 }}>
            <label htmlFor="pack">Pack ID</label>
            <input id="pack" className={`input mono big ${fieldErr ? "bad" : ""}`} value={value} autoComplete="off" spellCheck={false}
              onChange={(e) => setValue(e.target.value.toUpperCase())} placeholder="For example G9KUAN4ASVSX" aria-invalid={!!fieldErr} />
            {fieldErr && <span className="err">{fieldErr}</span>}
          </div>
          <div className="field" style={{ flex: "0 1 200px", marginBottom: 0 }}>
            <label htmlFor="city">Your city (optional)</label>
            <select id="city" className="input big" value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Not given</option>
              {cityList.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <Button className="primary big-btn" type="submit" busy={busy}>Check pack</Button>
        </form>
      </section>

      <div className="wrap" style={{ paddingTop: 8 }}>
        <ErrorBox error={error} />
        {result && <Result r={result} report={integrity.report} />}
        {result && isAdmin && (
          <p className="small muted" style={{ marginTop: 18 }}>
            Demo tool: every check is recorded, and more than 3 checks make a pack look suspicious.{" "}
            <button className="btn ghost small" onClick={resetScans}>Clear the recorded checks of this pack</button>
          </p>
        )}
      </div>
    </div>
  );
}

function Result({ r, report }) {
  const v = r.verification;
  const meta = VERDICT[v.verdict] || VERDICT.SUSPICIOUS;
  const affected = new Set((report && report.affected_block_indices) || []);
  // a step is flagged when its sealed block failed the integrity check, or when a
  // reason from verify.py names that step's event
  const reasonEvents = new Set(v.reasons.flatMap((t) => (t.match(/event(?:_id)?\s*#?(\d+)/gi) || []).map((m) => Number(m.replace(/\D/g, "")))));
  const flagged = (t) => (t.block_index !== null && affected.has(t.block_index)) || reasonEvents.has(t.event_id);
  const lv = r.ledger_verification;
  const anyFlag = r.timeline.some(flagged);

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <section className={`verdict ${meta.cls}`} aria-live="polite">
        <motion.div className="stamp" initial={{ scale: 1.4, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: -4 }}
          transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}>
          {meta.head}
        </motion.div>
        <div className="verdict-text">
          <div className="mono serial">{r.serial_no}</div>
          <p>{meta.line}</p>
          {v.reasons.length > 0 && (
            <ul className="reasons">{v.reasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
          )}
        </div>
      </section>

      <div className="verify-grid">
        <section>
          <h2>Where this pack has been</h2>
          {r.timeline.length === 0
            ? <p className="muted" style={{ marginTop: 10 }}>No journey is recorded for this Pack ID: no factory ever registered it.</p>
            : (
              <ol className="journey">
                {r.timeline.map((t, i) => {
                  const bad = flagged(t);
                  return (
                    <motion.li key={t.event_id} className={bad ? "bad" : ""}
                      initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.12 }}>
                      <span className="j-dot" aria-hidden="true" />
                      <div className="j-body">
                        <b>{(STEP[t.event_type] || (() => t.event_type))(t)}</b>
                        <div className="muted small">
                          {fmtTime(t.event_time)}{t.receiver_city ? `, ${t.event_type === "MANUFACTURED" ? t.sender_city : t.receiver_city}` : ""}
                        </div>
                        <div className="small">
                          {t.block_index !== null && t.block_index !== undefined
                            ? <>Sealed in ledger block <span className="mono">#{t.block_index}</span></>
                            : <span style={{ color: "var(--amber)" }}>Not sealed in the ledger yet</span>}
                        </div>
                        {bad && <div className="j-warn">The record of this step was changed after it was sealed.</div>}
                      </div>
                    </motion.li>
                  );
                })}
              </ol>
            )}
        </section>

        <aside>
          {r.medicine && (
            <section className="panel panel-pad">
              <h3>{r.medicine.brand_name}{!r.medicine.brand_name.includes(r.medicine.strength.split(" ")[0]) && <span className="muted"> {r.medicine.strength}</span>}</h3>
              <p className="muted small">{r.medicine.generic_name}, {r.medicine.dosage_form.toLowerCase()}, {r.medicine.units_per_pack} per pack</p>
              <dl className="kv" style={{ marginTop: 12 }}>
                <dt>Batch</dt><dd className="mono">{r.batch.batch_no}</dd>
                <dt>Made</dt><dd>{fmtDate(r.batch.mfg_date)}</dd>
                <dt>Expires</dt><dd>{fmtDate(r.batch.expiry_date)}{r.batch.is_expired && <span className="badge bad" style={{ marginLeft: 8 }}>Expired</span>}</dd>
                <dt>Quality check</dt><dd>{r.batch.qc_status.toLowerCase()}</dd>
                <dt>Manufacturer</dt><dd>{r.manufacturer.name}, {r.manufacturer.city}</dd>
                <dt>Licence</dt><dd>{r.manufacturer.license_status.toLowerCase()}</dd>
                <dt>GTIN</dt><dd className="mono">{r.medicine.gtin}</dd>
                <dt>Price</dt><dd>₹{Number(r.medicine.pack_price).toFixed(2)}</dd>
              </dl>
            </section>
          )}
          <section className={`panel panel-pad ledger-box ${lv.chain_and_hashes_valid && !anyFlag ? "" : "bad"}`}>
            <h3>Ledger check</h3>
            <p className="small" style={{ marginTop: 6 }}>
              {lv.chain_and_hashes_valid && !anyFlag
                ? "Every sealed record of this pack matches its hash, and the chain is unbroken."
                : "At least one sealed record of this pack no longer matches the ledger."}
            </p>
            <dl className="kv small" style={{ marginTop: 10 }}>
              <dt>Ledger blocks</dt><dd className="mono">{lv.block_indices.length ? lv.block_indices.map((i) => `#${i}`).join(", ") : "none"}</dd>
              <dt>Sealed steps</dt><dd>{lv.sealed_events}</dd>
              <dt>Waiting to be sealed</dt><dd>{lv.unsealed_events}</dd>
              <dt>Times checked</dt><dd>{r.scan_info.total_scans_recorded}</dd>
            </dl>
            {lv.warnings.length > 0 && <ul className="reasons small">{lv.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            <p className="small muted" style={{ marginTop: 10 }}>{lv.ledger_note}</p>
          </section>
        </aside>
      </div>
    </motion.div>
  );
}
