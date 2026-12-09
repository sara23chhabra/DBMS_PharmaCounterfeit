-- Stage 2 migration: incoming shipments view, distributor sender check in receive_shipment, and role_distributor
USE pharma_counterfeit_db;

-- 1. View listing incoming shipments and their pack serials for the connected p_<id> account
CREATE OR REPLACE VIEW v_my_incoming_shipments AS
SELECT
    sh.shipment_id,
    sh.link_id,
    vl.link_type AS stage,
    vl.from_participant,
    pf.name AS sender_name,
    pf.participant_type AS sender_type,
    pf.city AS sender_city,
    vl.to_participant,
    pt.name AS receiver_name,
    pt.participant_type AS receiver_type,
    sh.ship_time,
    sh.receive_time,
    sh.status AS shipment_status,
    si.serial_no,
    si.received AS item_received,
    pk.batch_id,
    b.batch_no,
    b.drug_id,
    d.brand_name,
    d.generic_name,
    d.strength,
    b.expiry_date
FROM shipment sh
JOIN v_link vl ON vl.link_id = sh.link_id
JOIN participant pf ON pf.participant_id = vl.from_participant
JOIN participant pt ON pt.participant_id = vl.to_participant
JOIN shipment_item si ON si.shipment_id = sh.shipment_id
JOIN pack pk ON pk.serial_no = si.serial_no
JOIN batch b ON b.batch_id = pk.batch_id
JOIN drug d ON d.drug_id = b.drug_id
WHERE vl.to_participant = (
    CASE
        WHEN SUBSTRING_INDEX(USER(), '@', 1) REGEXP '^p_[0-9]+$'
        THEN CAST(SUBSTRING(SUBSTRING_INDEX(USER(), '@', 1), 3) AS UNSIGNED)
        ELSE NULL
    END
);

-- 2. Update receive_shipment to enforce that distributor receipts must come from a MANUFACTURER
DELIMITER $$

DROP PROCEDURE IF EXISTS receive_shipment $$
CREATE PROCEDURE receive_shipment(
  IN p_shipment_id  INT UNSIGNED,
  IN p_serials      TEXT)
