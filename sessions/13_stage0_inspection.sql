-- =====================================================================
-- Stage 0: Inspect live database state for FastAPI backend design
-- =====================================================================
USE pharma_counterfeit_db;

SELECT '=== 1. PARTICIPANTS ===' AS section;
SELECT
    participant_id,
    name,
    participant_type,
    license_status,
    city,
    state
FROM participant
ORDER BY FIELD(participant_type, 'SUPPLIER', 'MANUFACTURER', 'DISTRIBUTOR', 'RETAILER', 'CONSUMER'),
         participant_id;

SELECT '=== 2. DISTRIBUTORS SPECIFICALLY ===' AS section;
SELECT participant_id, name, license_status, city, state
FROM participant
WHERE participant_type = 'DISTRIBUTOR'
ORDER BY participant_id;

SELECT '=== 3. ALL LINKS (v_link) ===' AS section;
SELECT
    vl.link_id,
    vl.link_type,
    vl.from_participant,
    p_from.name AS from_name,
    vl.to_participant,
    p_to.name AS to_name
FROM v_link vl
JOIN participant p_from ON p_from.participant_id = vl.from_participant
JOIN participant p_to   ON p_to.participant_id   = vl.to_participant
ORDER BY FIELD(vl.link_type, 'S_M', 'M_D', 'D_R', 'R_E'), vl.link_id;

SELECT '=== 4. DISTRIBUTORS LINKING p_5 (M1) AND p_23 (R1) ===' AS section;
SELECT
    d.participant_id AS distributor_id,
    d.name           AS distributor_name,
    l_md.link_id     AS m5_to_d_link_id,
    l_dr.link_id     AS d_to_r23_link_id
FROM participant d
LEFT JOIN link l_md ON l_md.from_participant = 5  AND l_md.to_participant = d.participant_id
LEFT JOIN link l_dr ON l_dr.from_participant = d.participant_id AND l_dr.to_participant = 23
WHERE d.participant_type = 'DISTRIBUTOR'
  AND (l_md.link_id IS NOT NULL OR l_dr.link_id IS NOT NULL)
ORDER BY d.participant_id;

SELECT '=== 5. MATERIAL LOTS SUMMARY (S -> M) ===' AS section;
SELECT
    ml.supplier_id,
    s.name AS supplier_name,
    ml.manufacturer_id,
    m.name AS manufacturer_name,
    COUNT(*) AS lot_count,
    SUM(ml.ledger_synced = 0) AS unsynced_lots
FROM material_lot ml
JOIN participant s ON s.participant_id = ml.supplier_id
JOIN participant m ON m.participant_id = ml.manufacturer_id
GROUP BY ml.supplier_id, s.name, ml.manufacturer_id, m.name
ORDER BY ml.manufacturer_id, ml.supplier_id;

SELECT '=== 6. SHIPMENTS BY STAGE AND STATUS ===' AS section;
SELECT
    vl.link_type,
    sh.status,
    COUNT(*) AS shipment_count
FROM shipment sh
JOIN v_link vl ON vl.link_id = sh.link_id
GROUP BY vl.link_type, sh.status
ORDER BY FIELD(vl.link_type, 'S_M', 'M_D', 'D_R', 'R_E'), sh.status;

SELECT '=== 7. PACKS BY STATUS ===' AS section;
SELECT status, COUNT(*) AS pack_count
FROM pack
GROUP BY status;

SELECT '=== 8. TRACE EVENTS BY TYPE AND SYNC STATE ===' AS section;
SELECT
    event_type,
    COUNT(*) AS total_events,
    SUM(ledger_synced = 1) AS synced_events,
    SUM(ledger_synced = 0) AS unsynced_events
FROM trace_event
GROUP BY event_type
ORDER BY FIELD(event_type, 'MANUFACTURED', 'DISPATCHED', 'RECEIVED', 'SOLD', 'RECALLED');

SELECT '=== 9. LATEST 5 MANUFACTURED EVENTS ===' AS section;
SELECT event_id, serial_no, event_time, ledger_synced
FROM trace_event
WHERE event_type = 'MANUFACTURED'
ORDER BY event_time DESC, event_id DESC
LIMIT 5;

SELECT '=== 10. LATEST 5 SOLD EVENTS ===' AS section;
SELECT event_id, serial_no, shipment_id, event_time, ledger_synced
FROM trace_event
WHERE event_type = 'SOLD'
ORDER BY event_time DESC, event_id DESC
LIMIT 5;

SELECT '=== 11. PACK TABLE COLUMNS ===' AS section;
DESCRIBE pack;

SELECT '=== 12. EXISTING PROJECT MYSQL USERS ===' AS section;
SELECT User, Host
FROM mysql.user
WHERE User LIKE 'p\_%'
   OR User IN ('admin', 'app', 'detection', 'ledger', 'readonly')
ORDER BY User;