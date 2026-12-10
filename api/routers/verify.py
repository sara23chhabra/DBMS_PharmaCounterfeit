# Public consumer verification endpoints wrapping ledger/verify.py
import re
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from api.auth import SessionRecord, require_roles
from api.config import DEMO_MODE
from api.db import get_mongo_db, serialize_row, serialize_rows, system_cursor
from api.errors import APIError
from ledger.verify import verify as run_core_verify

router = APIRouter(prefix="/api/verify", tags=["Consumer Verification"])

SERIAL_RE = re.compile(r"^[A-Z0-9]{4,20}$")
CITY_RE = re.compile(r"^[A-Za-z][A-Za-z .'-]{1,59}$")

LEDGER_REASON_PREFIXES = (
    "Serial has no MANUFACTURED",
    "SQL event hash mismatch",
    "Ledger event hash mismatch",
    "Event ",
    "Previous hash mismatch",
    "Block hash mismatch",
    "Unexpected block index",
)


class ConsumerVerifyRequest(BaseModel):
    serial_no: str
    city: str | None = None


def _execute_verification(serial_no: str, city: str | None = None) -> dict[str, Any]:
    cleaned = serial_no.strip().upper()
    if not cleaned or not SERIAL_RE.match(cleaned):
        raise APIError(
            400,
            "INVALID_SERIAL_FORMAT",
            "Pack ID (serial_no) must be 4-20 uppercase letters or digits.",
        )
    # The city is required: a sold pack is judged by how far it is checked from where it was sold
    city = (city or "").strip()
    if not CITY_RE.match(city):
        raise APIError(
            400,
            "CITY_REQUIRED",
            "Choose the city where you are checking this pack.",
        )

    # Call ledger.verify.verify() directly without altering its return contract
    raw = run_core_verify(serial_no=cleaned, city=city)
    verification = {
        "serial_no": raw["serial_no"],
        "verdict": raw["verdict"],
        "reasons": list(raw["reasons"]),
        "route": serialize_rows(raw["route"]),
    }

    pack_info = None
    medicine_info = None
    batch_info = None
    manufacturer_info = None
    event_sync_map: dict[int, bool] = {}

    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT pk.serial_no, pk.status AS pack_status,
                   pk.current_owner, owner.name AS owner_name, owner.participant_type AS owner_type,
                   b.batch_id, b.batch_no, b.mfg_date, b.expiry_date, b.qc_status,
                   b.ledger_synced AS batch_ledger_synced,
                   d.drug_id, d.brand_name, d.generic_name, d.strength,
                   d.dosage_form, d.units_per_pack, d.gtin, d.pack_price,
                   m.participant_id AS manufacturer_id, m.name AS manufacturer_name,
                   m.city AS manufacturer_city, m.state AS manufacturer_state,
                   m.license_status AS manufacturer_license_status
            FROM pack pk
            JOIN batch b ON b.batch_id = pk.batch_id
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant m ON m.participant_id = b.manufacturer_id
            JOIN participant owner ON owner.participant_id = pk.current_owner
            WHERE pk.serial_no = %s
            """,
            (cleaned,),
        )
        row = cur.fetchone()
        if row:
            exp_date = row["expiry_date"]
            is_expired = bool(exp_date and exp_date < date.today())
            r = serialize_row(row)

            pack_info = {
                "serial_no": r["serial_no"],
                "exists": True,
                "status": r["pack_status"],
                "current_owner": r["current_owner"],
                "owner_name": r["owner_name"],
                "owner_type": r["owner_type"],
            }
            medicine_info = {
                "drug_id": r["drug_id"],
                "brand_name": r["brand_name"],
                "generic_name": r["generic_name"],
                "strength": r["strength"],
                "dosage_form": r["dosage_form"],
                "units_per_pack": r["units_per_pack"],
                "gtin": r["gtin"],
                "pack_price": r["pack_price"],
            }
            batch_info = {
                "batch_id": r["batch_id"],
                "batch_no": r["batch_no"],
                "mfg_date": r["mfg_date"],
                "expiry_date": r["expiry_date"],
                "is_expired": is_expired,
                "qc_status": r["qc_status"],
                "ledger_synced": bool(r["batch_ledger_synced"]),
            }
            manufacturer_info = {
                "participant_id": r["manufacturer_id"],
                "name": r["manufacturer_name"],
                "city": r["manufacturer_city"],
                "state": r["manufacturer_state"],
                "license_status": r["manufacturer_license_status"],
            }

            cur.execute(
                "SELECT event_id, ledger_synced FROM trace_event WHERE serial_no = %s",
                (cleaned,),
            )
            for er in cur.fetchall():
                event_sync_map[int(er["event_id"])] = bool(er["ledger_synced"])

    # Gather MongoDB block indices and scan count for this serial
    mongo_db = get_mongo_db()
    pack_blocks = list(
        mongo_db["ledger_blocks"]
        .find({"items.serial_no": cleaned}, {"_id": 0, "block_index": 1, "block_type": 1, "items": 1})
        .sort("block_index", 1)
    )
    event_to_block: dict[int, int] = {}
    for blk in pack_blocks:
        for it in blk.get("items", []):
            if it.get("kind") == "event" and it.get("serial_no") == cleaned:
                event_to_block[int(it["id"])] = int(blk["block_index"])

    total_scans = mongo_db["scan_logs"].count_documents({"serial_no": cleaned})

    # Build timeline from verification.route
    timeline: list[dict[str, Any]] = []
    unsealed_count = 0
    for step in verification["route"]:
        eid = int(step["event_id"])
        synced = event_sync_map.get(eid, False)
        if not synced:
            unsealed_count += 1
        timeline.append(
            {
                "event_id": eid,
                "event_type": step["event_type"],
                "event_time": step["event_time"],
                "shipment_id": step["shipment_id"],
                "sender_name": step["sender_name"],
                "sender_city": step["sender_city"],
                "receiver_name": step["receiver_name"],
                "receiver_city": step["receiver_city"],
                "ledger_synced": synced,
                "block_index": event_to_block.get(eid),
            }
        )

    ledger_warnings = [
        reason for reason in verification["reasons"] if reason.startswith(LEDGER_REASON_PREFIXES)
    ]

    return {
        "serial_no": cleaned,
        "verification": verification,
        "pack": pack_info,
        "medicine": medicine_info,
        "batch": batch_info,
        "manufacturer": manufacturer_info,
        "timeline": timeline,
        "ledger_verification": {
            "ledger_note": "Verified against the simulated hash-linked ledger in MongoDB.",
            "chain_and_hashes_valid": len(ledger_warnings) == 0,
            "total_pack_blocks": len(pack_blocks),
            "block_indices": [int(b["block_index"]) for b in pack_blocks],
            "sealed_events": len(timeline) - unsealed_count,
            "unsealed_events": unsealed_count,
            "warnings": ledger_warnings,
        },
        "scan_info": {
            "total_scans_recorded": total_scans,
            "checked_from_city": city,
        },
        # Where and when the pack was sold, so the buyer can recognise their own purchase
        "sale": serialize_row(raw["sale"]) if raw.get("sale") else None,
    }


@router.get("/{serial_no}")
def verify_pack_get(
    serial_no: str,
    city: str | None = Query(None, description="City where the consumer is checking the pack (required)"),
) -> dict[str, Any]:
    return _execute_verification(serial_no=serial_no, city=city)


@router.post("")
def verify_pack_post(payload: ConsumerVerifyRequest) -> dict[str, Any]:
    return _execute_verification(serial_no=payload.serial_no, city=payload.city)


@router.delete("/demo/scan-logs/{serial_no}")
def reset_demo_scan_logs(
    serial_no: str,
    _session: SessionRecord = Depends(require_roles("role_admin")),
) -> dict[str, Any]:
    # Demo-only helper to clear scan_logs for one pack between rehearsals (requires DEMO_MODE=true)
    if not DEMO_MODE:
        raise APIError(
            403,
            "DEMO_MODE_DISABLED",
            "Scan-log reset is disabled unless DEMO_MODE=true is configured on the server.",
        )
    cleaned = serial_no.strip().upper()
    if not cleaned or not SERIAL_RE.match(cleaned):
        raise APIError(
            400,
            "INVALID_SERIAL_FORMAT",
            "Pack ID (serial_no) must be 4-20 uppercase letters or digits.",
        )
    mongo_db = get_mongo_db()
    res = mongo_db["scan_logs"].delete_many({"serial_no": cleaned})
    return {
        "serial_no": cleaned,
        "deleted_scans": int(res.deleted_count),
    }