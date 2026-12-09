import { useMemo, useState } from "react";
import { get, post, qs } from "../api";
import { usePoll, useAction } from "../hooks";
import { Button, ErrorBox, Loading, fmtDate } from "../components/ui";
import { Done, Note, ReceiveShipments } from "./common";

/* Distributor: may only look at shipments addressed to it and confirm them.
   It cannot make batches, dispatch or sell: MySQL gives this role nothing else. */
export function Distributor({ user, onChanged }) {
  return (
    <>
      <p className="small muted" style={{ marginBottom: 14 }}>
        Shipments sent to {user.participant_name}. Confirming a receipt is the only thing this login can do.
      </p>
      <ReceiveShipments listPath="/api/ops/distributor/incoming-shipments" receivePath="/api/ops/distributor/shipments/{id}/receive"
        emptyText="No shipment is on its way to this distributor. A manufacturer has to dispatch one first." onChanged={onChanged} />
    </>
  );
}

/* Retailer: receive from a distributor, see stock, sell one pack. */
export function Retailer({ user, onChanged }) {
  const [tab, setTab] = useState("in");
  return (
    <>
      <div className="tabs" role="tablist">
        {[["in", "Incoming shipments"], ["stock", "Stock and sales"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "in" && (
        <ReceiveShipments listPath="/api/ops/retailer/incoming-shipments" receivePath="/api/ops/retailer/shipments/{id}/receive"
          emptyText="No shipment is on its way to this pharmacy. The operations desk dispatches from the distributor." onChanged={onChanged} />
      )}
      {tab === "stock" && <Stock user={user} onChanged={onChanged} />}
    </>
  );
}

function Stock({ user, onChanged }) {
  const stock = usePoll(() => get("/api/ops/retailer/stock?limit=200"), [], 8000);
  const [serial, setSerial] = useState("");
  const [err, setErr] = useState("");
  const act = useAction((s) => post("/api/ops/retailer/sell", { serial_no: s }));
  const sell = async (s) => {
    const v = (s || serial).trim().toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(v)) { setErr("Type a Pack ID of 4 to 20 letters and digits."); return; }
    setErr("");
    const r = await act.run(v);
    if (r) { stock.reload(); onChanged(); }
  };
  const r = act.result;
  return (
    <>
      <div className="field">
        <label htmlFor="sell">Sell a pack</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="sell" className={`input mono ${err ? "bad" : ""}`} value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} placeholder="Pack ID" />
          <Button className="primary" busy={act.busy} onClick={() => sell()}>Sell to customer</Button>
        </div>
        <span className="hint">Or press Sell next to a pack below. A Pack ID that was already sold is refused.</span>
        {err && <span className="err">{err}</span>}
      </div>
      <ErrorBox error={act.error} />
      {r && r.sold && <Done>Pack {r.serial_no} sold to a customer.</Done>}
      {r && !r.sold && (
        <Note kind="bad">
          <b>Sale refused: Pack {r.serial_no} was already sold once.</b>
          <div className="small" style={{ marginTop: 4 }}>A second sale of the same Pack ID means a copied code. Nothing was sold, and a SOLD_TWICE flag was saved{r.anomaly_flagged ? "" : " (not saved this time)"}.</div>
        </Note>
      )}
      {stock.error && <ErrorBox error={stock.error} />}
      {stock.loading && !stock.data && <Loading />}
      {stock.data && (
        <>
          <p className="small muted" style={{ margin: "14px 0 8px" }}>{stock.data.count} pack(s) on the shelf at {user.participant_name}.</p>
          {stock.data.items.length === 0 ? <div className="empty">No packs in stock.</div> : (
            <table className="table">
              <thead><tr><th>Pack ID</th><th>Medicine</th><th>Batch</th><th>Expires</th><th /></tr></thead>
              <tbody>
                {stock.data.items.map((p) => (
                  <tr key={p.serial_no}>
                    <td className="mono">{p.serial_no}</td>
                    <td>{p.brand_name} <span className="muted">{p.strength}</span></td>
                    <td className="mono small">{p.batch_no}</td>
                    <td className="small">{fmtDate(p.expiry_date)}</td>
                    <td style={{ textAlign: "right" }}><button className="btn small" disabled={act.busy} onClick={() => sell(p.serial_no)}>Sell</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}

/* Operations desk (app or admin): quality approval, distributor-to-pharmacy
   dispatch (the distributor login may only receive), and recalls. */
export function Desk({ graph, latestPack, onChanged }) {
  const [tab, setTab] = useState("approve");
  return (
    <>
      <div className="tabs" role="tablist">
        {[["approve", "Approve batches"], ["dispatch", "Send to a pharmacy"], ["recall", "Recall a batch"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "approve" && <Approve onChanged={onChanged} />}
      {tab === "dispatch" && <DeskDispatch graph={graph} latestPack={latestPack} onChanged={onChanged} />}
      {tab === "recall" && <Recall onChanged={onChanged} />}
    </>
  );
}

function Approve({ onChanged }) {
  const list = usePoll(() => get("/api/ops/desk/pending-batches"), [], 5000);
  const act = useAction((id) => post(`/api/ops/desk/batches/${id}/approve`));
  const approve = async (id) => { const r = await act.run(id); if (r) { list.reload(); onChanged(); } };
  return (
    <>
      <p className="small muted" style={{ marginBottom: 10 }}>A new batch stays PENDING until quality control approves it. Only then can its packs be made.</p>
      <ErrorBox error={list.error || act.error} />
      {act.result && <Done>Batch #{act.result.batch_id} approved. The manufacturer can now make its packs.</Done>}
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && <div className="empty">No batch is waiting for approval.</div>}
      {list.data && list.data.items.length > 0 && (
        <table className="table">
          <thead><tr><th>Batch</th><th>Medicine</th><th>Manufacturer</th><th>Packs</th><th /></tr></thead>
          <tbody>
            {list.data.items.map((b) => (
              <tr key={b.batch_id}>
                <td className="mono">{b.batch_no}<div className="muted small">#{b.batch_id}</div></td>
                <td>{b.brand_name}</td>
                <td>{b.manufacturer_name}</td>
                <td>{b.quantity}</td>
                <td style={{ textAlign: "right" }}><Button className="small primary" busy={act.busy} onClick={() => approve(b.batch_id)}>Approve</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function DeskDispatch({ graph, latestPack, onChanged }) {
  const distributors = useMemo(() => ((graph && graph.nodes) || []).filter((n) => n.participant_type === "DISTRIBUTOR"), [graph]);
  const preferred = latestPack && latestPack.pack && latestPack.pack.owner_type === "DISTRIBUTOR" ? String(latestPack.pack.current_owner) : "";
  const [from, setFrom] = useState(preferred || (distributors.find((d) => d.has_workspace) || distributors[0] || {}).participant_id || "");
  const [onlyLatest, setOnlyLatest] = useState(true);
  const batchId = latestPack && latestPack.batch ? latestPack.batch.batch_id : null;
  const stock = usePoll(
    () => (from ? get(`/api/graph/packs/summary${qs({ current_owner: from, status: "IN_STOCK", batch_id: onlyLatest ? batchId : undefined, limit: 100 })}`) : Promise.resolve(null)),
    [from, onlyLatest, batchId],
  );
  const pharmacies = useMemo(() => ((graph && graph.edges) || [])
    .filter((e) => e.stage === "D_R" && e.from_participant === Number(from))
    .map((e) => ({ id: e.to_participant, name: e.to_name })), [graph, from]);
  const [to, setTo] = useState("");
  const [picked, setPicked] = useState([]);
  const [errs, setErrs] = useState({});
  const act = useAction((body) => post("/api/ops/desk/shipments/dispatch", body));

  const submit = async () => {
    const er = {};
    if (!to) er.to = "Choose the pharmacy.";
    if (!picked.length) er.picked = "Tick at least one pack.";
    setErrs(er);
    if (Object.keys(er).length) return;
    const r = await act.run({ from_participant_id: Number(from), to_participant_id: Number(to), serials: picked });
    if (r) { setPicked([]); stock.reload(); onChanged(); }
  };
  const items = (stock.data && stock.data.items) || [];

  return (
    <>
      <p className="small muted" style={{ marginBottom: 10 }}>
        The distributor login can only receive, so the desk sends its packs on to a pharmacy.
      </p>
      <div className="row">
        <div className="field">
          <label htmlFor="dfrom">From distributor</label>
          <select id="dfrom" className="input" value={from} onChange={(e) => { setFrom(e.target.value); setTo(""); setPicked([]); }}>
            {distributors.map((d) => <option key={d.participant_id} value={d.participant_id}>{d.label}, {d.city}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dto">To pharmacy</label>
          <select id="dto" className={`input ${errs.to ? "bad" : ""}`} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose a pharmacy</option>
            {pharmacies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span className="hint">Only pharmacies this distributor supplies.</span>
          {errs.to && <span className="err">{errs.to}</span>}
        </div>
      </div>
      {batchId && (
        <label className="small" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input type="checkbox" checked={onlyLatest} onChange={(e) => { setOnlyLatest(e.target.checked); setPicked([]); }} />
          Only packs of the demonstrated batch ({latestPack.batch.batch_no})
        </label>
      )}
      <div className="field">
        <label>Packs in this distributor's stock</label>
        {items.length > 0 && (
          <button type="button" className="linkbtn small" onClick={() => setPicked(picked.length === items.length ? [] : items.map((p) => p.serial_no))}>
            {picked.length === items.length ? "Clear all" : `Tick all ${items.length}`}
          </button>
        )}
        {stock.loading && <Loading lines={2} />}
        {stock.error && <ErrorBox error={stock.error} />}
        {!stock.loading && items.length === 0 && <div className="empty">No packs in stock here{onlyLatest ? " from that batch. Receive the shipment first." : "."}</div>}
        {items.length > 0 && (
          <div className={`checklist ${errs.picked ? "bad" : ""}`}>
            {items.map((p) => (
              <label key={p.serial_no} className="small">
                <input type="checkbox" checked={picked.includes(p.serial_no)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.serial_no] : picked.filter((x) => x !== p.serial_no))} />
                <span className="mono">{p.serial_no}</span><span className="muted">{p.brand_name}, {p.batch_no}</span>
              </label>
            ))}
          </div>
        )}
        {errs.picked && <span className="err">{errs.picked}</span>}
      </div>
      <ErrorBox error={act.error} />
      {act.result && <Done>Shipment #{act.result.shipment_id} is on its way to the pharmacy with {act.result.dispatched_count} pack(s).</Done>}
      <Button className="primary" busy={act.busy} onClick={submit} disabled={!items.length}>Dispatch to pharmacy</Button>
    </>
  );
}

function Recall({ onChanged }) {
  const [id, setId] = useState("");
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState("");
  const act = useAction((b) => post(`/api/ops/desk/batches/${b}/recall`));
  const submit = async () => {
    if (!/^\d+$/.test(id)) { setErr("Type the batch number shown as #, like 153."); return; }
    if (!ok) { setErr("Tick the box to confirm the recall."); return; }
    setErr("");
    const r = await act.run(id);
    if (r) onChanged();
  };
  const r = act.result;
  return (
    <>
      <p className="small muted" style={{ marginBottom: 10 }}>A recall follows the batch through every handover and stops every pack that is not sold yet.</p>
      <div className="field" style={{ maxWidth: 240 }}>
        <label htmlFor="rb">Batch #</label>
        <input id="rb" className={`input mono ${err && !/^\d+$/.test(id) ? "bad" : ""}`} value={id} onChange={(e) => setId(e.target.value.trim())} inputMode="numeric" />
      </div>
      <label className="small" style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        I understand every unsold pack of this batch will be recalled.
      </label>
      {err && <div className="err small" style={{ marginBottom: 8 }}>{err}</div>}
      <ErrorBox error={act.error} />
      {r && (
        <>
          <Done>Batch #{r.batch_id} recalled.</Done>
          <table className="table">
            <thead><tr><th>Reached</th><th>Type</th><th>Recalled there</th><th>Already sold</th></tr></thead>
            <tbody>
              {r.affected_participants.map((p) => (
                <tr key={p.participant_id}><td>{p.name}</td><td>{String(p.participant_type).toLowerCase()}</td><td>{p.packs_recalled_here}</td><td>{p.packs_already_sold}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {!r && <Button className="danger" busy={act.busy} onClick={submit}>Recall batch</Button>}
    </>
  );
}
