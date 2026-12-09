# Read-only supply chain network graph and entity inspection endpoints
from typing import Any

import mysql.connector
from fastapi import APIRouter, Query

from api.config import WORKSPACE_BY_PARTICIPANT_ID
from api.db import serialize_row, serialize_rows, system_cursor
from api.errors import APIError
from api.schemas import (
    EdgeMetrics,
    GraphEdge,
    GraphNode,
    GraphSummary,
    NetworkGraphResponse,
    NodeMetrics,
    ParticipantDetailResponse,
    ParticipantSummary,
)

router = APIRouter(prefix="/api/graph", tags=["Supply Chain Graph"])


def _resolve_active_workspace_accounts(cur: Any) -> dict[int, dict[str, Any]]:
    # Combine configured p_<id> accounts with any live p_<id> users found in mysql.user
    resolved: dict[int, dict[str, Any]] = {}
    live_users: set[str] | None = None
    try:
        cur.execute("SELECT User FROM mysql.user WHERE User LIKE 'p\\_%'")
        live_users = {row["User"] for row in cur.fetchall()}
    except mysql.connector.Error:
        live_users = None

    for pid, acct in WORKSPACE_BY_PARTICIPANT_ID.items():
        if live_users is None or acct["user"] in live_users:
            resolved[pid] = {
                "has_workspace": True,
                "workspace_role": acct["role"],
                "login_username": acct["user"],
            }

    if live_users:
        for uname in live_users:
            suffix = uname.split("_", 1)[1]
            if suffix.isdigit():
                pid = int(suffix)
                if pid not in resolved:
                    resolved[pid] = {
                        "has_workspace": True,
                        "workspace_role": None,
                        "login_username": uname,
                    }
    return resolved


def _workspace_info(pid: int, active_map: dict[int, dict[str, Any]]) -> dict[str, Any]:
    return active_map.get(
        pid,
        {"has_workspace": False, "workspace_role": None, "login_username": None},
    )