BEGIN
  DECLARE v_link       INT UNSIGNED;
  DECLARE v_status     VARCHAR(12);
  DECLARE v_to_id      INT UNSIGNED;
  DECLARE v_from_type  VARCHAR(20);
  DECLARE v_to_type    VARCHAR(20);
  DECLARE v_before     BIGINT UNSIGNED;
  DECLARE v_now        DATETIME DEFAULT NOW();
  DECLARE v_received   INT DEFAULT 0;
  DECLARE v_missing    INT DEFAULT 0;
  DECLARE v_unknown    INT DEFAULT 0;
  DECLARE v_extra      INT DEFAULT 0;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SELECT link_id, status INTO v_link, v_status
  FROM shipment WHERE shipment_id = p_shipment_id;

  IF v_link IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'SHIPMENT_NOT_FOUND: No shipment with this ID';
  END IF;

  SELECT l.to_participant, pf.participant_type, pt.participant_type
    INTO v_to_id, v_from_type, v_to_type
  FROM link l
  JOIN participant pf ON pf.participant_id = l.from_participant
  JOIN participant pt ON pt.participant_id = l.to_participant
  WHERE l.link_id = v_link;

  IF caller_participant_id() IS NOT NULL AND caller_participant_id() <> v_to_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'NOT_YOUR_ACCOUNT: A participant login can act only for its own participant ID';
  END IF;

  -- Explicit check: a distributor may only receive shipments sent by a MANUFACTURER
  IF v_to_type = 'DISTRIBUTOR' AND v_from_type <> 'MANUFACTURER' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'WRONG_SENDER_TYPE: A distributor can only receive shipments from a MANUFACTURER';
  END IF;

  IF v_status <> 'DISPATCHED' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'NOT_IN_TRANSIT: This shipment has already been received';
  END IF;

  DROP TEMPORARY TABLE IF EXISTS tmp_scanned;
  CREATE TEMPORARY TABLE tmp_scanned (serial_no VARCHAR(20) PRIMARY KEY);
  INSERT INTO tmp_scanned (serial_no)
  SELECT DISTINCT j.s
  FROM JSON_TABLE(CONCAT('["', REPLACE(REPLACE(p_serials, ' ', ''), ',', '","'), '"]'),
                  '$[*]' COLUMNS (s VARCHAR(20) PATH '$')) AS j
  WHERE j.s IS NOT NULL AND j.s <> '';

  -- Serials that get a RECEIVED event: listed ones and unknown ones
  DROP TEMPORARY TABLE IF EXISTS tmp_receive;
  CREATE TEMPORARY TABLE tmp_receive (serial_no VARCHAR(20) PRIMARY KEY);
  INSERT INTO tmp_receive (serial_no)
  SELECT t.serial_no
  FROM tmp_scanned t
  LEFT JOIN shipment_item si ON si.shipment_id = p_shipment_id AND si.serial_no = t.serial_no
  LEFT JOIN pack p           ON p.serial_no = t.serial_no
  WHERE si.serial_no IS NOT NULL OR p.serial_no IS NULL;

  START TRANSACTION;

  UPDATE shipment_item
  SET received = TRUE
  WHERE shipment_id = p_shipment_id
    AND serial_no IN (SELECT serial_no FROM tmp_scanned);
  SET v_received = ROW_COUNT();

  SELECT COALESCE(MAX(event_id), 0) INTO v_before FROM trace_event;

  INSERT INTO trace_event (serial_no, event_type, shipment_id, event_time)
  SELECT serial_no, 'RECEIVED', p_shipment_id, v_now FROM tmp_receive;

  -- Listed but not scanned
  INSERT INTO anomaly_flag (rule_code, serial_no, shipment_id, link_id, event_id, severity, detected_at)
  SELECT 'MISSING_PACK', si.serial_no, p_shipment_id, v_link,
         (SELECT MAX(e.event_id) FROM trace_event e
          WHERE e.shipment_id = si.shipment_id AND e.serial_no = si.serial_no
            AND e.event_type = 'DISPATCHED'),
         'MEDIUM', v_now
  FROM shipment_item si
  LEFT JOIN tmp_scanned t ON t.serial_no = si.serial_no
  WHERE si.shipment_id = p_shipment_id AND t.serial_no IS NULL;
  SET v_missing = ROW_COUNT();

  -- Scanned but not a registered pack
  INSERT INTO anomaly_flag (rule_code, serial_no, shipment_id, link_id, event_id, severity, detected_at)
  SELECT 'UNKNOWN_SERIAL', e.serial_no, p_shipment_id, v_link, e.event_id, 'CRITICAL', v_now
  FROM trace_event e
  LEFT JOIN pack p ON p.serial_no = e.serial_no
  WHERE e.event_id > v_before
    AND e.shipment_id = p_shipment_id
    AND e.event_type = 'RECEIVED'
    AND p.serial_no IS NULL;
  SET v_unknown = ROW_COUNT();

  -- A real pack that was not on this dispatch list
  INSERT INTO anomaly_flag (rule_code, serial_no, shipment_id, link_id, severity, detected_at)
  SELECT 'EXTRA_SERIAL', t.serial_no, p_shipment_id, v_link, 'HIGH', v_now
  FROM tmp_scanned t
  JOIN pack p ON p.serial_no = t.serial_no
  LEFT JOIN shipment_item si ON si.shipment_id = p_shipment_id AND si.serial_no = t.serial_no
  WHERE si.serial_no IS NULL;
  SET v_extra = ROW_COUNT();

  SET v_status = IF(v_missing + v_unknown + v_extra = 0, 'RECEIVED', 'PARTIAL');

  UPDATE shipment
  SET receive_time = v_now, status = v_status
  WHERE shipment_id = p_shipment_id;

  CALL fill_event_hashes(v_before);

  COMMIT;

  SELECT p_shipment_id AS shipment_id, v_status AS status,
         v_received AS received, v_missing AS missing,
         v_unknown AS unknown_serials, v_extra AS extra_serials;
END $$

DELIMITER ;

-- 3. Create least-privilege role_distributor and restore/add required grants
CREATE ROLE IF NOT EXISTS 'role_distributor'@'%';

GRANT SELECT ON pharma_counterfeit_db.v_my_incoming_shipments
TO 'role_distributor'@'%';

GRANT EXECUTE ON PROCEDURE pharma_counterfeit_db.receive_shipment
TO 'role_distributor'@'%';

-- Restore receive_shipment EXECUTE grants removed by DROP PROCEDURE and add incoming view for retailer/app
GRANT EXECUTE ON PROCEDURE pharma_counterfeit_db.receive_shipment
TO 'role_app'@'%';

GRANT EXECUTE ON PROCEDURE pharma_counterfeit_db.receive_shipment
TO 'role_retailer'@'%';

GRANT SELECT ON pharma_counterfeit_db.v_my_incoming_shipments
TO 'role_retailer'@'%';

GRANT SELECT ON pharma_counterfeit_db.v_my_incoming_shipments
TO 'role_app'@'%';