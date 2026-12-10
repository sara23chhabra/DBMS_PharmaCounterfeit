-- =====================================================================
-- 10_distributor_dispatch.sql
-- Lets a distributor send packs on to its pharmacies itself.
--
-- Before this, role_distributor could only receive, so the Operations
-- Desk (role_app) had to dispatch distributor-to-pharmacy shipments.
-- Nothing in dispatch_shipment needs to change: it already checks that
--   * a participant login acts only for its own participant ID (NOT_YOUR_ACCOUNT)
--   * the two participants have a trading link (NO_LINK)
--   * the sender owns every pack and each one is IN_STOCK (NOT_OWNER, NOT_IN_STOCK)
--   * sales to a consumer go through sell_pack (USE_SELL_PACK)
-- and the trg_shipment_license trigger still requires an ACTIVE licence.
-- A distributor's only outgoing links are D_R, so it can only ship to
-- its own linked pharmacies.
--
-- Run as a MySQL administrator (root), after
-- 09_stage2_distributor_migration.sql and 14_create_distributor_user.sql.
-- The Operations Desk keeps its own dispatch as a backup.
-- =====================================================================

USE pharma_counterfeit_db;

-- See its own packs (v_my_stock filters on the logged-in p_<id> account)
GRANT SELECT ON pharma_counterfeit_db.v_my_stock
TO 'role_distributor'@'%';

-- Dispatch its own packs to a linked pharmacy
GRANT EXECUTE ON PROCEDURE pharma_counterfeit_db.dispatch_shipment
TO 'role_distributor'@'%';

-- Check
SHOW GRANTS FOR 'role_distributor'@'%';

-- Rollback:
-- REVOKE EXECUTE ON PROCEDURE pharma_counterfeit_db.dispatch_shipment FROM 'role_distributor'@'%';
-- REVOKE SELECT ON pharma_counterfeit_db.v_my_stock FROM 'role_distributor'@'%';