@router.get("", response_model=NetworkGraphResponse)
def get_network_graph(
    include_consumer_links: bool = Query(
        True,
        description="Include R_E links from retailers to the CONSUMER node.",
    ),
) -> NetworkGraphResponse:
    with system_cursor(dictionary=True) as (_conn, cur):
        active_workspaces = _resolve_active_workspace_accounts(cur)

        # Fetch all participants
        cur.execute(
            """
            SELECT participant_id, name, participant_type, license_no, license_status,
                   license_issue_date, license_valid_till, city, state, latitude, longitude
            FROM participant
            ORDER BY FIELD(participant_type, 'SUPPLIER', 'MANUFACTURER', 'DISTRIBUTOR', 'RETAILER', 'CONSUMER'),
                     participant_id
            """
        )
        participants = serialize_rows(cur.fetchall())

        # Per-participant pack counts
        cur.execute(
            """
            SELECT current_owner AS participant_id, status, COUNT(*) AS cnt
            FROM pack
            GROUP BY current_owner, status
            """
        )
        pack_counts: dict[int, dict[str, int]] = {}
        for r in cur.fetchall():
            pid = int(r["participant_id"])
            pack_counts.setdefault(pid, {})[r["status"]] = int(r["cnt"])

        # Per-participant batch counts
        cur.execute("SELECT manufacturer_id, COUNT(*) AS cnt FROM batch GROUP BY manufacturer_id")
        batch_counts = {int(r["manufacturer_id"]): int(r["cnt"]) for r in cur.fetchall()}

        # Per-participant material lot counts (both supplier and manufacturer sides)
        cur.execute("SELECT supplier_id, COUNT(*) AS cnt FROM material_lot GROUP BY supplier_id")
        supplier_lot_counts = {int(r["supplier_id"]): int(r["cnt"]) for r in cur.fetchall()}

        cur.execute("SELECT manufacturer_id, COUNT(*) AS cnt FROM material_lot GROUP BY manufacturer_id")
        mfg_lot_counts = {int(r["manufacturer_id"]): int(r["cnt"]) for r in cur.fetchall()}

        # Incoming and outgoing shipment counts per participant
        cur.execute(
            """
            SELECT l.from_participant AS participant_id, COUNT(*) AS cnt
            FROM shipment sh
            JOIN link l ON l.link_id = sh.link_id
            GROUP BY l.from_participant
            """
        )
        outgoing_counts = {int(r["participant_id"]): int(r["cnt"]) for r in cur.fetchall()}

        cur.execute(
            """
            SELECT l.to_participant AS participant_id, COUNT(*) AS cnt
            FROM shipment sh
            JOIN link l ON l.link_id = sh.link_id
            GROUP BY l.to_participant
            """
        )
        incoming_counts = {int(r["participant_id"]): int(r["cnt"]) for r in cur.fetchall()}

        # Build nodes
        nodes: list[GraphNode] = []
        participants_by_type: dict[str, int] = {}
        workspace_enabled_count = 0

        for p in participants:
            pid = int(p["participant_id"])
            ptype = p["participant_type"]
            participants_by_type[ptype] = participants_by_type.get(ptype, 0) + 1
            ws = _workspace_info(pid, active_workspaces)
            if ws["has_workspace"]:
                workspace_enabled_count += 1

            p_packs = pack_counts.get(pid, {})
            lot_cnt = supplier_lot_counts.get(pid, 0) + mfg_lot_counts.get(pid, 0)

            nodes.append(
                GraphNode(
                    id=f"p_{pid}",
                    participant_id=pid,
                    label=p["name"],
                    participant_type=ptype,
                    city=p["city"],
                    state=p["state"],
                    latitude=p["latitude"],
                    longitude=p["longitude"],
                    license_status=p["license_status"],
                    has_workspace=ws["has_workspace"],
                    workspace_role=ws["workspace_role"],
                    login_username=ws["login_username"],
                    metrics=NodeMetrics(
                        material_lots_count=lot_cnt,
                        batches_count=batch_counts.get(pid, 0),
                        packs_in_stock=p_packs.get("IN_STOCK", 0),
                        packs_in_transit=p_packs.get("IN_TRANSIT", 0),
                        packs_sold=p_packs.get("SOLD", 0),
                        incoming_shipments=incoming_counts.get(pid, 0),
                        outgoing_shipments=outgoing_counts.get(pid, 0),
                    ),
                )
            )

        # Fetch links joined with v_link_stats and active DISPATCHED shipment counts
        cur.execute(
            """
            SELECT
                vl.link_id,
                vl.link_type,
                vl.from_participant,
                pf.name AS from_name,
                vl.to_participant,
                pt.name AS to_name,
                COALESCE(vls.total_shipments, 0) AS total_shipments,
                COALESCE(vls.partial_shipments, 0) AS partial_shipments,
                COALESCE(vls.total_packs, 0) AS total_packs,
                COALESCE(vls.mismatch_rate, 0) AS mismatch_rate,
                COALESCE(vls.open_flags, 0) AS open_flags,
                COALESCE(act.active_shipments, 0) AS active_shipments
            FROM v_link vl
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            LEFT JOIN v_link_stats vls ON vls.link_id = vl.link_id
            LEFT JOIN (
                SELECT link_id, COUNT(*) AS active_shipments
                FROM shipment
                WHERE status = 'DISPATCHED'
                GROUP BY link_id
            ) act ON act.link_id = vl.link_id
            ORDER BY FIELD(vl.link_type, 'S_M', 'M_D', 'D_R', 'R_E'), vl.link_id
            """
        )
        link_rows = serialize_rows(cur.fetchall())

        # Fetch material_lot flows grouped by (supplier_id, manufacturer_id)
        cur.execute(
            """
            SELECT
                ml.supplier_id,
                s.name AS supplier_name,
                ml.manufacturer_id,
                m.name AS manufacturer_name,
                COUNT(*) AS material_lots_count,
                COALESCE(SUM(ml.quantity_received_kg), 0) AS total_material_received_kg,
                GROUP_CONCAT(DISTINCT ml.material_name ORDER BY ml.material_name SEPARATOR '||') AS materials_csv
            FROM material_lot ml
            JOIN participant s ON s.participant_id = ml.supplier_id
            JOIN participant m ON m.participant_id = ml.manufacturer_id
            GROUP BY ml.supplier_id, s.name, ml.manufacturer_id, m.name
            """
        )
        lot_flow_map: dict[tuple[int, int], dict[str, Any]] = {}
        for r in serialize_rows(cur.fetchall()):
            key = (int(r["supplier_id"]), int(r["manufacturer_id"]))
            mats = r["materials_csv"].split("||") if r.get("materials_csv") else []
            lot_flow_map[key] = {
                "supplier_name": r["supplier_name"],
                "manufacturer_name": r["manufacturer_name"],
                "material_lots_count": int(r["material_lots_count"]),
                "total_material_received_kg": float(r["total_material_received_kg"]),
                "materials": mats,
            }

        edges: list[GraphEdge] = []
        links_by_stage: dict[str, int] = {}
        seen_sm_pairs: set[tuple[int, int]] = set()

        for lr in link_rows:
            stage = lr["link_type"]
            if not include_consumer_links and stage == "R_E":
                continue

            from_id = int(lr["from_participant"])
            to_id = int(lr["to_participant"])
            links_by_stage[stage] = links_by_stage.get(stage, 0) + 1

            lot_info = {}
            if stage == "S_M":
                seen_sm_pairs.add((from_id, to_id))
                lot_info = lot_flow_map.get((from_id, to_id), {})

            edges.append(
                GraphEdge(
                    id=f"link_{lr['link_id']}",
                    link_id=int(lr["link_id"]),
                    source=f"p_{from_id}",
                    target=f"p_{to_id}",
                    from_participant=from_id,
                    to_participant=to_id,
                    from_name=lr["from_name"],
                    to_name=lr["to_name"],
                    stage=stage,
                    metrics=EdgeMetrics(
                        total_shipments=int(lr["total_shipments"]),
                        active_shipments=int(lr["active_shipments"]),
                        partial_shipments=int(lr["partial_shipments"]),
                        total_packs=int(lr["total_packs"]),
                        mismatch_rate=float(lr["mismatch_rate"]),
                        open_flags=int(lr["open_flags"]),
                        material_lots_count=int(lot_info.get("material_lots_count", 0)),
                        total_material_received_kg=float(lot_info.get("total_material_received_kg", 0.0)),
                        materials=lot_info.get("materials", []),
                    ),
                )
            )

        # Include any material_lot pair not already represented in link
        for (sup_id, mfg_id), flow in lot_flow_map.items():
            if (sup_id, mfg_id) in seen_sm_pairs:
                continue
            links_by_stage["S_M"] = links_by_stage.get("S_M", 0) + 1
            edges.append(
                GraphEdge(
                    id=f"sm_{sup_id}_{mfg_id}",
                    link_id=None,
                    source=f"p_{sup_id}",
                    target=f"p_{mfg_id}",
                    from_participant=sup_id,
                    to_participant=mfg_id,
                    from_name=flow["supplier_name"],
                    to_name=flow["manufacturer_name"],
                    stage="S_M",
                    metrics=EdgeMetrics(
                        material_lots_count=flow["material_lots_count"],
                        total_material_received_kg=flow["total_material_received_kg"],
                        materials=flow["materials"],
                    ),
                )
            )

        return NetworkGraphResponse(
            nodes=nodes,
            edges=edges,
            summary=GraphSummary(
                total_nodes=len(nodes),
                total_edges=len(edges),
                participants_by_type=participants_by_type,
                links_by_stage=links_by_stage,
                workspace_enabled_count=workspace_enabled_count,
            ),
        )


