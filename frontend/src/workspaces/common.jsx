import { useEffect, useMemo, useState } from "react";
import { get, post } from "../api";
import { usePoll, useAction } from "../hooks";
import { Button, ErrorBox, Loading, fmtTime } from "../components/ui";

export function Note({ children, kind = "" }) {
  return <div className={`notice ${kind}`} style={{ margin: "12px 0" }}>{children}</div>;
}

// A success result says what happened in MySQL and that sealing follows.
export function Done({ children }) {
  return (
    <Note kind="ok">
      <b>{children}</b>
      <div className="small" style={{ marginTop: 4 }}>Recorded in MySQL. The ledger seals it in the background in a moment.</div>
    </Note>
  );
}

/*
  Receive a shipment: used by the distributor and the retailer workspaces.
  listPath / receivePath are the role's own endpoints, so MySQL checks that the
  shipment is really addressed to the logged-in participant.
*/
export function ReceiveShipments({ listPath, receivePath, emptyText, onChanged }) {
  const list = usePoll(() => get(listPath), [listPath], 6000);
  const [openId, setOpenId] = useState(null);
  const [last, setLast] = useState(null); // kept here so it survives the list refresh
  const shipments = (list.data && list.data.items) || [];
  const current = shipments.find((s) => s.shipment_id === openId) || null;

  useEffect(() => { if (!openId && shipments.length) setOpenId(shipments[0].shipment_id); }, [shipments.length]); // eslint-disable-line

  return (
    <div>
      <ErrorBox error={list.error} />
      {last && <ReceiptResult r={last} />}
      {list.loading && !list.data && <Loading />}
      {list.data && shipments.length === 0 && <div className="empty">{emptyText}</div>}
      {shipments.length > 0 && (
        <table className="table" style={{ marginBottom: 14 }}>
          <thead><tr><th>Shipment</th><th>From</th><th>Packs</th><th>Sent</th></tr></thead>
          <tbody>
            {shipments.map((s) => (
              <tr key={s.shipment_id} className={`clickable ${s.shipment_id === openId ? "selected" : ""}`} onClick={() => setOpenId(s.shipment_id)}>
                <td className="mono">#{s.shipment_id}</td>
                <td>{s.sender_name}<div className="muted small">{s.sender_city}</div></td>
                <td>{s.pack_count}</td>
                <td className="small">{fmtTime(s.ship_time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {current && (
        <ReceiveForm key={current.shipment_id} shipment={current} receivePath={receivePath}
          onDone={(r) => { setLast(r); setOpenId(null); list.reload(); onChanged && onChanged(); }} />
      )}
    </div>
  );
}

function ReceiveForm({ shipment, receivePath, onDone }) {
  const serials = shipment.items.map((i) => i.serial_no);
  const [checked, setChecked] = useState(() => new Set(serials));
  const [extra, setExtra] = useState("");
  const [err, setErr] = useState("");
  const act = useAction((body) => post(receivePath.replace("{id}", shipment.shipment_id), body));
  const extras = useMemo(() => extra.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean), [extra]);

  const toggle = (s) => setChecked((c) => { const n = new Set(c); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const submit = async () => {
    const bad = extras.filter((s) => !/^[A-Z0-9]{4,20}$/.test(s));
    if (bad.length) { setErr(`Not a valid Pack ID: ${bad.join(", ")}`); return; }
    if (!checked.size && !extras.length) { setErr("Tick at least one pack that arrived."); return; }
    setErr("");
    const r = await act.run({ serials: [...checked, ...extras] });
    if (r) onDone(r.receipt);
  };

  return (
    <div className="panel panel-pad" style={{ background: "var(--paper)" }}>
      <h3>Shipment #{shipment.shipment_id} from {shipment.sender_name}</h3>
      <p className="small muted" style={{ margin: "4px 0 12px" }}>Tick each pack that is in the box. Untick any that is missing.</p>
      <label className="small" style={{ display: "flex", gap: 8, marginBottom: 6 }}>
        <input type="checkbox" checked={checked.size === serials.length} onChange={(e) => setChecked(e.target.checked ? new Set(serials) : new Set())} />
        <b>All {serials.length} packs</b>
      </label>
      <div className="checklist">
        {shipment.items.map((i) => (
          <label key={i.serial_no} className="small">
            <input type="checkbox" checked={checked.has(i.serial_no)} onChange={() => toggle(i.serial_no)} />
            <span className="mono">{i.serial_no}</span>
            <span className="muted">{i.brand_name}, batch {i.batch_no}</span>
          </label>
        ))}
      </div>
      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="extra">Other Pack IDs found in the box (optional)</label>
        <input id="extra" className="input mono" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Separate with commas" />
        <span className="hint">A pack that was not on the dispatch list, or one no factory made, is recorded and flagged.</span>
        {err && <span className="err">{err}</span>}
      </div>
      <ErrorBox error={act.error} />
      <Button className="primary" busy={act.busy} onClick={submit}>Confirm receipt</Button>
    </div>
  );
}

function ReceiptResult({ r }) {
  if (r.status === "PARTIAL") return (
    <Note kind="warn">
      <b>Shipment #{r.shipment_id} recorded as partial.</b>
      <div className="small" style={{ marginTop: 4 }}>
        Received {r.received}, missing {r.missing}, unknown Pack IDs {r.unknown_serials}, packs not on the list {r.extra_serials}.
        Each problem was saved as an anomaly flag for investigation.
      </div>
    </Note>
  );
  return <Done>All {r.received} pack(s) received. Shipment #{r.shipment_id} is complete.</Done>;
}
