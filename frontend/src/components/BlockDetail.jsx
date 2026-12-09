import { get } from "../api";
import { usePoll } from "../hooks";
import { BLOCK_LABEL } from "./BlockChain";
import { Drawer, ErrorBox, Loading, fmtTime } from "./ui";
import { useIntegrity } from "../context";

/* Every stored field of one ledger block, read from GET /api/ledger/blocks/{index}.
   packBlock (optional) is the same block as the pack endpoint returned it, which
   carries the records that belong to the pack being viewed. */
export default function BlockDetail({ index, packBlock, onClose }) {
  const open = index !== null && index !== undefined;
  const { report } = useIntegrity();
  const q = usePoll(() => (open ? get(`/api/ledger/blocks/${index}?item_limit=25`) : Promise.resolve(null)), [index]);
  const b = q.data;
  const findings = (report && report.findings || []).filter((f) => f.affected_block_index === index);
  const bad = (b && b.integrity_status === "INTEGRITY_FAILED") || findings.length > 0;

  return (
    <Drawer open={open} onClose={onClose} wide
      title={b ? `Block #${b.block_index}: ${BLOCK_LABEL[b.block_type] || b.block_type}` : `Block #${index}`}
      subtitle={b ? `Sealed ${fmtTime(b.timestamp)}. Reference ${b.ref_key}.` : null}>
      {q.loading && <Loading lines={6} />}
      <ErrorBox error={q.error} />
      {b && (
        <>
          <div className={`notice ${bad ? "bad" : "ok"}`} style={{ marginBottom: 16 }}>
            {bad
              ? <><b>This block failed the integrity check.</b> What is stored no longer matches what was sealed.</>
              : <><b>This block checks out.</b> Its hash matches its contents and it links to the block before it.</>}
            {findings.map((f, i) => (
              <div key={i} className="small" style={{ marginTop: 6 }}>{f.message}</div>
            ))}
          </div>

          <h3 className="section-title">Hashes</h3>
          <dl className="kv">
            <dt>Stored block hash</dt><dd className="mono">{b.block_hash}</dd>
            <dt>Recalculated now</dt>
            <dd className="mono" style={{ color: b.block_hash_valid ? "inherit" : "var(--stamp)" }}>{b.recomputed_block_hash}</dd>
            <dt>Previous block hash</dt><dd className="mono">{b.prev_block_hash}</dd>
            <dt>Link to block #{b.prev_block_context?.prev_block_index ?? "—"}</dt>
            <dd>{b.prev_block_context?.prev_link_valid ? "Matches the previous block" : <b style={{ color: "var(--stamp)" }}>Does not match the previous block</b>}</dd>
          </dl>

          {b.context && b.context.data && (
            <>
              <h3 className="section-title">What this block records</h3>
              <dl className="kv">
                {Object.entries(b.context.data).map(([k, v]) => (
                  <FieldRow key={k} k={k} v={v} />
                ))}
              </dl>
            </>
          )}

          {packBlock && packBlock.relevant_items && (
            <>
              <h3 className="section-title">Records for this pack ({packBlock.relevant_items_count} of {packBlock.total_items_count})</h3>
              <Items items={packBlock.relevant_items} />
              {packBlock.total_items_count > packBlock.relevant_items_count && (
                <p className="small muted" style={{ marginTop: 8 }}>
                  This block is shared: it also seals {packBlock.total_items_count - packBlock.relevant_items_count} record(s) of other packs moved at the same time.
                </p>
              )}
            </>
          )}

          <h3 className="section-title">All records in the block ({b.items_count})</h3>
          <Items items={b.items} />
          {b.items_count > (b.items || []).length && (
            <p className="small muted" style={{ marginTop: 8 }}>Showing the first {(b.items || []).length}.</p>
          )}
        </>
      )}
    </Drawer>
  );
}

function FieldRow({ k, v }) {
  const label = k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  let shown = v;
  if (v === null || v === undefined) shown = "—";
  else if (/time|date/.test(k)) shown = fmtTime(v);
  else if (typeof v === "object") shown = JSON.stringify(v);
  return <><dt>{label}</dt><dd>{String(shown)}</dd></>;
}

function Items({ items }) {
  if (!items || !items.length) return <div className="empty">No records.</div>;
  return (
    <table className="table">
      <thead><tr><th>Kind</th><th>Record</th><th>Event</th><th>Hash</th></tr></thead>
      <tbody>
        {items.map((it, i) => (
          <tr key={i}>
            <td>{it.kind}</td>
            <td className="mono">{it.serial_no || `#${it.id}`}</td>
            <td>{it.event_type ? it.event_type.toLowerCase() : "—"}</td>
            <td className="mono small" style={{ overflowWrap: "anywhere" }}>{it.hash}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