@router.get("/participants", response_model=list[ParticipantSummary])
def list_participants(
    participant_type: str | None = Query(
        None,
        description="Optional filter: SUPPLIER, MANUFACTURER, DISTRIBUTOR, RETAILER, CONSUMER",
    ),
) -> list[ParticipantSummary]:
    with system_cursor(dictionary=True) as (_conn, cur):
        active_workspaces = _resolve_active_workspace_accounts(cur)
        sql = """
            SELECT participant_id, name, participant_type, license_no, license_status,
                   license_issue_date, license_valid_till, city, state, latitude, longitude
            FROM participant
        """
        params: list[Any] = []
        if participant_type:
            sql += " WHERE participant_type = %s"
            params.append(participant_type.upper())
        sql += " ORDER BY participant_id"

        cur.execute(sql, params)
        rows = serialize_rows(cur.fetchall())

        result: list[ParticipantSummary] = []
        for r in rows:
            pid = int(r["participant_id"])
            ws = _workspace_info(pid, active_workspaces)
            result.append(ParticipantSummary(**r, **ws))
        return result


@router.get("/participants/{participant_id}", response_model=ParticipantDetailResponse)
def get_participant_detail(participant_id: int) -> ParticipantDetailResponse:
    with system_cursor(dictionary=True) as (_conn, cur):
        active_workspaces = _resolve_active_workspace_accounts(cur)
        cur.execute(
            """
            SELECT participant_id, name, participant_type, license_no, license_status,
                   license_issue_date, license_valid_till, city, state, latitude, longitude
            FROM participant
            WHERE participant_id = %s
            """,
            (participant_id,),
        )
        row = cur.fetchone()
        if not row:
            raise APIError(404, "PARTICIPANT_NOT_FOUND", f"Participant {participant_id} does not exist.")

        p_data = serialize_row(row)
        ws = _workspace_info(participant_id, active_workspaces)
        participant = ParticipantSummary(**p_data, **ws)

        # Pack counts
        cur.execute(
            "SELECT status, COUNT(*) AS cnt FROM pack WHERE current_owner = %s GROUP BY status",
            (participant_id,),
        )
        p_packs = {r["status"]: int(r["cnt"]) for r in cur.fetchall()}

        # Upstream links
        cur.execute(
            """
            SELECT vl.link_id, vl.link_type, vl.from_participant, p.name AS from_name, p.city AS from_city,
                   COALESCE(vls.total_shipments, 0) AS total_shipments,
                   COALESCE(vls.total_packs, 0) AS total_packs,
                   COALESCE(vls.open_flags, 0) AS open_flags
            FROM v_link vl
            JOIN participant p ON p.participant_id = vl.from_participant
            LEFT JOIN v_link_stats vls ON vls.link_id = vl.link_id
            WHERE vl.to_participant = %s
            ORDER BY vl.link_id
            """,
            (participant_id,),
        )
        upstream_links = serialize_rows(cur.fetchall())

        # Downstream links
        cur.execute(
            """
            SELECT vl.link_id, vl.link_type, vl.to_participant, p.name AS to_name, p.city AS to_city,
                   COALESCE(vls.total_shipments, 0) AS total_shipments,
                   COALESCE(vls.total_packs, 0) AS total_packs,
                   COALESCE(vls.open_flags, 0) AS open_flags
            FROM v_link vl
            JOIN participant p ON p.participant_id = vl.to_participant
            LEFT JOIN v_link_stats vls ON vls.link_id = vl.link_id
            WHERE vl.from_participant = %s
            ORDER BY vl.link_id
            """,
            (participant_id,),
        )
        downstream_links = serialize_rows(cur.fetchall())

        # Material lots (if supplier or manufacturer)
        cur.execute(
            """
            SELECT ml.lot_id, ml.lot_no, ml.material_name, ml.quantity_sent_kg, ml.quantity_received_kg,
                   ml.supplier_id, s.name AS supplier_name,
                   ml.manufacturer_id, m.name AS manufacturer_name,
                   ml.received_date, ml.coa_verified, ml.ledger_synced
            FROM material_lot ml
            JOIN participant s ON s.participant_id = ml.supplier_id
            JOIN participant m ON m.participant_id = ml.manufacturer_id
            WHERE ml.supplier_id = %s OR ml.manufacturer_id = %s
            ORDER BY ml.received_date DESC, ml.lot_id DESC
            LIMIT 50
            """,
            (participant_id, participant_id),
        )
        material_lots = serialize_rows(cur.fetchall())

        # Batches (if manufacturer)
        cur.execute(
            """
            SELECT b.batch_id, b.batch_no, b.drug_id, d.brand_name, d.generic_name, d.strength,
                   b.mfg_date, b.expiry_date, b.quantity, b.qc_status, b.ledger_synced
            FROM batch b
            JOIN drug d ON d.drug_id = b.drug_id
            WHERE b.manufacturer_id = %s
            ORDER BY b.mfg_date DESC, b.batch_id DESC
            LIMIT 50
            """,
            (participant_id,),
        )
        batches = serialize_rows(cur.fetchall())

        # Recent shipments involving this participant
        cur.execute(
            """
            SELECT sh.shipment_id, sh.link_id, vl.link_type,
                   vl.from_participant, pf.name AS from_name,
                   vl.to_participant, pt.name AS to_name,
                   sh.ship_time, sh.receive_time, sh.status,
                   COUNT(si.serial_no) AS pack_count
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            LEFT JOIN shipment_item si ON si.shipment_id = sh.shipment_id
            WHERE vl.from_participant = %s OR vl.to_participant = %s
            GROUP BY sh.shipment_id, sh.link_id, vl.link_type,
                     vl.from_participant, pf.name, vl.to_participant, pt.name,
                     sh.ship_time, sh.receive_time, sh.status
            ORDER BY sh.ship_time DESC, sh.shipment_id DESC
            LIMIT 25
            """,
            (participant_id, participant_id),
        )
        recent_shipments = serialize_rows(cur.fetchall())

        # Total incoming/outgoing shipment counts
        cur.execute(
            """
            SELECT
                SUM(vl.from_participant = %s) AS outgoing_cnt,
                SUM(vl.to_participant = %s) AS incoming_cnt
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            WHERE vl.from_participant = %s OR vl.to_participant = %s
            """,
            (participant_id, participant_id, participant_id, participant_id),
        )
        sh_totals = cur.fetchone() or {}

        metrics = NodeMetrics(
            material_lots_count=len(material_lots),
            batches_count=len(batches),
            packs_in_stock=p_packs.get("IN_STOCK", 0),
            packs_in_transit=p_packs.get("IN_TRANSIT", 0),
            packs_sold=p_packs.get("SOLD", 0),
            incoming_shipments=int(sh_totals.get("incoming_cnt") or 0),
            outgoing_shipments=int(sh_totals.get("outgoing_cnt") or 0),
        )

        return ParticipantDetailResponse(
            participant=participant,
            metrics=metrics,
            upstream_links=upstream_links,
            downstream_links=downstream_links,
            material_lots=material_lots,
            batches=batches,
            recent_shipments=recent_shipments,
        )


