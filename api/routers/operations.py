# Authenticated role-workspace endpoints for Manufacturer, Distributor, Retailer, and Operations Desk (App/Admin)
import re
from datetime import date
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel, Field

from api.auth import SessionRecord, require_roles
from api.db import serialize_row, serialize_rows, system_cursor, user_cursor
from api.errors import APIError
from api.services.ledger_trigger import schedule_ledger_seal

router = APIRouter(prefix="/api/ops", tags=["Workspace Operations"])

SERIAL_RE = re.compile(r"^[A-Z0-9]{4,20}$")
BATCH_NO_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{2,29}$")
MAX_PACKS_PER_BATCH = 2000


def _clean_serials(serials: list[str]) -> list[str]:
    cleaned = [s.strip().upper() for s in serials if s and s.strip()]
    if not cleaned:
        raise APIError(400, "NO_SERIALS", "Provide at least one serial number.")
    bad = [s for s in cleaned if not SERIAL_RE.match(s)]
    if bad:
        raise APIError(
            400,
            "INVALID_SERIAL_FORMAT",
            "Serial numbers must be 4-20 uppercase letters or digits.",
            {"invalid_serials": bad[:10]},
        )
    if len(set(cleaned)) != len(cleaned):
        raise APIError(400, "DUPLICATE_SERIALS", "Duplicate serial numbers were provided in the list.")
    return cleaned


def _fetch_stored_results(cur: Any) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for result in cur.stored_results():
        cols = list(result.column_names)
        for item in result.fetchall():
            if isinstance(item, dict):
                rows.append(serialize_row(item))
            else:
                rows.append(serialize_row(dict(zip(cols, item))))
    return rows

def _out_arg(res: Any, index: int) -> Any:
    # Handle mysql-connector-python returning dict (dictionary=True) or sequence from callproc
    if isinstance(res, dict):
        return list(res.values())[index]
    return res[index]

def _group_incoming_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[int, dict[str, Any]] = {}
    for r in rows:
        sid = int(r["shipment_id"])
        if sid not in grouped:
            grouped[sid] = {
                "shipment_id": sid,
                "link_id": r["link_id"],
                "stage": r["stage"],
                "from_participant": r["from_participant"],
                "sender_name": r["sender_name"],
                "sender_type": r["sender_type"],
                "sender_city": r["sender_city"],
                "to_participant": r["to_participant"],
                "receiver_name": r["receiver_name"],
                "receiver_type": r["receiver_type"],
                "ship_time": r["ship_time"],
                "receive_time": r["receive_time"],
                "status": r["shipment_status"],
                "pack_count": 0,
                "received_count": 0,
                "items": [],
            }
        grouped[sid]["items"].append(
            {
                "serial_no": r["serial_no"],
                "received": bool(r["item_received"]),
                "batch_id": r["batch_id"],
                "batch_no": r["batch_no"],
                "drug_id": r["drug_id"],
                "brand_name": r["brand_name"],
                "generic_name": r["generic_name"],
                "strength": r["strength"],
                "expiry_date": r["expiry_date"],
            }
        )
        grouped[sid]["pack_count"] += 1
        if r["item_received"]:
            grouped[sid]["received_count"] += 1

    return sorted(
        grouped.values(),
        key=lambda x: (x["ship_time"] or "", x["shipment_id"]),
        reverse=True,
    )


# Request schemas

class CreateBatchRequest(BaseModel):
    drug_id: int = Field(..., ge=1)
    batch_no: str
    mfg_date: date
    expiry_date: date
    quantity: int = Field(..., ge=1, le=MAX_PACKS_PER_BATCH)
    lot_ids: list[int] = Field(..., min_length=1)
    manufacturer_id: int | None = None


class DispatchRequest(BaseModel):
    to_participant_id: int = Field(..., ge=1)
    serials: list[str] = Field(..., min_length=1)
    from_participant_id: int | None = None


class ReceiveShipmentRequest(BaseModel):
    serials: list[str] = Field(..., min_length=1)


class SellPackRequest(BaseModel):
    serial_no: str
    retailer_id: int | None = None


# Manufacturer workspace endpoints

