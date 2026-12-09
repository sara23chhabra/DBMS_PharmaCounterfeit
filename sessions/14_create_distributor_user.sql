-- Create distributor demo login p_11 (Sagar Medical Agencies) with role_distributor
-- Run as a MySQL administrator after sql/09_stage2_distributor_migration.sql
-- Save the printed random password to .env as MYSQL_P11_PASSWORD

CREATE USER IF NOT EXISTS 'p_11'@'localhost' IDENTIFIED BY RANDOM PASSWORD;
GRANT 'role_distributor'@'%' TO 'p_11'@'localhost';
SET DEFAULT ROLE 'role_distributor'@'%' TO 'p_11'@'localhost';

-- Verify p_11 account and grants
SELECT
    u.User AS login_name,
    u.Host AS login_host,
    r.From_user AS assigned_role
FROM mysql.user AS u
LEFT JOIN mysql.role_edges AS r
    ON r.To_user = u.User
   AND r.To_host = u.Host
WHERE u.Host = 'localhost'
  AND u.User = 'p_11';

SHOW GRANTS FOR 'p_11'@'localhost' USING 'role_distributor'@'%';

-- Rollback Stage 2 SQL changes:
-- 1. DROP USER IF EXISTS 'p_11'@'localhost';
-- 2. DROP ROLE IF EXISTS 'role_distributor'@'%';
-- 3. DROP VIEW IF EXISTS pharma_counterfeit_db.v_my_incoming_shipments;
-- 4. Re-run sql/03_procedures.sql and sql/05_roles.sql to restore the original receive_shipment procedure and grants.