@router.get("/links")
def list_links(
    stage: str | None = Query(None, description="Optional filter: S_M, M_D, D_R, R_E"),
) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        sql = """
            SELECT
                vl.link_id,
                vl.link_type AS stage,
                vl.from_participant,
                pf.name AS from_name,
                pf.city AS from_city,
                vl.to_participant,
                pt.name AS to_name,
                pt.city AS to_city,
                COALESCE(vls.total_shipments, 0) AS total_shipments,
                COALESCE(vls.partial_shipments, 0) AS partial_shipments,
                COALESCE(vls.total_packs, 0) AS total_packs,
                COALESCE(vls.mismatch_rate, 0) AS mismatch_rate,
                COALESCE(vls.open_flags, 0) AS open_flags
            FROM v_link vl
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            LEFT JOIN v_link_stats vls ON vls.link_id = vl.link_id
        """
        params: list[Any] = []
        if stage:
            sql += " WHERE vl.link_type = %s"
            params.append(stage.upper())
        sql += " ORDER BY vl.link_id"

        cur.execute(sql, params)
        items = serialize_rows(cur.fetchall())
        return {"count": len(items), "items": items}


@router.get("/material-lots")
def list_material_lots(
    supplier_id: int | None = Query(None),
    manufacturer_id: int | None = Query(None),
) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        sql = """
            SELECT
                ml.lot_id,
                ml.lot_no,
                ml.material_name,
                ml.quantity_sent_kg,
                ml.quantity_received_kg,
                ml.supplier_id,
                s.name AS supplier_name,
                s.city AS supplier_city,
                ml.manufacturer_id,
                m.name AS manufacturer_name,
                m.city AS manufacturer_city,
                ml.received_date,
                ml.coa_verified,
                ml.lot_hash,
                ml.ledger_synced
            FROM material_lot ml
            JOIN participant s ON s.participant_id = ml.supplier_id
            JOIN participant m ON m.participant_id = ml.manufacturer_id
            WHERE 1=1
        """
        params: list[Any] = []
        if supplier_id is not None:
            sql += " AND ml.supplier_id = %s"
            params.append(supplier_id)
        if manufacturer_id is not None:
            sql += " AND ml.manufacturer_id = %s"
            params.append(manufacturer_id)
        sql += " ORDER BY ml.received_date DESC, ml.lot_id DESC"

        cur.execute(sql, params)
        items = serialize_rows(cur.fetchall())
        return {"count": len(items), "items": items}


