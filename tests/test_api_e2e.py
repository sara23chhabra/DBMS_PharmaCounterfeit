# End-to-end API verification of the complete PharmaCounterfeit demo flow
import json
import os
import random
import string
import sys
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api.config  # noqa: F401  loads .env into os.environ

BASE_URL = os.environ.get("API_BASE_URL", "http://127.0.0.1:8000")


def request_json(method: str, path: str, body: dict | None = None, token: str | None = None) -> tuple[int, dict]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE_URL + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        return err.code, (json.loads(raw) if raw else {})


def login(username: str, env_var: str, expected_role: str | None = None, expected_pid: int | None = None) -> str:
    password = os.environ.get(env_var, "")
    assert password, f"Missing {env_var} in environment / .env"
    payload = {"username": username, "password": password}
    if expected_role:
        payload["expected_role"] = expected_role
    if expected_pid is not None:
        payload["expected_participant_id"] = expected_pid
    status, data = request_json("POST", "/api/auth/login", payload)
    assert status == 200, f"Login failed for {username}: HTTP {status} -> {data}"
    return data["token"]


def random_batch_no() -> str:
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=5))
    return f"DEMO-{suffix}"


def main() -> None:
    print("0. Checking /health ...")
    status, health = request_json("GET", "/health")
    assert status == 200 and health.get("status") == "ok", f"Health check failed: {status} {health}"
    print("   OK:", health)

    print("1. Logging in as Manufacturer (p_5), Distributor (p_11), Retailer (p_23), App (app), Admin (admin) ...")
    t_mfg = login("p_5", "MYSQL_P5_PASSWORD", expected_role="manufacturer", expected_pid=5)
    t_dist = login("p_11", "MYSQL_P11_PASSWORD", expected_role="distributor", expected_pid=11)
    t_ret = login("p_23", "MYSQL_P23_PASSWORD", expected_role="retailer", expected_pid=23)
    t_app = login("app", "MYSQL_APP_PASSWORD", expected_role="app")
    t_admin = login("admin", "MYSQL_ADMIN_PASSWORD", expected_role="admin")
    print("   OK: All 5 workspace sessions authenticated.")

    print("2. Manufacturer p_5 creating a new batch ...")
    s, ref = request_json("GET", "/api/ops/manufacturer/reference", token=t_mfg)
    assert s == 200 and ref["drugs"], f"Failed to fetch manufacturer reference: {s} {ref}"
    drug_id = ref["drugs"][0]["drug_id"]

    s, mats = request_json("GET", "/api/ops/manufacturer/materials", token=t_mfg)
    assert s == 200 and mats["items"], f"Failed to fetch manufacturer materials: {s} {mats}"
    lot_id = mats["items"][0]["lot_id"]

    batch_no = random_batch_no()
    mfg_date = date.today().isoformat()
    expiry_date = (date.today() + timedelta(days=730)).isoformat()

    s, created = request_json(
        "POST",
        "/api/ops/manufacturer/batches",
        {
            "drug_id": drug_id,
            "batch_no": batch_no,
            "mfg_date": mfg_date,
            "expiry_date": expiry_date,
            "quantity": 3,
            "lot_ids": [lot_id],
        },
        token=t_mfg,
    )
    assert s == 200, f"create_batch failed: {s} {created}"
    batch_id = created["batch_id"]
    print(f"   OK: Created batch_id={batch_id}, batch_no={batch_no}, qc_status={created['batch']['qc_status']}")

    print("3. Operations Desk (app) approving batch ...")
    s, approved = request_json("POST", f"/api/ops/desk/batches/{batch_id}/approve", token=t_app)
    assert s == 200 and approved["qc_status"] == "APPROVED", f"approve_batch failed: {s} {approved}"
    print(f"   OK: Batch {batch_id} approved.")

    print("4. Manufacturer p_5 generating 3 packs ...")
    s, gen = request_json("POST", f"/api/ops/manufacturer/batches/{batch_id}/generate-packs", token=t_mfg)
    assert s == 200 and gen["generated_count"] == 3, f"generate_packs failed: {s} {gen}"
    serials = gen["serials"]
    demo_serial = serials[0]
    unsold_serial = serials[1]
    print(f"   OK: Generated {len(serials)} packs -> demo_serial={demo_serial}, unsold_serial={unsold_serial}")

    time.sleep(0.5)
    s, latest = request_json("GET", "/api/ledger/latest-pack")
    assert s == 200 and latest["serial_no"] in serials, f"latest-pack mismatch: {s} {latest}"
    print(f"   OK: /api/ledger/latest-pack resolved {latest['serial_no']} (stage={latest['current_stage']})")

    print("5. Manufacturer p_5 dispatching demo_serial to Distributor p_11 ...")
    s, disp_md = request_json(
        "POST",
        "/api/ops/manufacturer/shipments/dispatch",
        {"to_participant_id": 11, "serials": [demo_serial]},
        token=t_mfg,
    )
    assert s == 200 and disp_md["status"] == "DISPATCHED", f"M->D dispatch failed: {s} {disp_md}"
    md_shipment_id = disp_md["shipment_id"]
    print(f"   OK: Dispatched M->D shipment_id={md_shipment_id}")

    print("6. Distributor p_11 verifying role boundaries and confirming receipt ...")
    s, forbidden_create = request_json(
        "POST",
        "/api/ops/manufacturer/batches",
        {
            "drug_id": drug_id,
            "batch_no": "NOPE-DIST",
            "mfg_date": mfg_date,
            "expiry_date": expiry_date,
            "quantity": 1,
            "lot_ids": [lot_id],
        },
        token=t_dist,
    )
    assert s == 403 and forbidden_create["error"]["code"] == "FORBIDDEN_ROLE"

    s, dist_in = request_json("GET", "/api/ops/distributor/incoming-shipments?status=DISPATCHED", token=t_dist)
    assert s == 200 and any(sh["shipment_id"] == md_shipment_id for sh in dist_in["items"])

    s, dist_rec = request_json(
        "POST",
        f"/api/ops/distributor/shipments/{md_shipment_id}/receive",
        {"serials": [demo_serial]},
        token=t_dist,
    )
    assert s == 200 and dist_rec["receipt"]["status"] == "RECEIVED", f"Distributor receipt failed: {s} {dist_rec}"
    print(f"   OK: Distributor p_11 received shipment_id={md_shipment_id}")

    print("7. Dispatching demo_serial from Distributor 11 to Retailer 23 ...")
    s, disp_dr = request_json(
        "POST",
        "/api/ops/desk/shipments/dispatch",
        {"from_participant_id": 11, "to_participant_id": 23, "serials": [demo_serial]},
        token=t_app,
    )
    assert s == 200 and disp_dr["status"] == "DISPATCHED", f"D->R dispatch failed: {s} {disp_dr}"
    dr_shipment_id = disp_dr["shipment_id"]
    print(f"   OK: Dispatched D->R shipment_id={dr_shipment_id}")

    print("8. Retailer p_23 confirming receipt and selling demo_serial to consumer ...")
    s, ret_rec = request_json(
        "POST",
        f"/api/ops/retailer/shipments/{dr_shipment_id}/receive",
        {"serials": [demo_serial]},
        token=t_ret,
    )
    assert s == 200 and ret_rec["receipt"]["status"] == "RECEIVED", f"Retailer receipt failed: {s} {ret_rec}"

    s, sold = request_json(
        "POST",
        "/api/ops/retailer/sell",
        {"serial_no": demo_serial},
        token=t_ret,
    )
    assert s == 200 and sold["sold"] is True and sold["result"] == "SOLD", f"Retailer sell failed: {s} {sold}"
    print(f"   OK: Retailer p_23 sold pack {demo_serial}")

    print("9. Sealing ledger and inspecting pack ledger journey ...")
    s, seal_res = request_json("POST", "/api/ledger/seal")
    assert s == 200 and seal_res["status"]["is_synced"] is True, f"Seal failed: {s} {seal_res}"

    s, pack_ledger = request_json("GET", f"/api/ledger/packs/{demo_serial}")
    assert s == 200
    assert pack_ledger["ledger_status"] == "SEALED", f"Expected SEALED, got {pack_ledger['ledger_status']}"
    assert pack_ledger["pack"]["delivered_to_consumer"] is True
    assert len(pack_ledger["blocks"]) == 6, f"Expected 6 blocks (P, D, R, D, R, S), got {len(pack_ledger['blocks'])}"
    target_block_index = pack_ledger["blocks"][-1]["block_index"]
    print(
        f"   OK: Pack {demo_serial} sealed across {len(pack_ledger['blocks'])} blocks "
        f"(indices={[b['block_index'] for b in pack_ledger['blocks']]}), target_block={target_block_index}"
    )

    s, sold_list = request_json("GET", f"/api/ledger/packs?search={demo_serial}")
    assert s == 200 and sold_list["total"] == 1 and sold_list["items"][0]["delivered_to_consumer"] is True
    print("   OK: Pack appears in delivered (sold) packs list.")

    print("10. Simulating block tampering on the pack's SALE block as admin ...")
    s, tamper_res = request_json(
        "POST",
        "/api/integrity/tamper/block",
        {"block_index": target_block_index},
        token=t_admin,
    )
    assert s == 200 and tamper_res["integrity"]["passed"] is False
    assert target_block_index in tamper_res["integrity"]["affected_block_indices"]

    s, tampered_pack_ledger = request_json("GET", f"/api/ledger/packs/{demo_serial}")
    assert s == 200 and tampered_pack_ledger["ledger_status"] == "INTEGRITY_FAILED"

    s, consumer_tampered = request_json("GET", f"/api/verify/{demo_serial}?city=Ahmedabad")
    assert s == 200 and consumer_tampered["verification"]["verdict"] == "FAKE"
    print(
        f"   OK: Tampering detected! affected_blocks={tamper_res['integrity']['affected_block_indices']}, "
        f"consumer verdict={consumer_tampered['verification']['verdict']}"
    )

    print("11. Reverting tampering and re-verifying ...")
    s, revert_res = request_json("POST", "/api/integrity/revert", {"target": "all"}, token=t_admin)
    assert s == 200 and revert_res["integrity"]["passed"] is True

    s, restored_pack_ledger = request_json("GET", f"/api/ledger/packs/{demo_serial}")
    assert s == 200 and restored_pack_ledger["ledger_status"] == "SEALED"
    print("   OK: Tampering reverted and pack ledger status restored to SEALED.")

    print("12. Verifying consumer verification responses (genuine unsold pack, sold pack, unknown pack) ...")
    s, v_nocity = request_json("GET", f"/api/verify/{unsold_serial}")
    assert s == 400 and v_nocity["error"]["code"] == "CITY_REQUIRED", f"Expected CITY_REQUIRED: {v_nocity}"

    s, v_genuine = request_json("GET", f"/api/verify/{unsold_serial}?city=Ahmedabad")
    assert s == 200 and v_genuine["verification"]["verdict"] == "GENUINE", f"Expected GENUINE: {v_genuine}"

    # Retailer 23 is in Ahmedabad: the buyer checking there sees GENUINE and where it was sold
    s, v_sold = request_json("GET", f"/api/verify/{demo_serial}?city=Ahmedabad")
    assert s == 200 and len(v_sold["timeline"]) == 6
    assert v_sold["ledger_verification"]["chain_and_hashes_valid"] is True
    assert v_sold["verification"]["verdict"] == "GENUINE", f"Expected GENUINE for the buyer: {v_sold}"
    assert v_sold["sale"] and v_sold["sale"]["seller_city"] == "Ahmedabad", v_sold.get("sale")

    # The same Pack ID checked far away after the sale looks like a copy
    s, v_far = request_json("GET", f"/api/verify/{demo_serial}?city=Kolkata")
    assert s == 200 and v_far["verification"]["verdict"] == "SUSPICIOUS", f"Expected SUSPICIOUS far away: {v_far}"

    s, v_fake = request_json("GET", "/api/verify/DOESNOTEXIST99?city=Ahmedabad")
    assert s == 200 and v_fake["verification"]["verdict"] == "FAKE"
    print(
        f"   OK: Consumer verify verdicts -> unsold={v_genuine['verification']['verdict']}, "
        f"sold (Ahmedabad)={v_sold['verification']['verdict']}, sold (Kolkata)={v_far['verification']['verdict']}, "
        f"unknown={v_fake['verification']['verdict']}"
    )

    # Clean up scan_logs for the two demo serials if DEMO_MODE=true is active
    request_json("DELETE", f"/api/verify/demo/scan-logs/{demo_serial}", token=t_admin)
    request_json("DELETE", f"/api/verify/demo/scan-logs/{unsold_serial}", token=t_admin)

    print("\nALL END-TO-END DEMO FLOW CHECKS PASSED.")


if __name__ == "__main__":
    main()