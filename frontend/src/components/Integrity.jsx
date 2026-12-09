import { Link } from "react-router-dom";
import { useIntegrity } from "../context";
import { short } from "./ui";

const CATEGORY = {
  CHAIN_BROKEN: "The chain is broken",
  HASH_MISMATCH: "A record no longer matches its sealed hash",
  LEDGER_MISSING: "A record is not sealed in the ledger",
};

/*
  The integrity banner. It shows only what the backend's last check reported
  (GET /api/integrity/status), and clears only when that check passes.
  props: packBlocks — Set of block indices in the pack being viewed, so the
  banner can say when the affected block is outside this pack's journey.
*/
export default function IntegrityBanner({ packBlocks, compact, onShowBlock }) {
  const { report } = useIntegrity();
  if (!report) return null;
  if (report.passed) {
    if (compact) return null;
    return (
      <div className="notice ok" role="status">
        <b>Ledger verified.</b> Every sealed record matches its hash and the chain is unbroken.
        <span className="muted small"> Last check {new Date(report.checked_at).toLocaleTimeString()}.</span>
      </div>
    );
  }
  const affected = report.affected_block_indices || [];
  const outside = packBlocks && affected.filter((i) => !packBlocks.has(i));
  return (
    <div className="notice bad" role="alert">
      <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
        <b style={{ fontSize: "1.05rem" }}>Tampering detected.</b>
        <span>
          {report.counts.total} problem{report.counts.total === 1 ? "" : "s"} found
          {affected.length > 0 && <> in block{affected.length > 1 ? "s" : ""} {affected.map((i) => `#${i}`).join(", ")}</>}.
        </span>
        {compact && <Link to="/ledger">See it on the ledger</Link>}
      </div>
      {!compact && (
        <ul style={{ margin: "10px 0 0", paddingLeft: 18 }}>
          {report.findings.slice(0, 6).map((f, i) => (
            <li key={i} style={{ marginBottom: 6 }}>
              <b>{CATEGORY[f.category] || f.category}:</b> {f.message}
              {f.expected_hash && f.actual_hash && (
                <div className="small mono" style={{ marginTop: 2 }}>
                  expected {short(f.expected_hash, 16)}, found {short(f.actual_hash, 16)}
                </div>
              )}
              {onShowBlock && f.affected_block_index !== null && f.affected_block_index !== undefined && (
                <button className="btn ghost small" onClick={() => onShowBlock(f.affected_block_index)}>Open block #{f.affected_block_index}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!compact && outside && outside.length > 0 && (
        <div className="small" style={{ marginTop: 6 }}>
          Block {outside.map((i) => `#${i}`).join(", ")} is not part of this pack's journey, so this pack's own blocks still look intact.
        </div>
      )}
    </div>
  );
}
