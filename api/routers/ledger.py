# Read-only hash-linked ledger explorer, pack journey, sync status, and manual seal endpoints
import re
from typing import Any

from fastapi import APIRouter, Query

from api.db import get_mongo_db, serialize_row, serialize_rows, system_cursor
from api.errors import APIError
from api.services.ledger_trigger import get_seal_runtime_state, run_ledger_seal_sync
from common.hashing import GENESIS_HASH, block_hash as compute_block_hash

router = APIRouter(prefix="/api/ledger", tags=["Hash-Linked Ledger"])

_index_ensured = False


def _get_ledger_collection():
    global _index_ensured
    col = get_mongo_db()["ledger_blocks"]
    if not _index_ensured:
        try:
            col.create_index("items.serial_no")
        except Exception:
            pass
        _index_ensured = True
    return col


def _verify_block_hash(doc: dict[str, Any]) -> tuple[bool, str]:
    item_hashes = [it["hash"] for it in doc.get("items", [])]
    expected = compute_block_hash(
        doc["block_index"],
        doc["timestamp"],
        doc["block_type"],
        item_hashes,
        doc["prev_block_hash"],
    )
    return (expected == doc.get("block_hash"), expected)


def _derive_event_stage(ev: dict[str, Any]) -> tuple[str, str]:
    etype = ev["event_type"]
    if etype == "MANUFACTURED":
        return ("STAGE_1_PRODUCED", "Pack Manufactured")
    if etype == "DISPATCHED":
        if ev.get("to_type") == "DISTRIBUTOR":
            return ("STAGE_2_DISPATCHED_TO_DISTRIBUTOR", "Dispatched to Distributor")
        if ev.get("to_type") == "RETAILER":
            return ("STAGE_4_DISPATCHED_TO_RETAILER", "Dispatched to Retailer")
        return ("DISPATCHED", "Dispatched")
    if etype == "RECEIVED":
        if ev.get("to_type") == "DISTRIBUTOR":
            return ("STAGE_3_DISTRIBUTOR_RECEIVED", "Received by Distributor")
        if ev.get("to_type") == "RETAILER":
            return ("STAGE_4_RETAILER_RECEIVED", "Received by Retailer")
        return ("RECEIVED", "Received")
    if etype == "SOLD":
        return ("STAGE_5_SOLD", "Sold to Consumer")
    if etype == "RECALLED":
        return ("RECALLED", "Batch Recalled")
    return (etype, etype)


def _enrich_block_context(cur: Any, doc: dict[str, Any]) -> dict[str, Any]:
    ref_key = doc.get("ref_key", "")
    btype = doc.get("block_type", "")

    m_lot = re.match(r"^lot:(\d+)$", ref_key)
    if m_lot:
        cur.execute(
            """
            SELECT ml.lot_id, ml.lot_no, ml.material_name, ml.quantity_received_kg,
                   ml.received_date, ml.supplier_id, s.name AS supplier_name,
                   ml.manufacturer_id, m.name AS manufacturer_name
            FROM material_lot ml
            JOIN participant s ON s.participant_id = ml.supplier_id
            JOIN participant m ON m.participant_id = ml.manufacturer_id
            WHERE ml.lot_id = %s
            """,
            (int(m_lot.group(1)),),
        )
        row = cur.fetchone()
        return {"entity_type": "material_lot", "data": serialize_row(row) if row else None}

    m_batch = re.match(r"^(?:batch|recall):(\d+)", ref_key)
    if m_batch:
        cur.execute(
            """
            SELECT b.batch_id, b.batch_no, b.mfg_date, b.expiry_date, b.quantity, b.qc_status,
                   d.drug_id, d.brand_name, d.generic_name, d.strength,
                   m.participant_id AS manufacturer_id, m.name AS manufacturer_name, m.city AS manufacturer_city
            FROM batch b
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant m ON m.participant_id = b.manufacturer_id
            WHERE b.batch_id = %s
            """,
            (int(m_batch.group(1)),),
        )
        row = cur.fetchone()
        return {"entity_type": "batch", "data": serialize_row(row) if row else None}

    m_ship = re.match(r"^shipment:(\d+):[DR]$", ref_key)
    if m_ship:
        cur.execute(
            """
            SELECT sh.shipment_id, sh.status, sh.ship_time, sh.receive_time,
                   vl.link_type AS stage,
                   vl.from_participant, pf.name AS sender_name, pf.participant_type AS sender_type, pf.city AS sender_city,
                   vl.to_participant, pt.name AS receiver_name, pt.participant_type AS receiver_type, pt.city AS receiver_city
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            WHERE sh.shipment_id = %s
            """,
            (int(m_ship.group(1)),),
        )
        row = cur.fetchone()
        return {"entity_type": "shipment", "data": serialize_row(row) if row else None}

    if btype == "SALE":
        return {"entity_type": "sale_group", "data": {"sale_count": len(doc.get("items", []))}}

    return {"entity_type": "unknown", "data": None}