@router.get("/batches")
def list_batches(
    manufacturer_id: int | None = Query(None),
    qc_status: str | None = Query(None),
) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        sql = """
            SELECT
                b.batch_id,
                b.batch_no,
                b.drug_id,
                d.brand_name,
                d.generic_name,
                d.strength,
                d.dosage_form,
                d.gtin,
                b.manufacturer_id,
                m.name AS manufacturer_name,
                b.mfg_date,
                b.expiry_date,
                b.quantity,
                b.qc_status,
                b.batch_hash,
                b.ledger_synced,
                COUNT(pk.serial_no) AS generated_packs,
                COALESCE(SUM(pk.status = 'IN_STOCK'), 0) AS packs_in_stock,
                COALESCE(SUM(pk.status = 'IN_TRANSIT'), 0) AS packs_in_transit,
                COALESCE(SUM(pk.status = 'SOLD'), 0) AS packs_sold
            FROM batch b
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant m ON m.participant_id = b.manufacturer_id
            LEFT JOIN pack pk ON pk.batch_id = b.batch_id
            WHERE 1=1
        """
        params: list[Any] = []
        if manufacturer_id is not None:
            sql += " AND b.manufacturer_id = %s"
            params.append(manufacturer_id)
        if qc_status:
            sql += " AND b.qc_status = %s"
            params.append(qc_status.upper())

        sql += """
            GROUP BY b.batch_id, b.batch_no, b.drug_id, d.brand_name, d.generic_name,
                     d.strength, d.dosage_form, d.gtin, b.manufacturer_id, m.name,
                     b.mfg_date, b.expiry_date, b.quantity, b.qc_status, b.batch_hash, b.ledger_synced
            ORDER BY b.mfg_date DESC, b.batch_id DESC
        """
        cur.execute(sql, params)
        batches = serialize_rows(cur.fetchall())

        # Attach source material lot IDs for each returned batch
        if batches:
            batch_ids = [b["batch_id"] for b in batches]
            placeholders = ",".join(["%s"] * len(batch_ids))
            cur.execute(
                f"""
                SELECT bm.batch_id, ml.lot_id, ml.lot_no, ml.material_name,
                       ml.supplier_id, s.name AS supplier_name
                FROM batch_material bm
                JOIN material_lot ml ON ml.lot_id = bm.lot_id
                JOIN participant s ON s.participant_id = ml.supplier_id
                WHERE bm.batch_id IN ({placeholders})
                ORDER BY ml.lot_id
                """,
                batch_ids,
            )
            lots_by_batch: dict[int, list[dict[str, Any]]] = {}
            for lr in serialize_rows(cur.fetchall()):
                lots_by_batch.setdefault(int(lr["batch_id"]), []).append(lr)
            for b in batches:
                b["source_lots"] = lots_by_batch.get(int(b["batch_id"]), [])

        return {"count": len(batches), "items": batches}