@router.get("/manufacturer/reference")
def manufacturer_reference(
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
    manufacturer_id: int | None = Query(None),
) -> dict[str, Any]:
    target_mfg = session.participant_id if session.participant_id is not None else manufacturer_id
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT drug_id, generic_name, brand_name, strength, dosage_form,
                   units_per_pack, gtin, pack_price, high_demand
            FROM drug
            ORDER BY brand_name, strength
            """
        )
        drugs = serialize_rows(cur.fetchall())

        distributors: list[dict[str, Any]] = []
        if target_mfg is not None:
            cur.execute(
                """
                SELECT vl.link_id, p.participant_id, p.name, p.city, p.state, p.license_status
                FROM v_link vl
                JOIN participant p ON p.participant_id = vl.to_participant
                WHERE vl.link_type = 'M_D' AND vl.from_participant = %s
                ORDER BY p.participant_id
                """,
                (target_mfg,),
            )
            distributors = serialize_rows(cur.fetchall())

    return {
        "manufacturer_id": target_mfg,
        "drugs": drugs,
        "linked_distributors": distributors,
    }


@router.get("/manufacturer/materials")
def manufacturer_materials(
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
    manufacturer_id: int | None = Query(None),
) -> dict[str, Any]:
    target_mfg = session.participant_id if session.participant_id is not None else manufacturer_id
    if target_mfg is None:
        raise APIError(400, "MANUFACTURER_ID_REQUIRED", "Specify manufacturer_id when using an admin/app account.")

    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT ml.lot_id, ml.lot_no, ml.material_name,
                   ml.quantity_sent_kg, ml.quantity_received_kg,
                   ml.supplier_id, s.name AS supplier_name, s.city AS supplier_city,
                   ml.manufacturer_id, ml.received_date, ml.coa_verified, ml.ledger_synced,
                   COUNT(bm.batch_id) AS used_in_batches
            FROM material_lot ml
            JOIN participant s ON s.participant_id = ml.supplier_id
            LEFT JOIN batch_material bm ON bm.lot_id = ml.lot_id
            WHERE ml.manufacturer_id = %s
            GROUP BY ml.lot_id, ml.lot_no, ml.material_name,
                     ml.quantity_sent_kg, ml.quantity_received_kg,
                     ml.supplier_id, s.name, s.city,
                     ml.manufacturer_id, ml.received_date, ml.coa_verified, ml.ledger_synced
            ORDER BY ml.received_date DESC, ml.lot_id DESC
            """,
            (target_mfg,),
        )
        items = serialize_rows(cur.fetchall())
    return {"manufacturer_id": target_mfg, "count": len(items), "items": items}


@router.get("/manufacturer/batches")
def manufacturer_batches(
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
    manufacturer_id: int | None = Query(None),
) -> dict[str, Any]:
    if session.role == "role_manufacturer":
        # Runs directly as p_<id> against v_my_batches
        with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
            cur.execute("SELECT * FROM v_my_batches ORDER BY mfg_date DESC, batch_id DESC")
            batches = serialize_rows(cur.fetchall())
    else:
        with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
            if manufacturer_id is not None:
                cur.execute(
                    "SELECT * FROM batch WHERE manufacturer_id = %s ORDER BY mfg_date DESC, batch_id DESC",
                    (manufacturer_id,),
                )
            else:
                cur.execute("SELECT * FROM batch ORDER BY mfg_date DESC, batch_id DESC LIMIT 100")
            batches = serialize_rows(cur.fetchall())

    # Enrich with drug metadata and pack counts from read-only system cursor
    if batches:
        batch_ids = [int(b["batch_id"]) for b in batches]
        placeholders = ",".join(["%s"] * len(batch_ids))
        with system_cursor(dictionary=True) as (_sconn, scur):
            scur.execute(
                f"""
                SELECT b.batch_id, d.brand_name, d.generic_name, d.strength, d.dosage_form,
                       COUNT(pk.serial_no) AS generated_packs,
                       COALESCE(SUM(pk.status = 'IN_STOCK'), 0) AS packs_in_stock,
                       COALESCE(SUM(pk.status = 'IN_TRANSIT'), 0) AS packs_in_transit,
                       COALESCE(SUM(pk.status = 'SOLD'), 0) AS packs_sold
                FROM batch b
                JOIN drug d ON d.drug_id = b.drug_id
                LEFT JOIN pack pk ON pk.batch_id = b.batch_id
                WHERE b.batch_id IN ({placeholders})
                GROUP BY b.batch_id, d.brand_name, d.generic_name, d.strength, d.dosage_form
                """,
                batch_ids,
            )
            meta = {int(r["batch_id"]): serialize_row(r) for r in scur.fetchall()}
        for b in batches:
            info = meta.get(int(b["batch_id"]), {})
            b.update({k: v for k, v in info.items() if k != "batch_id"})

    return {"count": len(batches), "items": batches}


