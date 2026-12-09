import { useMemo, useState } from "react";
import { get, post, qs } from "../api";
import { usePoll, useAction } from "../hooks";
import { Button, ErrorBox, Loading, fmtDate } from "../components/ui";
import { Done, Note } from "./common";

const today = () => new Date().toISOString().slice(0, 10);
const inYears = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() + n); return d.toISOString().slice(0, 10); };

/* Manufacturer workspace: raw materials, register a batch, make packs, dispatch. */
export default function Manufacturer({ user, onChanged }) {
  const [tab, setTab] = useState("batch");
  const batches = usePoll(() => get("/api/ops/manufacturer/batches"), [], 6000);
  const changed = () => { batches.reload(); onChanged(); };
  return (
    <>
      <div className="tabs" role="tablist">
        {[["batch", "Register a batch"], ["packs", "Make packs"], ["dispatch", "Dispatch"], ["lots", "Raw materials"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "batch" && <RegisterBatch onDone={changed} />}
      {tab === "packs" && <MakePacks batches={batches} onDone={changed} />}
      {tab === "dispatch" && <Dispatch batches={batches} onDone={changed} />}
      {tab === "lots" && <Lots />}
      <p className="small muted" style={{ marginTop: 18 }}>Acting as {user.participant_name}. MySQL refuses anything this login may not do.</p>
    </>
  );
}

function Lots() {
  const lots = usePoll(() => get("/api/ops/manufacturer/materials"), []);
  if (lots.loading && !lots.data) return <Loading />;
  if (lots.error) return <ErrorBox error={lots.error} />;
  return (
    <>
      <p className="small muted" style={{ marginBottom: 10 }}>{lots.data.count} raw-material lots delivered to this factory.</p>
      <table className="table">
        <thead><tr><th>Lot</th><th>Material</th><th>Supplier</th><th>Received</th><th>Used in</th></tr></thead>
        <tbody>
          {lots.data.items.map((l) => (
            <tr key={l.lot_id}>
              <td className="mono small">{l.lot_no}</td>
              <td>{l.material_name}{!l.coa_verified && <span className="badge warn" style={{ marginLeft: 6 }}>Certificate missing</span>}</td>
              <td>{l.supplier_name}<div className="muted small">{l.supplier_city}</div></td>
              <td>{Number(l.quantity_received_kg).toLocaleString()} kg<div className="muted small">{fmtDate(l.received_date)}</div></td>
              <td>{l.used_in_batches} batch{l.used_in_batches === 1 ? "" : "es"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function RegisterBatch({ onDone }) {
  const ref = usePoll(() => get("/api/ops/manufacturer/reference"), []);
  const lots = usePoll(() => get("/api/ops/manufacturer/materials"), []);
  const [f, setF] = useState({ drug_id: "", batch_no: "", mfg_date: today(), expiry_date: inYears(2), quantity: 5, lot_ids: [] });
  const [errs, setErrs] = useState({});
  const act = useAction((body) => post("/api/ops/manufacturer/batches", body));
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!f.drug_id) er.drug_id = "Choose the medicine.";
    if (!/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(f.batch_no)) er.batch_no = "Use 3 to 30 capital letters, digits or hyphens, like VL2612-101.";
    if (!f.mfg_date) er.mfg_date = "Choose the manufacturing date.";
    if (!f.expiry_date || f.expiry_date <= f.mfg_date) er.expiry_date = "The expiry date must be after the manufacturing date.";
    if (!(f.quantity >= 1 && f.quantity <= 500)) er.quantity = "Make between 1 and 500 packs.";
    if (!f.lot_ids.length) er.lot_ids = "Choose at least one raw-material lot.";
    setErrs(er);
    if (Object.keys(er).length) return;
    const r = await act.run({ ...f, drug_id: Number(f.drug_id), quantity: Number(f.quantity) });
    if (r) onDone();
  };

  if (ref.loading || lots.loading) return <Loading />;
  if (ref.error || lots.error) return <ErrorBox error={ref.error || lots.error} />;
  const r = act.result;
  return (
    <form onSubmit={submit} noValidate>
      {Object.keys(errs).length > 0 && <Note kind="bad"><b>Please fix {Object.keys(errs).length} problem{Object.keys(errs).length > 1 ? "s" : ""} below.</b></Note>}
      <div className="field">
        <label htmlFor="drug">Medicine</label>
        <select id="drug" className={`input ${errs.drug_id ? "bad" : ""}`} value={f.drug_id} onChange={(e) => set("drug_id", e.target.value)}>
          <option value="">Choose a medicine</option>
          {ref.data.drugs.map((d) => <option key={d.drug_id} value={d.drug_id}>{d.brand_name} ({d.generic_name} {d.strength})</option>)}
        </select>
        {errs.drug_id && <span className="err">{errs.drug_id}</span>}
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="bno">Batch number</label>
          <input id="bno" className={`input mono ${errs.batch_no ? "bad" : ""}`} value={f.batch_no} onChange={(e) => set("batch_no", e.target.value.toUpperCase())} placeholder="VL2612-101" />
          {errs.batch_no && <span className="err">{errs.batch_no}</span>}
        </div>
        <div className="field" style={{ flex: "0 1 130px" }}>
          <label htmlFor="qty">Packs</label>
          <input id="qty" type="number" min="1" max="500" className={`input ${errs.quantity ? "bad" : ""}`} value={f.quantity} onChange={(e) => set("quantity", e.target.value === "" ? "" : Number(e.target.value))} />
          {errs.quantity && <span className="err">{errs.quantity}</span>}
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="mfg">Manufactured</label>
          <input id="mfg" type="date" className={`input ${errs.mfg_date ? "bad" : ""}`} value={f.mfg_date} onChange={(e) => set("mfg_date", e.target.value)} />
          {errs.mfg_date && <span className="err">{errs.mfg_date}</span>}
        </div>
        <div className="field">
          <label htmlFor="exp">Expires</label>
          <input id="exp" type="date" className={`input ${errs.expiry_date ? "bad" : ""}`} value={f.expiry_date} onChange={(e) => set("expiry_date", e.target.value)} />
          {errs.expiry_date && <span className="err">{errs.expiry_date}</span>}
        </div>
      </div>
      <fieldset className="field" style={{ border: "none", padding: 0, margin: "0 0 14px" }}>
        <legend style={{ fontWeight: 700, fontSize: "0.92rem", marginBottom: 5 }}>Raw-material lots used</legend>
        <div className={`checklist tall ${errs.lot_ids ? "bad" : ""}`}>
          {lots.data.items.slice(0, 60).map((l) => (
            <label key={l.lot_id} className="small">
              <input type="checkbox" checked={f.lot_ids.includes(l.lot_id)}
                onChange={(e) => set("lot_ids", e.target.checked ? [...f.lot_ids, l.lot_id] : f.lot_ids.filter((x) => x !== l.lot_id))} />
              <span className="mono">{l.lot_no}</span><span>{l.material_name}</span><span className="muted">{l.supplier_name}</span>
            </label>
          ))}
        </div>
        <span className="hint">Only lots delivered to this factory are listed, newest first.</span>
        {errs.lot_ids && <span className="err">{errs.lot_ids}</span>}
      </fieldset>
      <ErrorBox error={act.error} />
      {r && <Done>Batch {r.batch.batch_no} registered (batch #{r.batch_id}). It waits as PENDING until the operations desk approves it.</Done>}
      <Button className="primary" type="submit" busy={act.busy}>Register batch</Button>
    </form>
  );
}

function MakePacks({ batches, onDone }) {
  const act = useAction((id) => post(`/api/ops/manufacturer/batches/${id}/generate-packs`));
  const [last, setLast] = useState(null);
  const make = async (id) => { setLast(id); const r = await act.run(id); if (r) onDone(); };
  if (batches.loading && !batches.data) return <Loading />;
  if (batches.error) return <ErrorBox error={batches.error} />;
  const rows = batches.data.items.filter((b) => b.generated_packs === 0 || b.batch_id === last).slice(0, 25);
  return (
    <>
      <p className="small muted" style={{ marginBottom: 10 }}>Packs can be made once the operations desk has approved the batch. Each pack gets its own random Pack ID.</p>
      <ErrorBox error={act.error} />
      {act.result && (
        <Done>Made {act.result.generated_count} packs for batch #{act.result.batch_id}. The newest one becomes the pack shown on the ledger page.</Done>
      )}
      {act.result && <div className="serials">{act.result.serials.map((s) => <span key={s} className="mono">{s}</span>)}</div>}
      {rows.length === 0 && <div className="empty">Every batch already has its packs. Register a new batch first.</div>}
      {rows.length > 0 && (
        <table className="table">
          <thead><tr><th>Batch</th><th>Medicine</th><th>Packs</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.batch_id}>
                <td className="mono">{b.batch_no}<div className="muted small">#{b.batch_id}</div></td>
                <td>{b.brand_name} <span className="muted">{b.strength}</span></td>
                <td>{b.generated_packs}/{b.quantity}</td>
                <td><span className={`badge ${b.qc_status === "APPROVED" ? "ok" : b.qc_status === "PENDING" ? "warn" : ""}`}>{b.qc_status.toLowerCase()}</span></td>
                <td style={{ textAlign: "right" }}>
                  {b.generated_packs === 0 && (
                    <Button className="small primary" busy={act.busy && last === b.batch_id} onClick={() => make(b.batch_id)}>Make packs</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Dispatch({ batches, onDone }) {
  const ref = usePoll(() => get("/api/ops/manufacturer/reference"), []);
  const withStock = useMemo(() => ((batches.data && batches.data.items) || []).filter((b) => b.packs_in_stock > 0), [batches.data]);
  const [batchId, setBatchId] = useState("");
  const bid = batchId || (withStock[0] && String(withStock[0].batch_id)) || "";
  const stock = usePoll(() => (bid ? get(`/api/ops/manufacturer/stock${qs({ batch_id: bid, limit: 200 })}`) : Promise.resolve(null)), [bid]);
  const [picked, setPicked] = useState([]);
  const [to, setTo] = useState("");
  const [errs, setErrs] = useState({});
  const act = useAction((body) => post("/api/ops/manufacturer/shipments/dispatch", body));

  const submit = async () => {
    const er = {};
    if (!to) er.to = "Choose the distributor.";
    if (!picked.length) er.picked = "Tick at least one pack to send.";
    setErrs(er);
    if (Object.keys(er).length) return;
    const r = await act.run({ to_participant_id: Number(to), serials: picked });
    if (r) { setPicked([]); stock.reload(); onDone(); }
  };

  if (ref.loading || (batches.loading && !batches.data)) return <Loading />;
  if (ref.error) return <ErrorBox error={ref.error} />;
  const items = (stock.data && stock.data.items) || [];
  return (
    <>
      <div className="row">
        <div className="field">
          <label htmlFor="db">Batch</label>
          <select id="db" className="input" value={bid} onChange={(e) => { setBatchId(e.target.value); setPicked([]); }}>
            {withStock.length === 0 && <option value="">No packs in stock</option>}
            {withStock.map((b) => <option key={b.batch_id} value={b.batch_id}>{b.batch_no}, {b.brand_name} ({b.packs_in_stock} in stock)</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="to">Send to</label>
          <select id="to" className={`input ${errs.to ? "bad" : ""}`} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose a distributor</option>
            {ref.data.linked_distributors.map((d) => <option key={d.participant_id} value={d.participant_id}>{d.name}, {d.city}</option>)}
          </select>
          {errs.to && <span className="err">{errs.to}</span>}
          <span className="hint">Only distributors this factory trades with.</span>
        </div>
      </div>
      <div className="field">
        <label>Packs to send</label>
        {items.length > 0 && (
          <button type="button" className="linkbtn small" onClick={() => setPicked(picked.length === items.length ? [] : items.map((p) => p.serial_no))}>
            {picked.length === items.length ? "Clear all" : `Tick all ${items.length}`}
          </button>
        )}
        {stock.loading && bid && <Loading lines={2} />}
        {items.length > 0 && (
          <div className={`checklist ${errs.picked ? "bad" : ""}`}>
            {items.map((p) => (
              <label key={p.serial_no} className="small">
                <input type="checkbox" checked={picked.includes(p.serial_no)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.serial_no] : picked.filter((x) => x !== p.serial_no))} />
                <span className="mono">{p.serial_no}</span>
              </label>
            ))}
          </div>
        )}
        {errs.picked && <span className="err">{errs.picked}</span>}
      </div>
      <ErrorBox error={act.error} />
      {act.result && <Done>Shipment #{act.result.shipment_id} is on its way with {act.result.dispatched_count} pack(s).</Done>}
      <Button className="primary" busy={act.busy} onClick={submit} disabled={!items.length}>Dispatch shipment</Button>
    </>
  );
}