def _build_pack_ledger_response(serial_no: str) -> dict[str, Any]:
    col = _get_ledger_collection()

    with system_cursor(dictionary=True) as (_conn, cur):
        # 1. Pack + batch + drug + manufacturer metadata
        cur.execute(
            """
            SELECT pk.serial_no, pk.status AS pack_status,
                   pk.current_owner, owner.name AS owner_name, owner.participant_type AS owner_type,
                   b.batch_id, b.batch_no, b.mfg_date, b.expiry_date, b.qc_status, b.ledger_synced AS batch_ledger_synced,
                   d.drug_id, d.brand_name, d.generic_name, d.strength, d.dosage_form, d.gtin,
                   m.participant_id AS manufacturer_id, m.name AS manufacturer_name, m.city AS manufacturer_city, m.state AS manufacturer_state
            FROM pack pk
            JOIN batch b ON b.batch_id = pk.batch_id
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant m ON m.participant_id = b.manufacturer_id
            JOIN participant owner ON owner.participant_id = pk.current_owner
            WHERE pk.serial_no = %s
            """,
            (serial_no,),
        )
        pack_row = cur.fetchone()
        if not pack_row:
            raise APIError(404, "PACK_NOT_FOUND", f"Pack '{serial_no}' was not found.")
        pack_info = serialize_row(pack_row)

        # 2. All real MySQL trace_events for this pack in chronological order
        cur.execute(
            """
            SELECT te.event_id, te.serial_no, te.event_type, te.shipment_id,
                   te.event_time, te.event_hash, te.ledger_synced,
                   vl.link_type AS stage,
                   vl.from_participant, pf.name AS from_name, pf.participant_type AS from_type, pf.city AS from_city,
                   vl.to_participant, pt.name AS to_name, pt.participant_type AS to_type, pt.city AS to_city
            FROM trace_event te
            LEFT JOIN shipment sh ON sh.shipment_id = te.shipment_id
            LEFT JOIN v_link vl ON vl.link_id = sh.link_id
            LEFT JOIN participant pf ON pf.participant_id = vl.from_participant
            LEFT JOIN participant pt ON pt.participant_id = vl.to_participant
            WHERE te.serial_no = %s
            ORDER BY te.event_time ASC, te.event_id ASC
            """,
            (serial_no,),
        )
        events = serialize_rows(cur.fetchall())

        # 3. Query real MongoDB blocks referencing this serial_no (deduplicated by block_index)
        raw_docs = list(col.find({"items.serial_no": serial_no}, {"_id": 0}).sort("block_index", 1))

        # Fetch preceding blocks in one batch for prev_block_hash link verification
        prev_indices = sorted({d["block_index"] - 1 for d in raw_docs if d["block_index"] > 0})
        prev_hash_map: dict[int, str] = {}
        if prev_indices:
            for pdoc in col.find({"block_index": {"$in": prev_indices}}, {"_id": 0, "block_index": 1, "block_hash": 1}):
                prev_hash_map[int(pdoc["block_index"])] = pdoc["block_hash"]

        # Map event_id -> block_index and per-block integrity
        event_to_block: dict[int, int] = {}
        block_integrity_map: dict[int, bool] = {}
        formatted_blocks: list[dict[str, Any]] = []
        any_integrity_failed = False

        for doc in raw_docs:
            bidx = int(doc["block_index"])
            hash_valid, recomputed_hash = _verify_block_hash(doc)
            if bidx == 0:
                expected_prev = GENESIS_HASH
            else:
                expected_prev = prev_hash_map.get(bidx - 1)

            prev_link_valid = expected_prev is not None and doc.get("prev_block_hash") == expected_prev
            block_valid = hash_valid and prev_link_valid
            if not block_valid:
                any_integrity_failed = True
            block_integrity_map[bidx] = block_valid

            relevant_items: list[dict[str, Any]] = []
            for it in doc.get("items", []):
                if it.get("kind") == "event" and it.get("serial_no") == serial_no:
                    relevant_items.append(it)
                    event_to_block[int(it["id"])] = bidx
                elif it.get("kind") == "batch" and int(it.get("id", -1)) == int(pack_info["batch_id"]):
                    relevant_items.append(it)

            context = _enrich_block_context(cur, doc)

            formatted_blocks.append(
                {
                    "block_index": bidx,
                    "ref_key": doc.get("ref_key"),
                    "block_type": doc.get("block_type"),
                    "timestamp": doc.get("timestamp"),
                    "block_hash": doc.get("block_hash"),
                    "prev_block_hash": doc.get("prev_block_hash"),
                    "prev_block_context": {
                        "prev_block_index": bidx - 1 if bidx > 0 else None,
                        "expected_prev_hash": expected_prev,
                        "prev_link_valid": prev_link_valid,
                    },
                    "block_hash_valid": hash_valid,
                    "recomputed_block_hash": recomputed_hash,
                    "integrity_status": "VALID" if block_valid else "INTEGRITY_FAILED",
                    "total_items_count": len(doc.get("items", [])),
                    "relevant_items_count": len(relevant_items),
                    "relevant_items": relevant_items,
                    "context": context,
                }
            )

    # 4. Build progressive stages (only events that have actually happened in MySQL)
    stages: list[dict[str, Any]] = []
    unsealed_events: list[dict[str, Any]] = []

    for ev in events:
        stage_code, stage_label = _derive_event_stage(ev)
        ev_id = int(ev["event_id"])
        sealed_bidx = event_to_block.get(ev_id)
        is_synced = bool(ev["ledger_synced"])

        if sealed_bidx is not None:
            ev_status = "SEALED" if block_integrity_map.get(sealed_bidx, True) else "INTEGRITY_FAILED"
        elif is_synced:
            # Marked synced in MySQL but missing from MongoDB ledger
            ev_status = "INTEGRITY_FAILED"
            any_integrity_failed = True
        else:
            ev_status = "PENDING_SYNC"
            unsealed_events.append(
                {
                    "event_id": ev_id,
                    "event_type": ev["event_type"],
                    "stage_code": stage_code,
                    "stage_label": stage_label,
                    "event_time": ev["event_time"],
                    "shipment_id": ev["shipment_id"],
                }
            )

        stages.append(
            {
                "stage_code": stage_code,
                "label": stage_label,
                "event_id": ev_id,
                "event_type": ev["event_type"],
                "event_time": ev["event_time"],
                "shipment_id": ev["shipment_id"],
                "from_participant": ev["from_participant"],
                "from_name": ev["from_name"] or (pack_info["manufacturer_name"] if ev["event_type"] == "MANUFACTURED" else None),
                "to_participant": ev["to_participant"],
                "to_name": ev["to_name"] or (pack_info["manufacturer_name"] if ev["event_type"] == "MANUFACTURED" else None),
                "ledger_synced": is_synced,
                "block_index": sealed_bidx,
                "status": ev_status,
            }
        )

    delivered_to_consumer = any(ev["event_type"] == "SOLD" for ev in events)
    current_stage = stages[-1]["stage_code"] if stages else "MYSQL_ONLY"
    current_stage_label = stages[-1]["label"] if stages else "Recorded in MySQL"

    if any_integrity_failed:
        overall_ledger_status = "INTEGRITY_FAILED"
    elif unsealed_events:
        overall_ledger_status = "PENDING_SYNC"
    elif formatted_blocks:
        overall_ledger_status = "SEALED"
    else:
        overall_ledger_status = "MYSQL_ONLY"

    return {
        "serial_no": pack_info["serial_no"],
        "ledger_note": "Simulated hash-linked ledger stored in MongoDB (not a public blockchain).",
        "pack": {
            "serial_no": pack_info["serial_no"],
            "status": pack_info["pack_status"],
            "current_owner": pack_info["current_owner"],
            "owner_name": pack_info["owner_name"],
            "owner_type": pack_info["owner_type"],
            "delivered_to_consumer": delivered_to_consumer,
        },
        "medicine": {
            "drug_id": pack_info["drug_id"],
            "brand_name": pack_info["brand_name"],
            "generic_name": pack_info["generic_name"],
            "strength": pack_info["strength"],
            "dosage_form": pack_info["dosage_form"],
            "gtin": pack_info["gtin"],
        },
        "batch": {
            "batch_id": pack_info["batch_id"],
            "batch_no": pack_info["batch_no"],
            "mfg_date": pack_info["mfg_date"],
            "expiry_date": pack_info["expiry_date"],
            "qc_status": pack_info["qc_status"],
            "ledger_synced": bool(pack_info["batch_ledger_synced"]),
        },
        "manufacturer": {
            "participant_id": pack_info["manufacturer_id"],
            "name": pack_info["manufacturer_name"],
            "city": pack_info["manufacturer_city"],
            "state": pack_info["manufacturer_state"],
        },
        "current_stage": current_stage,
        "current_stage_label": current_stage_label,
        "ledger_status": overall_ledger_status,
        "sync_summary": {
            "total_events": len(events),
            "sealed_events": len(events) - len(unsealed_events),
            "pending_events": len(unsealed_events),
            "is_fully_synced": len(unsealed_events) == 0,
        },
        "stages": stages,
        "blocks": formatted_blocks,
        "unsealed_events": unsealed_events,
    }