@router.get("/manufacturer/stock")
def manufacturer_stock(
    session: SessionRecord = Depends(require_roles("role_manufacturer")),
    batch_id: int | None = Query(None),
    status: str | None = Query("IN_STOCK"),
    limit: int = Query(100, ge=1, le=500),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        where = ["1=1"]
        params: list[Any] = []
        if batch_id is not None:
            where.append("batch_id = %s")
            params.append(batch_id)
        if status:
            where.append("status = %s")
            params.append(status.upper())
        cur.execute(
            f"SELECT serial_no, batch_id, current_owner, status FROM v_my_stock WHERE {' AND '.join(where)} ORDER BY batch_id DESC, serial_no LIMIT %s",
            [*params, limit],
        )
        items = serialize_rows(cur.fetchall())
    return {"participant_id": session.participant_id, "count": len(items), "items": items}


@router.post("/manufacturer/batches")
def create_batch(
    payload: CreateBatchRequest,
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
) -> dict[str, Any]:
    batch_no = payload.batch_no.strip().upper()
    if not BATCH_NO_RE.match(batch_no):
        raise APIError(
            400,
            "INVALID_BATCH_NO",
            "Batch number must be 3-30 uppercase letters, digits, or hyphens.",
        )
    if payload.mfg_date > date.today():
        raise APIError(400, "FUTURE_MFG_DATE", "Manufacturing date cannot be in the future.")
    if payload.expiry_date <= payload.mfg_date:
        raise APIError(400, "INVALID_EXPIRY_DATE", "Expiry date must be after manufacturing date.")

    target_mfg = payload.manufacturer_id if payload.manufacturer_id is not None else session.participant_id
    if target_mfg is None:
        raise APIError(400, "MANUFACTURER_ID_REQUIRED", "Specify manufacturer_id.")

    lot_ids_csv = ",".join(str(lid) for lid in sorted(set(payload.lot_ids)))

    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        res = cur.callproc(
            "create_batch",
            [
                payload.drug_id,
                target_mfg,
                batch_no,
                payload.mfg_date,
                payload.expiry_date,
                payload.quantity,
                lot_ids_csv,
                0,
            ],
        )
        conn.commit()
        new_batch_id = int(_out_arg(res, 7))

    with system_cursor(dictionary=True) as (_sconn, scur):
        scur.execute(
            """
            SELECT b.*, d.brand_name, d.generic_name, d.strength
            FROM batch b
            JOIN drug d ON d.drug_id = b.drug_id
            WHERE b.batch_id = %s
            """,
            (new_batch_id,),
        )
        batch_row = serialize_row(scur.fetchone())

    return {
        "batch_id": new_batch_id,
        "batch": batch_row,
        "next_step": "Batch created with qc_status PENDING. Approve via QC (app/admin) before generating packs.",
    }


@router.post("/manufacturer/batches/{batch_id}/generate-packs")
def generate_packs(
    batch_id: int,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        cur.callproc("generate_packs", [batch_id])
        conn.commit()

        if session.role == "role_manufacturer":
            cur.execute(
                "SELECT serial_no, batch_id, current_owner, status FROM v_my_stock WHERE batch_id = %s ORDER BY serial_no",
                (batch_id,),
            )
        else:
            cur.execute(
                "SELECT serial_no, batch_id, current_owner, status FROM pack WHERE batch_id = %s ORDER BY serial_no",
                (batch_id,),
            )
        packs = serialize_rows(cur.fetchall())

    schedule_ledger_seal(background_tasks)

    return {
        "batch_id": batch_id,
        "generated_count": len(packs),
        "serials": [p["serial_no"] for p in packs],
        "ledger_seal_scheduled": True,
    }


@router.post("/manufacturer/shipments/dispatch")
def manufacturer_dispatch(
    payload: DispatchRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_manufacturer", "role_app", "role_admin")),
) -> dict[str, Any]:
    serials = _clean_serials(payload.serials)
    from_id = payload.from_participant_id if payload.from_participant_id is not None else session.participant_id
    if from_id is None:
        raise APIError(400, "FROM_PARTICIPANT_REQUIRED", "Specify from_participant_id.")

    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        res = cur.callproc(
            "dispatch_shipment",
            [from_id, payload.to_participant_id, ",".join(serials), 0],
        )
        conn.commit()
        shipment_id = int(_out_arg(res, 3))

    schedule_ledger_seal(background_tasks)

    return {
        "shipment_id": shipment_id,
        "from_participant": from_id,
        "to_participant": payload.to_participant_id,
        "dispatched_count": len(serials),
        "serials": serials,
        "status": "DISPATCHED",
        "ledger_seal_scheduled": True,
    }


# Distributor workspace endpoints

@router.get("/distributor/incoming-shipments")
def distributor_incoming_shipments(
    session: SessionRecord = Depends(require_roles("role_distributor")),
    status: str | None = Query("DISPATCHED", description="Filter by DISPATCHED, RECEIVED, PARTIAL, or empty for all"),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        sql = "SELECT * FROM v_my_incoming_shipments"
        params: list[Any] = []
        if status:
            sql += " WHERE shipment_status = %s"
            params.append(status.upper())
        sql += " ORDER BY ship_time DESC, shipment_id DESC, serial_no"
        cur.execute(sql, params)
        rows = serialize_rows(cur.fetchall())

    shipments = _group_incoming_rows(rows)
    return {
        "participant_id": session.participant_id,
        "count": len(shipments),
        "items": shipments,
    }


@router.get("/distributor/incoming-shipments/{shipment_id}")
def distributor_incoming_shipment_detail(
    shipment_id: int,
    session: SessionRecord = Depends(require_roles("role_distributor")),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        cur.execute(
            "SELECT * FROM v_my_incoming_shipments WHERE shipment_id = %s ORDER BY serial_no",
            (shipment_id,),
        )
        rows = serialize_rows(cur.fetchall())

    if not rows:
        raise APIError(404, "SHIPMENT_NOT_FOUND", f"Incoming shipment {shipment_id} not found for your account.")
    return _group_incoming_rows(rows)[0]


@router.post("/distributor/shipments/{shipment_id}/receive")
def distributor_receive_shipment(
    shipment_id: int,
    payload: ReceiveShipmentRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_distributor")),
) -> dict[str, Any]:
    serials = _clean_serials(payload.serials)
    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        cur.callproc("receive_shipment", [shipment_id, ",".join(serials)])
        results = _fetch_stored_results(cur)
        conn.commit()

    schedule_ledger_seal(background_tasks)

    summary = results[0] if results else {"shipment_id": shipment_id}
    return {
        "receipt": summary,
        "ledger_seal_scheduled": True,
    }


@router.get("/distributor/reference")
def distributor_reference(
    session: SessionRecord = Depends(require_roles("role_distributor")),
) -> dict[str, Any]:
    """Pharmacies this distributor has a trading link to (its only allowed destinations)."""
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT vl.link_id, p.participant_id, p.name, p.city, p.state, p.license_status
            FROM v_link vl
            JOIN participant p ON p.participant_id = vl.to_participant
            WHERE vl.link_type = 'D_R' AND vl.from_participant = %s
            ORDER BY p.name
            """,
            (session.participant_id,),
        )
        retailers = serialize_rows(cur.fetchall())
    return {"distributor_id": session.participant_id, "linked_retailers": retailers}


@router.get("/distributor/stock")
def distributor_stock(
    session: SessionRecord = Depends(require_roles("role_distributor")),
    status: str | None = Query("IN_STOCK"),
    limit: int = Query(200, ge=1, le=500),
) -> dict[str, Any]:
    return _my_stock_with_details(session, status, limit)


@router.post("/distributor/shipments/dispatch")
def distributor_dispatch(
    payload: DispatchRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_distributor")),
) -> dict[str, Any]:
    # A distributor always ships from its own stock; dispatch_shipment also enforces this (NOT_YOUR_ACCOUNT)
    from_id = session.participant_id
    if payload.from_participant_id is not None and payload.from_participant_id != from_id:
        raise APIError(403, "NOT_YOUR_ACCOUNT", "A distributor login can dispatch only its own packs.")
    serials = _clean_serials(payload.serials)

    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        res = cur.callproc(
            "dispatch_shipment",
            [from_id, payload.to_participant_id, ",".join(serials), 0],
        )
        conn.commit()
        shipment_id = int(_out_arg(res, 3))

    schedule_ledger_seal(background_tasks)

    return {
        "shipment_id": shipment_id,
        "from_participant": from_id,
        "to_participant": payload.to_participant_id,
        "dispatched_count": len(serials),
        "serials": serials,
        "status": "DISPATCHED",
        "ledger_seal_scheduled": True,
    }


# Retailer workspace endpoints

@router.get("/retailer/incoming-shipments")
def retailer_incoming_shipments(
    session: SessionRecord = Depends(require_roles("role_retailer")),
    status: str | None = Query("DISPATCHED", description="Filter by DISPATCHED, RECEIVED, PARTIAL, or empty for all"),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        sql = "SELECT * FROM v_my_incoming_shipments"
        params: list[Any] = []
        if status:
            sql += " WHERE shipment_status = %s"
            params.append(status.upper())
        sql += " ORDER BY ship_time DESC, shipment_id DESC, serial_no"
        cur.execute(sql, params)
        rows = serialize_rows(cur.fetchall())

    shipments = _group_incoming_rows(rows)
    return {
        "participant_id": session.participant_id,
        "count": len(shipments),
        "items": shipments,
    }


@router.post("/retailer/shipments/{shipment_id}/receive")
def retailer_receive_shipment(
    shipment_id: int,
    payload: ReceiveShipmentRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_retailer", "role_app", "role_admin")),
) -> dict[str, Any]:
    serials = _clean_serials(payload.serials)
    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        cur.callproc("receive_shipment", [shipment_id, ",".join(serials)])
        results = _fetch_stored_results(cur)
        conn.commit()

    schedule_ledger_seal(background_tasks)

    summary = results[0] if results else {"shipment_id": shipment_id}
    return {
        "receipt": summary,
        "ledger_seal_scheduled": True,
    }


@router.get("/retailer/stock")
def retailer_stock(
    session: SessionRecord = Depends(require_roles("role_retailer")),
    status: str | None = Query("IN_STOCK"),
    limit: int = Query(100, ge=1, le=500),
) -> dict[str, Any]:
    return _my_stock_with_details(session, status, limit)


def _my_stock_with_details(session: SessionRecord, status: str | None, limit: int) -> dict[str, Any]:
    """The caller's own packs from v_my_stock, with batch and medicine details added."""
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        sql = "SELECT serial_no, batch_id, current_owner, status FROM v_my_stock"
        params: list[Any] = []
        if status:
            sql += " WHERE status = %s"
            params.append(status.upper())
        sql += " ORDER BY batch_id DESC, serial_no LIMIT %s"
        params.append(limit)
        cur.execute(sql, params)
        packs = serialize_rows(cur.fetchall())

    if packs:
        batch_ids = sorted({int(p["batch_id"]) for p in packs})
        placeholders = ",".join(["%s"] * len(batch_ids))
        with system_cursor(dictionary=True) as (_sconn, scur):
            scur.execute(
                f"""
                SELECT b.batch_id, b.batch_no, b.mfg_date, b.expiry_date, b.qc_status,
                       d.brand_name, d.generic_name, d.strength, d.dosage_form, d.pack_price,
                       m.name AS manufacturer_name
                FROM batch b
                JOIN drug d ON d.drug_id = b.drug_id
                JOIN participant m ON m.participant_id = b.manufacturer_id
                WHERE b.batch_id IN ({placeholders})
                """,
                batch_ids,
            )
            meta = {int(r["batch_id"]): serialize_row(r) for r in scur.fetchall()}
        for p in packs:
            info = meta.get(int(p["batch_id"]), {})
            p.update({k: v for k, v in info.items() if k != "batch_id"})

    return {
        "participant_id": session.participant_id,
        "count": len(packs),
        "items": packs,
    }


@router.post("/retailer/sell")
def retailer_sell_pack(
    payload: SellPackRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_retailer", "role_app", "role_admin")),
) -> dict[str, Any]:
    serial_no = payload.serial_no.strip().upper()
    if not SERIAL_RE.match(serial_no):
        raise APIError(400, "INVALID_SERIAL_FORMAT", "Serial number must be 4-20 uppercase letters or digits.")

    retailer_id = payload.retailer_id if payload.retailer_id is not None else session.participant_id
    if retailer_id is None:
        raise APIError(400, "RETAILER_ID_REQUIRED", "Specify retailer_id.")

    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        res = cur.callproc("sell_pack", [retailer_id, serial_no, ""])
        conn.commit()
        outcome = str(_out_arg(res, 2) or "")

    sold = outcome == "SOLD"
    if sold:
        schedule_ledger_seal(background_tasks)

    return {
        "serial_no": serial_no,
        "retailer_id": retailer_id,
        "result": outcome,
        "sold": sold,
        "anomaly_flagged": outcome == "REFUSED_ALREADY_SOLD",
        "ledger_seal_scheduled": sold,
    }


# Operations Desk / QC endpoints (role_app and role_admin)

@router.get("/desk/pending-batches")
def desk_pending_batches(
    session: SessionRecord = Depends(require_roles("role_app", "role_admin")),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT b.batch_id, b.batch_no, b.drug_id, d.brand_name, d.generic_name, d.strength,
                   b.manufacturer_id, m.name AS manufacturer_name,
                   b.mfg_date, b.expiry_date, b.quantity, b.qc_status
            FROM batch b
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant m ON m.participant_id = b.manufacturer_id
            WHERE b.qc_status = 'PENDING'
            ORDER BY b.mfg_date DESC, b.batch_id DESC
            """
        )
        items = serialize_rows(cur.fetchall())
    return {"count": len(items), "items": items}


@router.post("/desk/batches/{batch_id}/approve")
def desk_approve_batch(
    batch_id: int,
    session: SessionRecord = Depends(require_roles("role_app", "role_admin")),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        cur.callproc("approve_batch", [batch_id])
        conn.commit()

    return {
        "batch_id": batch_id,
        "qc_status": "APPROVED",
        "approved_by": session.username,
    }


@router.post("/desk/shipments/dispatch")
def desk_dispatch_shipment(
    payload: DispatchRequest,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_app", "role_admin")),
) -> dict[str, Any]:
    if payload.from_participant_id is None:
        raise APIError(400, "FROM_PARTICIPANT_REQUIRED", "Specify from_participant_id for operations-desk dispatch.")
    serials = _clean_serials(payload.serials)

    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        res = cur.callproc(
            "dispatch_shipment",
            [payload.from_participant_id, payload.to_participant_id, ",".join(serials), 0],
        )
        conn.commit()
        shipment_id = int(_out_arg(res, 3))

    schedule_ledger_seal(background_tasks)

    return {
        "shipment_id": shipment_id,
        "from_participant": payload.from_participant_id,
        "to_participant": payload.to_participant_id,
        "dispatched_count": len(serials),
        "serials": serials,
        "status": "DISPATCHED",
        "dispatched_by": session.username,
        "ledger_seal_scheduled": True,
    }


@router.post("/desk/batches/{batch_id}/recall")
def desk_recall_batch(
    batch_id: int,
    background_tasks: BackgroundTasks,
    session: SessionRecord = Depends(require_roles("role_app", "role_admin")),
) -> dict[str, Any]:
    with user_cursor(session.username, session.password, dictionary=True) as (conn, cur):
        cur.callproc("recall_batch", [batch_id])
        affected = _fetch_stored_results(cur)
        conn.commit()

    schedule_ledger_seal(background_tasks)

    return {
        "batch_id": batch_id,
        "qc_status": "RECALLED",
        "recalled_by": session.username,
        "affected_participants": affected,
        "ledger_seal_scheduled": True,
    }