@router.get("/packs/summary")
def get_packs_summary(
    batch_id: int | None = Query(None),
    current_owner: int | None = Query(None),
    status: str | None = Query(None),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute("SELECT status, COUNT(*) AS cnt FROM pack GROUP BY status")
        by_status = {r["status"]: int(r["cnt"]) for r in cur.fetchall()}

        cur.execute(
            """
            SELECT p.participant_type, pk.status, COUNT(*) AS cnt
            FROM pack pk
            JOIN participant p ON p.participant_id = pk.current_owner
            GROUP BY p.participant_type, pk.status
            """
        )
        by_holder_type: dict[str, dict[str, int]] = {}
        for r in cur.fetchall():
            by_holder_type.setdefault(r["participant_type"], {})[r["status"]] = int(r["cnt"])

        where_clauses = ["1=1"]
        params: list[Any] = []
        if batch_id is not None:
            where_clauses.append("pk.batch_id = %s")
            params.append(batch_id)
        if current_owner is not None:
            where_clauses.append("pk.current_owner = %s")
            params.append(current_owner)
        if status:
            where_clauses.append("pk.status = %s")
            params.append(status.upper())

        where_sql = " AND ".join(where_clauses)
        cur.execute(f"SELECT COUNT(*) AS total FROM pack pk WHERE {where_sql}", params)
        filtered_total = int(cur.fetchone()["total"])

        cur.execute(
            f"""
            SELECT pk.serial_no, pk.batch_id, b.batch_no, d.brand_name, d.generic_name,
                   pk.current_owner, p.name AS owner_name, p.participant_type AS owner_type,
                   pk.status
            FROM pack pk
            JOIN batch b ON b.batch_id = pk.batch_id
            JOIN drug d ON d.drug_id = b.drug_id
            JOIN participant p ON p.participant_id = pk.current_owner
            WHERE {where_sql}
            ORDER BY pk.batch_id DESC, pk.serial_no DESC
            LIMIT %s OFFSET %s
            """,
            [*params, limit, offset],
        )
        items = serialize_rows(cur.fetchall())

        return {
            "total_packs": sum(by_status.values()),
            "by_status": by_status,
            "by_holder_type": by_holder_type,
            "filtered_total": filtered_total,
            "limit": limit,
            "offset": offset,
            "items": items,
        }


@router.get("/shipments")
def list_shipments(
    stage: str | None = Query(None, description="Optional filter: M_D, D_R, R_E"),
    status: str | None = Query(None, description="Optional filter: DISPATCHED, RECEIVED, PARTIAL, REJECTED"),
    participant_id: int | None = Query(None, description="Filter by sender or receiver participant_id"),
    include_items: bool = Query(False, description="Include pack serial list for each shipment"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        where_clauses = ["1=1"]
        params: list[Any] = []

        if stage:
            where_clauses.append("vl.link_type = %s")
            params.append(stage.upper())
        if status:
            where_clauses.append("sh.status = %s")
            params.append(status.upper())
        if participant_id is not None:
            where_clauses.append("(vl.from_participant = %s OR vl.to_participant = %s)")
            params.extend([participant_id, participant_id])

        where_sql = " AND ".join(where_clauses)

        cur.execute(
            f"""
            SELECT COUNT(*) AS total
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            WHERE {where_sql}
            """,
            params,
        )
        total = int(cur.fetchone()["total"])

        cur.execute(
            f"""
            SELECT
                sh.shipment_id,
                sh.link_id,
                vl.link_type AS stage,
                vl.from_participant,
                pf.name AS from_name,
                pf.city AS from_city,
                vl.to_participant,
                pt.name AS to_name,
                pt.city AS to_city,
                sh.ship_time,
                sh.receive_time,
                sh.status,
                COUNT(si.serial_no) AS pack_count,
                COALESCE(SUM(si.received = 1), 0) AS received_count
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            LEFT JOIN shipment_item si ON si.shipment_id = sh.shipment_id
            WHERE {where_sql}
            GROUP BY sh.shipment_id, sh.link_id, vl.link_type,
                     vl.from_participant, pf.name, pf.city,
                     vl.to_participant, pt.name, pt.city,
                     sh.ship_time, sh.receive_time, sh.status
            ORDER BY sh.ship_time DESC, sh.shipment_id DESC
            LIMIT %s OFFSET %s
            """,
            [*params, limit, offset],
        )
        shipments = serialize_rows(cur.fetchall())

        if include_items and shipments:
            sh_ids = [s["shipment_id"] for s in shipments]
            placeholders = ",".join(["%s"] * len(sh_ids))
            cur.execute(
                f"""
                SELECT si.shipment_id, si.serial_no, si.received,
                       pk.batch_id, b.batch_no, d.brand_name
                FROM shipment_item si
                JOIN pack pk ON pk.serial_no = si.serial_no
                JOIN batch b ON b.batch_id = pk.batch_id
                JOIN drug d ON d.drug_id = b.drug_id
                WHERE si.shipment_id IN ({placeholders})
                ORDER BY si.serial_no
                """,
                sh_ids,
            )
            items_map: dict[int, list[dict[str, Any]]] = {}
            for ir in serialize_rows(cur.fetchall()):
                items_map.setdefault(int(ir["shipment_id"]), []).append(ir)
            for s in shipments:
                s["items"] = items_map.get(int(s["shipment_id"]), [])

        return {
            "total": total,
            "limit": limit,
            "offset": offset,
            "items": shipments,
        }


@router.get("/shipments/{shipment_id}")
def get_shipment_detail(shipment_id: int) -> dict[str, Any]:
    with system_cursor(dictionary=True) as (_conn, cur):
        cur.execute(
            """
            SELECT
                sh.shipment_id,
                sh.link_id,
                vl.link_type AS stage,
                vl.from_participant,
                pf.name AS from_name,
                pf.city AS from_city,
                vl.to_participant,
                pt.name AS to_name,
                pt.city AS to_city,
                sh.ship_time,
                sh.receive_time,
                sh.status
            FROM shipment sh
            JOIN v_link vl ON vl.link_id = sh.link_id
            JOIN participant pf ON pf.participant_id = vl.from_participant
            JOIN participant pt ON pt.participant_id = vl.to_participant
            WHERE sh.shipment_id = %s
            """,
            (shipment_id,),
        )
        row = cur.fetchone()
        if not row:
            raise APIError(404, "SHIPMENT_NOT_FOUND", f"Shipment {shipment_id} does not exist.")

        shipment = serialize_row(row)
        cur.execute(
            """
            SELECT si.serial_no, si.received, pk.status AS current_pack_status,
                   pk.batch_id, b.batch_no, d.brand_name, d.generic_name
            FROM shipment_item si
            JOIN pack pk ON pk.serial_no = si.serial_no
            JOIN batch b ON b.batch_id = pk.batch_id
            JOIN drug d ON d.drug_id = b.drug_id
            WHERE si.shipment_id = %s
            ORDER BY si.serial_no
            """,
            (shipment_id,),
        )
        shipment["items"] = serialize_rows(cur.fetchall())
        shipment["pack_count"] = len(shipment["items"])
        shipment["received_count"] = sum(1 for i in shipment["items"] if i["received"])
        return shipment