@router.get("/status")
def get_ledger_status() -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute("SELECT COUNT(*) AS cnt FROM material_lot WHERE ledger_synced = 0")
        unsynced_lots = int(cur.fetchone()["cnt"])
        cur.execute("SELECT COUNT(*) AS cnt FROM batch WHERE ledger_synced = 0")
        unsynced_batches = int(cur.fetchone()["cnt"])
        cur.execute("SELECT COUNT(*) AS cnt FROM trace_event WHERE ledger_synced = 0")
        unsynced_events = int(cur.fetchone()["cnt"])

    col = _get_ledger_collection()
    total_blocks = col.count_documents({})
    latest = col.find_one({}, {"_id": 0, "block_index": 1, "block_hash": 1, "block_type": 1, "timestamp": 1}, sort=[("block_index", -1)])

    total_unsynced = unsynced_lots + unsynced_batches + unsynced_events
    return {
        "ledger_note": "Simulated hash-linked ledger stored in MongoDB.",
        "is_synced": total_unsynced == 0,
        "unsynced": {
            "lots": unsynced_lots,
            "batches": unsynced_batches,
            "events": unsynced_events,
            "total": total_unsynced,
        },
        "mongo_ledger": {
            "total_blocks": total_blocks,
            "latest_block_index": latest["block_index"] if latest else None,
            "latest_block_hash": latest["block_hash"] if latest else None,
            "latest_block_type": latest["block_type"] if latest else None,
            "latest_timestamp": latest["timestamp"] if latest else None,
        },
        "background_seal": get_seal_runtime_state(),
    }


