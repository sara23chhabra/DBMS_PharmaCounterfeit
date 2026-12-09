import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { fmtTime, short } from "./ui";
import "./blockchain.css";

export const BLOCK_LABEL = {
  LOT_RECEIPT: "Raw material received",
  PRODUCTION: "Production",
  DISPATCH: "Dispatch",
  RECEIPT: "Receipt",
  SALE: "Sale",
  RECALL: "Recall",
};

/*
  A pack's ledger journey: one ticket per real block, in chain order, joined by
  its hash link. Only blocks the backend returned are drawn. Events the backend
  lists as not yet sealed get a dashed placeholder that is clearly not a block.

  props
    blocks      blocks[] from /api/ledger/packs/{serial} (or latest-pack)
    pending     stages[] whose status is PENDING_SYNC (not sealed yet)
    affected    Set of block_index values that failed the integrity check
    selected    block_index currently open
    onSelect    (block) => void
*/
export default function BlockChain({ blocks, pending = [], affected, selected, onSelect }) {
  // Bring the first tampered block into view, since the strip scrolls sideways.
  const ref = useRef(null);
  const badKey = blocks.filter((b) => b.integrity_status === "INTEGRITY_FAILED" || (affected && affected.has(b.block_index))).map((b) => b.block_index).join(",");
  useEffect(() => {
    const el = ref.current && ref.current.querySelector(".ticket.bad");
    if (el) el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [badKey]);
  const list = [...(blocks || [])].sort((a, b) => a.block_index - b.block_index);
  const isBad = (b) => b.integrity_status === "INTEGRITY_FAILED" || (affected && affected.has(b.block_index));

  return (
    <div className="chain" ref={ref} role="list" aria-label="Ledger blocks for this pack">
      <AnimatePresence initial={false}>
        {list.map((b, i) => {
          const prev = list[i - 1];
          const gap = prev ? b.block_index - prev.block_index - 1 : 0;
          const bad = isBad(b);
          const linkBroken = bad || (prev && isBad(prev)) || (b.prev_block_context && b.prev_block_context.prev_link_valid === false);
          return (
            <motion.div key={b.block_index} className="chain-item" role="listitem" layout
              initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.6, ease: "easeOut" }}>
              {i > 0 && <Link broken={linkBroken} gap={gap} />}
              <Ticket block={b} bad={bad} selected={selected === b.block_index} onClick={() => onSelect && onSelect(b)} />
            </motion.div>
          );
        })}
        {pending.map((s) => (
          <motion.div key={`pending-${s.event_id}`} className="chain-item" role="listitem" layout
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {list.length > 0 && <Link pending />}
            <div className="ticket pending">
              <div className="ticket-type">Waiting to be sealed</div>
              <div className="ticket-title">{s.label}</div>
              <div className="ticket-meta">Recorded in MySQL {fmtTime(s.event_time)}. The ledger writer adds it to the next block.</div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Link({ broken, gap = 0, pending }) {
  return (
    <div className={`link ${broken ? "broken" : ""} ${pending ? "pending" : ""}`} aria-hidden={!broken && !gap}>
      <span className="perf" />
      {broken && <span className="tear-label">link broken</span>}
      {!broken && gap > 0 && <span className="gap-label">{gap.toLocaleString()} other block{gap > 1 ? "s" : ""}</span>}
    </div>
  );
}

function Ticket({ block, bad, selected, onClick }) {
  const total = block.total_items_count ?? block.items_count;
  const mine = block.relevant_items_count;
  return (
    <button className={`ticket ${bad ? "bad" : ""} ${selected ? "selected" : ""}`} onClick={onClick}
      aria-label={`Block ${block.block_index}, ${BLOCK_LABEL[block.block_type] || block.block_type}${bad ? ", integrity failed" : ""}`}>
      <div className="ticket-top">
        <span className="ticket-type">{BLOCK_LABEL[block.block_type] || block.block_type}</span>
        <span className="ticket-index">#{block.block_index}</span>
      </div>
      <div className="ticket-meta">{fmtTime(block.timestamp)}</div>
      <dl className="ticket-hashes">
        <dt>hash</dt><dd className="mono">{short(block.block_hash)}</dd>
        <dt>prev</dt><dd className="mono">{short(block.prev_block_hash)}</dd>
      </dl>
      <div className="ticket-foot">
        {mine !== undefined && total !== undefined && (
          <span>{mine === total ? `${total} record${total > 1 ? "s" : ""}` : `${mine} of ${total} records are this pack`}</span>
        )}
        <span className={`badge ${bad ? "bad" : "ok"}`}>{bad ? "Integrity failed" : "Verified"}</span>
      </div>
    </button>
  );
}
