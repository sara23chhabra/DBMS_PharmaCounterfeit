# Non-GUI integrity reconciliation, tamper simulation, and revert service
import contextlib
import io
import json
import os
import threading
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

from api.auth import SessionRecord
from api.config import TAMPER_BACKUP_PATH
from api.db import get_mongo_db, system_cursor, user_cursor
from api.errors import APIError
from common.hashing import GENESIS_HASH, batch_hash, block_hash, event_hash, lot_hash

_integrity_lock = threading.Lock()
_cached_report: dict[str, Any] | None = None


def _jsonable(record: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in record.items():
        if isinstance(v, (datetime, date, Decimal)):
            out[k] = str(v)
        else:
            out[k] = v
    return out


def _read_backup() -> dict[str, Any]:
    if not TAMPER_BACKUP_PATH.exists():
        return {}
    try:
        return json.loads(TAMPER_BACKUP_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _write_backup_atomic(state: dict[str, Any]) -> None:
    # Write to a temp file in the same directory and atomically replace
    if not state:
        if TAMPER_BACKUP_PATH.exists():
            TAMPER_BACKUP_PATH.unlink()
        return
    TAMPER_BACKUP_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = Path(f"{TAMPER_BACKUP_PATH}.tmp.{os.getpid()}")
    tmp_path.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.replace(tmp_path, TAMPER_BACKUP_PATH)


def get_tamper_state_summary() -> dict[str, Any]:
    state = _read_backup()
    sql_state = state.get("sql")
    block_state = state.get("block")
    return {
        "any_tampered": bool(sql_state or block_state),
        "mysql_tampered": bool(sql_state),
        "mysql_targets": (
            {
                "event_id": sql_state["event"]["event_id"],
                "lot_id": sql_state["lot"]["lot_id"],
                "batch_id": sql_state["batch"]["batch_id"],
            }
            if sql_state
            else None
        ),
        "mongo_block_tampered": bool(block_state),
        "tampered_block_index": block_state["block_index"] if block_state else None,
    }


def _captured(fn, *args, **kwargs):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        val = fn(*args, **kwargs)
    return val, buf.getvalue()


def _enrich_findings(raw_findings: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[int]]:
    if not raw_findings:
        return [], []

    col = get_mongo_db()["ledger_blocks"]

    # Pre-fetch blocks referenced directly by CHAIN_BROKEN or indirectly by kind+id
    chain_indices = {int(f["block_index"]) for f in raw_findings if f.get("block_index") is not None}
    needed_indices = set(chain_indices) | {i - 1 for i in chain_indices if i > 0}
    block_by_index: dict[int, dict[str, Any]] = {}
    if needed_indices:
        for doc in col.find({"block_index": {"$in": sorted(needed_indices)}}, {"_id": 0}):
            block_by_index[int(doc["block_index"])] = doc

    # Map (kind, id) findings to their Mongo block_index and stored ledger item hash
    item_ids_by_kind: dict[str, set[int]] = {"lot": set(), "batch": set(), "event": set()}
    for f in raw_findings:
        k = f.get("kind")
        fid = f.get("id")
        if k in item_ids_by_kind and fid is not None:
            item_ids_by_kind[k].add(int(fid))

    item_block_map: dict[tuple[str, int], dict[str, Any]] = {}
    all_item_ids = sorted(set().union(*item_ids_by_kind.values()))
    if all_item_ids:
        for doc in col.find({"items.id": {"$in": all_item_ids}}, {"_id": 0, "block_index": 1, "items": 1}):
            bidx = int(doc["block_index"])
            for it in doc.get("items", []):
                k = it.get("kind")
                iid = it.get("id")
                if k in item_ids_by_kind and iid in item_ids_by_kind[k]:
                    item_block_map[(k, int(iid))] = {
                        "block_index": bidx,
                        "ledger_item_hash": it.get("hash"),
                    }

    # Recompute expected MySQL hashes for HASH_MISMATCH findings
    recomputed_sql: dict[tuple[str, int], tuple[str | None, str | None]] = {}
    with system_cursor(dictionary=True) as (_conn, cur):
        for lot_id in item_ids_by_kind["lot"]:
            cur.execute(
                """
                SELECT lot_id, lot_no, material_name, quantity_sent_kg, quantity_received_kg,
                       supplier_id, manufacturer_id, received_date, coa_verified, lot_hash
                FROM material_lot WHERE lot_id = %s
                """,
                (lot_id,),
            )
            r = cur.fetchone()
            if r:
                calc = lot_hash(
                    r["lot_id"], r["lot_no"], r["material_name"],
                    r["quantity_sent_kg"], r["quantity_received_kg"],
                    r["supplier_id"], r["manufacturer_id"],
                    r["received_date"], r["coa_verified"],
                )
                recomputed_sql[("lot", lot_id)] = (r["lot_hash"], calc)

        for batch_id in item_ids_by_kind["batch"]:
            cur.execute(
                """
                SELECT batch_id, drug_id, manufacturer_id, batch_no, mfg_date,
                       expiry_date, quantity, batch_hash
                FROM batch WHERE batch_id = %s
                """,
                (batch_id,),
            )
            r = cur.fetchone()
            if r:
                cur.execute("SELECT lot_id FROM batch_material WHERE batch_id = %s ORDER BY lot_id", (batch_id,))
                lids = [x["lot_id"] for x in cur.fetchall()]
                calc = batch_hash(
                    r["batch_id"], r["drug_id"], r["manufacturer_id"],
                    r["batch_no"], r["mfg_date"], r["expiry_date"],
                    r["quantity"], lids,
                )
                recomputed_sql[("batch", batch_id)] = (r["batch_hash"], calc)

        for event_id in item_ids_by_kind["event"]:
            cur.execute(
                """
                SELECT e.event_id, e.serial_no, e.event_type, e.shipment_id, e.event_time, e.event_hash,
                       CASE WHEN e.shipment_id IS NOT NULL THEN l.from_participant ELSE b.manufacturer_id END AS from_id,
                       CASE WHEN e.shipment_id IS NOT NULL THEN l.to_participant
                            WHEN e.event_type = 'RECALLED' THEN p.current_owner
                            ELSE b.manufacturer_id END AS to_id
                FROM trace_event e
                LEFT JOIN shipment s ON s.shipment_id = e.shipment_id
                LEFT JOIN link l ON l.link_id = s.link_id
                LEFT JOIN pack p ON p.serial_no = e.serial_no
                LEFT JOIN batch b ON b.batch_id = p.batch_id
                WHERE e.event_id = %s
                """,
                (event_id,),
            )
            r = cur.fetchone()
            if r:
                calc = event_hash(
                    r["event_id"], r["serial_no"], r["event_type"],
                    r["from_id"], r["to_id"], r["shipment_id"], r["event_time"],
                )
                recomputed_sql[("event", event_id)] = (r["event_hash"], calc)

    enriched: list[dict[str, Any]] = []
    affected_blocks: set[int] = set()

    for f in raw_findings:
        ftype = f.get("type", "UNKNOWN")
        kind = f.get("kind")
        fid = int(f["id"]) if f.get("id") is not None else None
        bidx = int(f["block_index"]) if f.get("block_index") is not None else None
        expected_h: str | None = None
        actual_h: str | None = None

        if ftype == "CHAIN_BROKEN" and bidx is not None:
            affected_blocks.add(bidx)
            doc = block_by_index.get(bidx)
            if doc:
                msg = f.get("message", "")
                if "Previous hash mismatch" in msg:
                    prev_doc = block_by_index.get(bidx - 1)
                    expected_h = GENESIS_HASH if bidx == 0 else (prev_doc["block_hash"] if prev_doc else None)
                    actual_h = doc.get("prev_block_hash")
                elif "Block hash mismatch" in msg:
                    item_hashes = [it.get("hash", "") for it in doc.get("items", [])]
                    expected_h = block_hash(
                        bidx, doc.get("timestamp"), doc.get("block_type"),
                        item_hashes, doc.get("prev_block_hash"),
                    )
                    actual_h = doc.get("block_hash")

        elif kind in ("lot", "batch", "event") and fid is not None:
            binfo = item_block_map.get((kind, fid))
            if binfo:
                bidx = binfo["block_index"]
                affected_blocks.add(bidx)
            if ftype == "HASH_MISMATCH":
                stored_sql_h, calc_h = recomputed_sql.get((kind, fid), (None, None))
                if "Ledger hash mismatch" in f.get("message", "") and binfo:
                    expected_h = calc_h
                    actual_h = binfo.get("ledger_item_hash")
                else:
                    expected_h = stored_sql_h
                    actual_h = calc_h

        enriched.append(
            {
                "category": ftype,
                "kind": kind or "block",
                "record_id": fid,
                "affected_block_index": bidx,
                "expected_hash": expected_h,
                "actual_hash": actual_h,
                "message": f.get("message", ""),
            }
        )

    return enriched, sorted(affected_blocks)


def run_structured_reconciliation() -> dict[str, Any]:
    global _cached_report
    from ledger.reconcile import run_reconciliation

    with _integrity_lock:
        raw_findings, _log = _captured(run_reconciliation)
        enriched, affected_blocks = _enrich_findings(raw_findings)

        counts = {
            "CHAIN_BROKEN": sum(1 for f in enriched if f["category"] == "CHAIN_BROKEN"),
            "HASH_MISMATCH": sum(1 for f in enriched if f["category"] == "HASH_MISMATCH"),
            "LEDGER_MISSING": sum(1 for f in enriched if f["category"] == "LEDGER_MISSING"),
            "total": len(enriched),
        }

        report = {
            "passed": len(enriched) == 0,
            "status": "PASSED" if len(enriched) == 0 else "FAILED",
            "checked_at": datetime.now(timezone.utc).isoformat(),
            "counts": counts,
            "affected_block_indices": affected_blocks,
            "findings": enriched,
            "tamper_state": get_tamper_state_summary(),
        }
        _cached_report = report
        return report


def get_integrity_status(refresh: bool = False) -> dict[str, Any]:
    if refresh or _cached_report is None:
        return run_structured_reconciliation()
    # Keep tamper_state fresh even on cached read
    snapshot = dict(_cached_report)
    snapshot["tamper_state"] = get_tamper_state_summary()
    return snapshot


def tamper_mysql(session: SessionRecord) -> dict[str, Any]:
    from ledger import tamper_demo

    with _integrity_lock:
        state = _read_backup()
        if state.get("sql"):
            raise APIError(
                409,
                "ALREADY_TAMPERED",
                "MySQL records are already tampered. Revert tampering before tampering again.",
            )

        with system_cursor(dictionary=True) as (_sconn, scur):
            event, lot, batch = tamper_demo.get_demo_records(scur)

        # Save backup BEFORE mutating MySQL so original values cannot be lost
        previous_state = dict(state)
        state["sql"] = {
            "event": _jsonable(event),
            "lot": _jsonable(lot),
            "batch": _jsonable(batch),
        }
        _write_backup_atomic(state)

        try:
            with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
                _captured(tamper_demo.tamper_records, cur, event, lot, batch)
                conn.commit()
                cur.execute("SET @tamper_demo = NULL")
        except Exception:
            _write_backup_atomic(previous_state)
            raise

    report = run_structured_reconciliation()
    return {
        "action": "TAMPER_MYSQL",
        "tampered_records": {
            "event_id": int(event["event_id"]),
            "lot_id": int(lot["lot_id"]),
            "batch_id": int(batch["batch_id"]),
        },
        "integrity": report,
    }


def tamper_mongo_block(block_index: int = 0) -> dict[str, Any]:
    with _integrity_lock:
        state = _read_backup()
        if state.get("block"):
            raise APIError(
                409,
                "BLOCK_ALREADY_TAMPERED",
                f"Block {state['block']['block_index']} is already tampered. Revert tampering first.",
            )

        col = get_mongo_db()["ledger_blocks"]
        block = col.find_one({"block_index": block_index})
        if not block:
            raise APIError(404, "BLOCK_NOT_FOUND", f"Ledger block {block_index} does not exist.")
        if not block.get("items"):
            raise APIError(400, "BLOCK_HAS_NO_ITEMS", f"Ledger block {block_index} has no items to tamper.")

        original_hash = block["items"][0]["hash"]
        previous_state = dict(state)
        state["block"] = {
            "block_index": int(block_index),
            "item_index": 0,
            "original_hash": original_hash,
        }
        # Save backup atomically BEFORE mutating MongoDB
        _write_backup_atomic(state)

        try:
            col.update_one(
                {"block_index": int(block_index)},
                {"$set": {"items.0.hash": "f" * 64}},
            )
        except Exception:
            _write_backup_atomic(previous_state)
            raise

    report = run_structured_reconciliation()
    return {
        "action": "TAMPER_MONGO_BLOCK",
        "tampered_block_index": int(block_index),
        "integrity": report,
    }


def revert_tampering(
    session: SessionRecord,
    target: str = "all",
    block_index: int | None = None,
) -> dict[str, Any]:
    from ledger import tamper_demo

    reverted_mysql = False
    reverted_block: int | None = None

    with _integrity_lock:
        state = _read_backup()

        if target in ("all", "mysql") and state.get("sql"):
            s = state["sql"]
            with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
                cur.execute("SET @tamper_demo = 1")
                _captured(tamper_demo.restore_records, cur, s["event"], s["lot"], s["batch"])
                conn.commit()
            del state["sql"]
            _write_backup_atomic(state)
            reverted_mysql = True

        if target in ("all", "block") and state.get("block"):
            b = state["block"]
            recorded_idx = int(b["block_index"])
            if block_index is not None and int(block_index) != recorded_idx:
                raise APIError(
                    409,
                    "TAMPERED_BLOCK_MISMATCH",
                    f"Requested restore for block {block_index}, but block {recorded_idx} is the tampered block.",
                    {"tampered_block_index": recorded_idx},
                )
            item_idx = int(b.get("item_index", 0))
            orig_hash = b.get("original_hash") or b.get("hash")
            get_mongo_db()["ledger_blocks"].update_one(
                {"block_index": recorded_idx},
                {"$set": {f"items.{item_idx}.hash": orig_hash}},
            )
            del state["block"]
            _write_backup_atomic(state)
            reverted_block = recorded_idx

    # Always re-verify after revert; warning clears only if real verification now passes
    report = run_structured_reconciliation()
    return {
        "action": "REVERT_TAMPERING",
        "reverted_mysql": reverted_mysql,
        "reverted_block_index": reverted_block,
        "integrity": report,
    }