@router.post("/seal")
def seal_ledger_now() -> dict[str, Any]:
    seal_result = run_ledger_seal_sync()
    status = get_ledger_status()
    return {
        "seal_result": seal_result,
        "status": status,
    }


@router.get("/latest-pack")
def get_latest_demo_pack() -> dict[str, Any]:
    # Deterministic selection: take the most recently manufactured batch, then the pack of that
    # batch with the most recent event of any type (event_time DESC, event_id DESC). Packs of one
    # batch share the same MANUFACTURED time, so this follows the pack that was actually moved
    # (dispatched, received, sold) instead of an untouched sibling.
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT te.serial_no, te.event_id, te.event_time
            FROM trace_event te
            JOIN pack pk ON pk.serial_no = te.serial_no
            WHERE pk.batch_id = (
                SELECT pk2.batch_id
                FROM trace_event t2
                JOIN pack pk2 ON pk2.serial_no = t2.serial_no
                WHERE t2.event_type = 'MANUFACTURED'
                ORDER BY t2.event_time DESC, t2.event_id DESC
                LIMIT 1
            )
            ORDER BY te.event_time DESC, te.event_id DESC
            LIMIT 1
            """
        )
        row = cur.fetchone()
    if not row:
        raise APIError(404, "NO_PACKS_AVAILABLE", "No manufactured packs exist in the database yet.")

    result = _build_pack_ledger_response(row["serial_no"])
    result["selection_rule"] = "latest manufactured batch, then its pack with the most recent event (event_time DESC, event_id DESC)"
    return result


@router.get("/packs/{serial_no}")
def get_pack_ledger_history(serial_no: str) -> dict[str, Any]:
    cleaned = serial_no.strip().upper()
    return _build_pack_ledger_response(cleaned)


@router.get("/packs")
def list_pack_journeys(
    include_in_transit: bool = Query(
        False,
        description="False (default) returns only delivered packs (with a SOLD event). True includes packs still in transit or in stock.",
    ),
    search: str | None = Query(None, description="Optional prefix filter on serial_no or batch_no"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    col = _get_ledger_collection()

    with system_cursor(dictionary=True) as (_conn, cur):
        where_clauses = ["1=1"]
        params: list[Any] = []

        if search and search.strip():
            term = f"{search.strip().upper()}%"
            where_clauses.append("(pk.serial_no LIKE %s OR b.batch_no LIKE %s)")
            params.extend([term, term])

        if not include_in_transit:
            # Delivered means SOLD to a consumer (pack has a SOLD event)
            where_sql = " AND ".join(where_clauses)
            cur.execute(
                f"""
                SELECT COUNT(DISTINCT te.serial_no) AS total
                FROM trace_event te
                JOIN pack pk ON pk.serial_no = te.serial_no
                JOIN batch b ON b.batch_id = pk.batch_id
                WHERE te.event_type = 'SOLD' AND {where_sql}
                """,
                params,
            )
            total = int(cur.fetchone()["total"])

            cur.execute(
                f"""
                SELECT
                    s_ev.serial_no,
                    s_ev.last_event_time,
                    s_ev.last_event_id,
                    pk.status AS pack_status,
                    b.batch_id,
                    b.batch_no,
                    d.brand_name,
                    d.generic_name,
                    d.strength,
                    m.participant_id AS manufacturer_id,
                    m.name AS manufacturer_name,
                    1 AS delivered_to_consumer
                FROM (
                    SELECT serial_no, MAX(event_time) AS last_event_time, MAX(event_id) AS last_event_id
                    FROM trace_event
                    WHERE event_type = 'SOLD'
                    GROUP BY serial_no
                ) s_ev
                JOIN pack pk ON pk.serial_no = s_ev.serial_no
                JOIN batch b ON b.batch_id = pk.batch_id
                JOIN drug d ON d.drug_id = b.drug_id
                JOIN participant m ON m.participant_id = b.manufacturer_id
                WHERE {where_sql}
                ORDER BY s_ev.last_event_time DESC, s_ev.last_event_id DESC
                LIMIT %s OFFSET %s
                """,
                [*params, limit, offset],
            )
            rows = serialize_rows(cur.fetchall())
        else:
            where_sql = " AND ".join(where_clauses)
            cur.execute(
                f"""
                SELECT COUNT(*) AS total
                FROM pack pk
                JOIN batch b ON b.batch_id = pk.batch_id
                WHERE {where_sql}
                """,
                params,
            )
            total = int(cur.fetchone()["total"])

            cur.execute(
                f"""
                SELECT
                    pk.serial_no,
                    ev_agg.last_event_time,
                    ev_agg.last_event_id,
                    ev_agg.has_sold AS delivered_to_consumer,
                    pk.status AS pack_status,
                    b.batch_id,
                    b.batch_no,
                    d.brand_name,
                    d.generic_name,
                    d.strength,
                    m.participant_id AS manufacturer_id,
                    m.name AS manufacturer_name
                FROM pack pk
                JOIN batch b ON b.batch_id = pk.batch_id
                JOIN drug d ON d.drug_id = b.drug_id
                JOIN participant m ON m.participant_id = b.manufacturer_id
                JOIN (
                    SELECT serial_no,
                           MAX(event_time) AS last_event_time,
                           MAX(event_id) AS last_event_id,
                           MAX(event_type = 'SOLD') AS has_sold
                    FROM trace_event
                    GROUP BY serial_no
                ) ev_agg ON ev_agg.serial_no = pk.serial_no
                WHERE {where_sql}
                ORDER BY ev_agg.last_event_time DESC, ev_agg.last_event_id DESC
                LIMIT %s OFFSET %s
                """,
                [*params, limit, offset],
            )
            rows = serialize_rows(cur.fetchall())

        if not rows:
            return {"total": total, "limit": limit, "offset": offset, "items": []}

        serials = [r["serial_no"] for r in rows]
        placeholders = ",".join(["%s"] * len(serials))

        # Fetch latest event details and unsynced counts for just these page items
        cur.execute(
            f"""
            SELECT te.serial_no,
                   SUM(te.ledger_synced = 0) AS unsynced_count,
                   COUNT(*) AS total_events
            FROM trace_event te
            WHERE te.serial_no IN ({placeholders})
            GROUP BY te.serial_no
            """,
            serials,
        )
        sync_map = {r["serial_no"]: r for r in cur.fetchall()}

        last_ids = [int(r["last_event_id"]) for r in rows if r.get("last_event_id")]
        stage_map: dict[str, tuple[str, str]] = {}
        if last_ids:
            id_placeholders = ",".join(["%s"] * len(last_ids))
            cur.execute(
                f"""
                SELECT te.serial_no, te.event_type, pt.participant_type AS to_type
                FROM trace_event te
                LEFT JOIN shipment sh ON sh.shipment_id = te.shipment_id
                LEFT JOIN link l ON l.link_id = sh.link_id
                LEFT JOIN participant pt ON pt.participant_id = l.to_participant
                WHERE te.event_id IN ({id_placeholders})
                """,
                last_ids,
            )
            for sr in cur.fetchall():
                stage_map[sr["serial_no"]] = _derive_event_stage(sr)

    # Check MongoDB block hash validity for these serials in one query
    block_docs = list(col.find({"items.serial_no": {"$in": serials}}, {"_id": 0}))
    serial_failed: dict[str, bool] = {s: False for s in serials}
    serial_has_block: dict[str, bool] = {s: False for s in serials}

    for doc in block_docs:
        valid, _ = _verify_block_hash(doc)
        touched = {it.get("serial_no") for it in doc.get("items", []) if it.get("serial_no") in serial_failed}
        for s in touched:
            serial_has_block[s] = True
            if not valid:
                serial_failed[s] = True

    items: list[dict[str, Any]] = []
    for r in rows:
        sno = r["serial_no"]
        sinfo = sync_map.get(sno, {"unsynced_count": 0, "total_events": 0})
        unsynced_cnt = int(sinfo["unsynced_count"] or 0)
        stage_code, stage_label = stage_map.get(sno, ("UNKNOWN", "Unknown"))

        if serial_failed.get(sno):
            integrity = "INTEGRITY_FAILED"
        elif unsynced_cnt > 0:
            integrity = "PENDING_SYNC"
        elif serial_has_block.get(sno):
            integrity = "VALID"
        else:
            integrity = "PENDING_SYNC"

        items.append(
            {
                "serial_no": sno,
                "medicine": {
                    "brand_name": r["brand_name"],
                    "generic_name": r["generic_name"],
                    "strength": r["strength"],
                },
                "batch_id": int(r["batch_id"]),
                "batch_no": r["batch_no"],
                "manufacturer_id": int(r["manufacturer_id"]),
                "manufacturer_name": r["manufacturer_name"],
                "final_recorded_stage": stage_code,
                "final_recorded_stage_label": stage_label,
                "delivered_to_consumer": bool(r["delivered_to_consumer"]),
                "pack_status": r["pack_status"],
                "last_event_time": r["last_event_time"],
                "ledger_sync_status": "SEALED" if unsynced_cnt == 0 else "PENDING_SYNC",
                "ledger_integrity_status": integrity,
            }
        )

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "include_in_transit": include_in_transit,
        "items": items,
    }


@router.get("/blocks")
def list_ledger_blocks(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    block_type: str | None = Query(
        None,
        description="Optional filter: LOT_RECEIPT, PRODUCTION, DISPATCH, RECEIPT, SALE, RECALL",
    ),
    order: str = Query("desc", pattern="^(asc|desc)$"),
) -> dict[str, Any]:
    col = _get_ledger_collection()
    query: dict[str, Any] = {}
    if block_type:
        query["block_type"] = block_type.upper()

    total_blocks = col.count_documents(query)
    sort_dir = -1 if order == "desc" else 1
    skip = (page - 1) * page_size

    docs = list(col.find(query, {"_id": 0}).sort("block_index", sort_dir).skip(skip).limit(page_size))

    items: list[dict[str, Any]] = []
    for doc in docs:
        hash_valid, _ = _verify_block_hash(doc)
        doc_items = doc.get("items", [])
        items.append(
            {
                "block_index": int(doc["block_index"]),
                "ref_key": doc.get("ref_key"),
                "block_type": doc.get("block_type"),
                "timestamp": doc.get("timestamp"),
                "prev_block_hash": doc.get("prev_block_hash"),
                "block_hash": doc.get("block_hash"),
                "items_count": len(doc_items),
                "items_preview": doc_items[:5],
                "block_hash_valid": hash_valid,
            }
        )

    total_pages = (total_blocks + page_size - 1) // page_size if total_blocks > 0 else 0
    return {
        "ledger_note": "Simulated hash-linked ledger stored in MongoDB.",
        "total_blocks": total_blocks,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": items,
    }


@router.get("/blocks/{block_index}")
def get_ledger_block_detail(
    block_index: int,
    item_limit: int = Query(50, ge=1, le=500),
    item_offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    col = _get_ledger_collection()
    doc = col.find_one({"block_index": block_index}, {"_id": 0})
    if not doc:
        raise APIError(404, "BLOCK_NOT_FOUND", f"Ledger block {block_index} does not exist.")

    hash_valid, recomputed_hash = _verify_block_hash(doc)

    if block_index == 0:
        expected_prev = GENESIS_HASH
    else:
        pdoc = col.find_one({"block_index": block_index - 1}, {"_id": 0, "block_hash": 1})
        expected_prev = pdoc["block_hash"] if pdoc else None

    prev_link_valid = expected_prev is not None and doc.get("prev_block_hash") == expected_prev

    with system_cursor(dictionary=True) as (_conn, cur):
        context = _enrich_block_context(cur, doc)

    all_items = doc.get("items", [])
    sliced_items = all_items[item_offset : item_offset + item_limit]

    return {
        "block_index": int(doc["block_index"]),
        "ref_key": doc.get("ref_key"),
        "block_type": doc.get("block_type"),
        "timestamp": doc.get("timestamp"),
        "block_hash": doc.get("block_hash"),
        "prev_block_hash": doc.get("prev_block_hash"),
        "prev_block_context": {
            "prev_block_index": block_index - 1 if block_index > 0 else None,
            "expected_prev_hash": expected_prev,
            "prev_link_valid": prev_link_valid,
        },
        "block_hash_valid": hash_valid,
        "recomputed_block_hash": recomputed_hash,
        "integrity_status": "VALID" if (hash_valid and prev_link_valid) else "INTEGRITY_FAILED",
        "context": context,
        "items_count": len(all_items),
        "item_limit": item_limit,
        "item_offset": item_offset,
        "items": sliced_items,
    }