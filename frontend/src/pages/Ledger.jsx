import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { get, post, qs } from "../api";
import { usePoll, useAction } from "../hooks";
import { useIntegrity, useToast } from "../context";
import BlockChain, { BLOCK_LABEL } from "../components/BlockChain";
import BlockDetail from "../components/BlockDetail";
import IntegrityBanner from "../components/Integrity";
import { Button, ErrorBox, LedgerBadge, Loading, fmtTime, short } from "../components/ui";
import "./ledger.css";

export default function Ledger() {
  const [params, setParams] = useSearchParams();
  const serial = params.get("pack");
  const tab = params.get("tab") || "pack";
  const setTab = (t) => { const p = new URLSearchParams(params); p.set("tab", t); setParams(p); };
  const choosePack = (s) => { const p = new URLSearchParams(); if (s) p.set("pack", s); setParams(p); };
  const [detail, setDetail] = useState(null);

  return (
    <div className="wrap">
      <div className="ledger-head">
        <div>
          <h1>Ledger explorer</h1>
          <p className="muted" style={{ marginTop: 8, maxWidth: 660 }}>
            Every record is sealed into a simulated hash-linked ledger in MongoDB. Each block stores the hash of the one
            before it, so changing any sealed record breaks the chain from that point on.
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {[["pack", "This pack"], ["deliveries", "Previous deliveries"], ["all", "Full ledger"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "pack" && <PackView serial={serial} onBackToLatest={() => choosePack(null)} onOpenBlock={setDetail} />}
      {tab === "deliveries" && <Deliveries current={serial} onPick={(s) => choosePack(s)} />}
      {tab === "all" && <AllBlocks onOpenBlock={(b) => setDetail({ index: b.block_index })} />}
      <BlockDetail index={detail ? detail.index : null} packBlock={detail ? detail.packBlock : null} onClose={() => setDetail(null)} />
    </div>
  );
}

/* ---------------- one pack's journey ---------------- */
function PackView({ serial, onBackToLatest, onOpenBlock }) {
  const integrity = useIntegrity();
  const toast = useToast();
  const pack = usePoll(
    () => (serial ? get(`/api/ledger/packs/${encodeURIComponent(serial)}`) : get("/api/ledger/latest-pack")),
    [serial],
    (d) => (d && d.sync_summary && !d.sync_summary.is_fully_synced ? 3000 : 8000),
  );
  // a new integrity result changes which blocks fail: refetch the pack with it
  const checkedAt = integrity.report && integrity.report.checked_at;
  useEffect(() => { if (checkedAt) pack.reload(); }, [checkedAt]); // eslint-disable-line

  const seal = useAction(() => post("/api/ledger/seal"));
  const sealNow = async () => {
    const r = await seal.run();
    if (r) { toast(r.seal_result.sealed ? "Sealed. New records are now in the ledger." : "Nothing new to seal.", "ok"); pack.reload(); }
  };

  const d = pack.data;
  const affected = useMemo(() => new Set((integrity.report && integrity.report.affected_block_indices) || []), [integrity.report]);
  const packBlocks = useMemo(() => new Set((d && d.blocks || []).map((b) => b.block_index)), [d]);

  if (pack.loading && !d) return <div className="panel panel-pad"><Loading lines={5} /></div>;
  if (pack.error && !d) {
    return pack.error.code === "NO_PACKS_AVAILABLE"
      ? <div className="empty panel">No pack has been made yet. Register a batch and make its packs on the supply-chain page.</div>
      : <ErrorBox error={pack.error} />;
  }
  if (!d) return null;

  const stages = dedupeStages(d.stages);
  const pending = stages.filter((s) => s.status === "PENDING_SYNC" || s.ledger_synced === false);

  return (
    <>
      <IntegrityBanner packBlocks={packBlocks} onShowBlock={(i) => onOpenBlock({ index: i })} />
      <section className="pack-card panel" aria-label="Pack being shown">
        <div className="pack-id">
          <span className="muted small">{serial ? "Pack you selected" : "Currently demonstrated pack"}</span>
          <span className="serial mono">{d.serial_no}</span>
          {serial && <button className="btn ghost small" onClick={onBackToLatest}>Show the latest pack instead</button>}
        </div>
        <dl className="pack-facts">
          <div><dt>Medicine</dt><dd>{d.medicine ? `${d.medicine.brand_name} (${d.medicine.generic_name})` : "—"}</dd></div>
          <div><dt>Batch</dt><dd className="mono">{d.batch ? d.batch.batch_no : "—"}</dd></div>
          <div><dt>Made by</dt><dd>{d.manufacturer ? d.manufacturer.name : "—"}</dd></div>
          <div><dt>Now</dt><dd>{d.current_stage_label}</dd></div>
          <div><dt>Ledger</dt><dd><LedgerBadge status={d.ledger_status} /></dd></div>
        </dl>
      </section>

      <ol className="stepper" aria-label="Stages recorded so far">
        {stages.map((s, i) => (
          <li key={s.stage_code + s.event_id} className={`${i === stages.length - 1 ? "current" : ""} ${s.status === "PENDING_SYNC" ? "pending" : ""} ${affected.has(s.block_index) ? "bad" : ""}`}>
            <span className="step-dot" aria-hidden="true">{i + 1}</span>
            <span className="step-label">{s.label}</span>
            <span className="step-meta">{fmtTime(s.event_time)}</span>
            {s.to_name && s.event_type !== "MANUFACTURED" && <span className="step-meta">{s.event_type === "DISPATCHED" ? "to" : "at"} {s.to_name}</span>}
          </li>
        ))}
      </ol>

      <div className="chain-head">
        <h2>Hash-linked blocks</h2>
        <span className="muted small">
          {d.sync_summary.sealed_events} of {d.sync_summary.total_events} events sealed
        </span>
        {!d.sync_summary.is_fully_synced && (
          <Button className="small" busy={seal.busy} onClick={sealNow}>Seal now</Button>
        )}
      </div>
      <ErrorBox error={seal.error} />
      {d.blocks.length === 0 && pending.length === 0
        ? <div className="empty panel">This pack has no sealed blocks yet.</div>
        : <BlockChain blocks={d.blocks} pending={pending} affected={affected}
            onSelect={(b) => onOpenBlock({ index: b.block_index, packBlock: b })} />}
      <p className="small muted" style={{ marginTop: 4 }}>
        Click a block to see every stored field. Blocks are shown only once they are sealed; packs moved together share a block.
      </p>
    </>
  );
}

// stage 4 has two events (dispatched to retailer, received by retailer); keep each event once
function dedupeStages(stages = []) {
  const seen = new Set();
  return stages.filter((s) => { const k = s.event_id; if (seen.has(k)) return false; seen.add(k); return true; });
}

/* ---------------- previous deliveries ---------------- */
function Deliveries({ current, onPick }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [inTransit, setInTransit] = useState(false);
  const [offset, setOffset] = useState(0);
  const limit = 15;
  const list = usePoll(() => get(`/api/ledger/packs${qs({ include_in_transit: inTransit, search: q, limit, offset })}`), [q, inTransit, offset], 10000);
  const d = list.data;

  return (
    <div className="panel panel-pad">
      <div className="row" style={{ alignItems: "flex-end", marginBottom: 6 }}>
        <form className="field" style={{ flex: "1 1 260px", marginBottom: 0 }} onSubmit={(e) => { e.preventDefault(); setOffset(0); setQ(search.trim().toUpperCase()); }}>
          <label htmlFor="ps">Find a pack</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input id="ps" className="input mono" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pack ID" />
            <button className="btn" type="submit">Search</button>
          </div>
        </form>
        <label className="small" style={{ display: "flex", gap: 8, alignItems: "center", paddingBottom: 10 }}>
          <input type="checkbox" checked={inTransit} onChange={(e) => { setOffset(0); setInTransit(e.target.checked); }} />
          Include packs not yet sold
        </label>
      </div>
      <p className="small muted" style={{ margin: "6px 0 12px" }}>
        {inTransit ? "Every pack, newest activity first." : "Packs that reached a customer (sold), newest first. Pick one to see its whole chain."}
      </p>
      <ErrorBox error={list.error} />
      {!d && list.loading && <Loading lines={6} />}
      {d && d.items.length === 0 && <div className="empty">No packs match.</div>}
      {d && d.items.length > 0 && (
        <>
          <table className="table">
            <thead><tr><th>Pack ID</th><th>Medicine</th><th>Batch</th><th>Made by</th><th>Last stage</th><th>Ledger</th></tr></thead>
            <tbody>
              {d.items.map((p, i) => (
                <tr key={p.serial_no} className={`clickable ${p.serial_no === current ? "selected" : ""}`} onClick={() => onPick(p.serial_no)}
                  tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onPick(p.serial_no)}>
                  <td className="mono">{p.serial_no}{offset === 0 && i === 0 && !q && <span className="badge teal" style={{ marginLeft: 8 }}>Latest</span>}</td>
                  <td>{p.medicine.brand_name} <span className="muted">{p.medicine.strength}</span></td>
                  <td className="mono small">{p.batch_no}</td>
                  <td>{p.manufacturer_name}</td>
                  <td>{p.final_recorded_stage_label}<div className="muted small">{fmtTime(p.last_event_time)}</div></td>
                  <td><LedgerBadge status={p.ledger_integrity_status === "INTEGRITY_FAILED" ? "INTEGRITY_FAILED" : p.ledger_sync_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager total={d.total} offset={offset} limit={limit} onChange={setOffset} />
        </>
      )}
    </div>
  );
}

function Pager({ total, offset, limit, onChange }) {
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="pager">
      <span className="muted small">{total.toLocaleString()} in total, page {page.toLocaleString()} of {pages.toLocaleString()}</span>
      <button className="btn small" disabled={page <= 1} onClick={() => onChange(offset - limit)}>Newer</button>
      <button className="btn small" disabled={page >= pages} onClick={() => onChange(offset + limit)}>Older</button>
    </div>
  );
}

/* ---------------- the full ledger ---------------- */
function AllBlocks({ onOpenBlock }) {
  const integrity = useIntegrity();
  const [page, setPage] = useState(1);
  const [type, setType] = useState("");
  const [jump, setJump] = useState("");
  const [jumpErr, setJumpErr] = useState("");
  const list = usePoll(() => get(`/api/ledger/blocks${qs({ page, page_size: 20, block_type: type, order: "desc" })}`), [page, type], 10000);
  const d = list.data;
  const affected = new Set((integrity.report && integrity.report.affected_block_indices) || []);

  const doJump = (e) => {
    e.preventDefault();
    if (!/^\d+$/.test(jump.trim())) { setJumpErr("Type a block number, like 120."); return; }
    setJumpErr("");
    onOpenBlock({ block_index: Number(jump) });
  };

  return (
    <div className="panel panel-pad">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ flex: "0 1 260px" }}>
          <label htmlFor="bt">Block type</label>
          <select id="bt" className="input" value={type} onChange={(e) => { setPage(1); setType(e.target.value); }}>
            <option value="">All types</option>
            {Object.entries(BLOCK_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <form className="field" style={{ flex: "0 1 260px" }} onSubmit={doJump}>
          <label htmlFor="bj">Open block number</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input id="bj" className={`input mono ${jumpErr ? "bad" : ""}`} value={jump} onChange={(e) => setJump(e.target.value)} inputMode="numeric" />
            <button className="btn" type="submit">Open</button>
          </div>
          {jumpErr && <span className="err">{jumpErr}</span>}
        </form>
      </div>
      <ErrorBox error={list.error} />
      {!d && list.loading && <Loading lines={8} />}
      {d && (
        <>
          <p className="small muted" style={{ marginBottom: 10 }}>{d.ledger_note} {d.total_blocks.toLocaleString()} blocks, newest first.</p>
          <table className="table">
            <thead><tr><th>Block</th><th>Type</th><th>Sealed</th><th>Records</th><th>Hash</th><th>Previous hash</th><th>Check</th></tr></thead>
            <tbody>
              {d.items.map((b) => {
                const bad = !b.block_hash_valid || affected.has(b.block_index);
                return (
                  <tr key={b.block_index} className="clickable" onClick={() => onOpenBlock(b)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpenBlock(b)}>
                    <td className="mono">#{b.block_index}</td>
                    <td>{BLOCK_LABEL[b.block_type] || b.block_type}</td>
                    <td className="small">{fmtTime(b.timestamp)}</td>
                    <td>{b.items_count}</td>
                    <td className="mono small">{short(b.block_hash)}</td>
                    <td className="mono small">{short(b.prev_block_hash)}</td>
                    <td><span className={`badge ${bad ? "bad" : "ok"}`}>{bad ? "Failed" : "Verified"}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="pager">
            <span className="muted small">Page {d.page.toLocaleString()} of {d.total_pages.toLocaleString()}</span>
            <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
            <button className="btn small" disabled={page >= d.total_pages} onClick={() => setPage(page + 1)}>Older</button>
          </div>
        </>
      )}
    </div>
  );
}

