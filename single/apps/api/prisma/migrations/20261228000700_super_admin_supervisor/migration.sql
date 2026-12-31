BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE super_admin_action_proofs (
 id uuid PRIMARY KEY, expires_at timestamptz NOT NULL
);
CREATE INDEX super_admin_proof_expiry ON super_admin_action_proofs(expires_at);
LOCK TABLE role_assignments IN SHARE ROW EXCLUSIVE MODE;
-- Invalidate all old permissions and sessions before exposing the new assignment.
UPDATE users SET "authVersion"="authVersion"+1 WHERE id IN
 (SELECT "userId" FROM role_assignments WHERE role='manager');
UPDATE staff_refresh_sessions SET "revokedAt"=now() WHERE "revokedAt" IS NULL AND "userId" IN
 (SELECT "userId" FROM role_assignments WHERE role='manager');
DELETE FROM staff_page_grants WHERE role='manager';
DELETE FROM staff_group_members WHERE role='manager';
DELETE FROM role_assignments m USING role_assignments s
 WHERE m.role='manager' AND s.role='supervisor' AND m."userId"=s."userId"
 AND m."propertyId"=s."propertyId" AND m."outletId" IS NOT DISTINCT FROM s."outletId";
UPDATE role_assignments SET role='supervisor' WHERE role='manager';
UPDATE staff_access_configs SET "defaultRole"='supervisor' WHERE "defaultRole"='manager';
UPDATE staff_access_groups SET primary_roles=array_replace(primary_roles,'manager','supervisor'),revision=revision+1 WHERE 'manager'=ANY(primary_roles);
UPDATE mcp_clients SET roles=array_replace(roles,'manager','supervisor') WHERE 'manager'=ANY(roles);
UPDATE staff_shifts SET role='supervisor' WHERE role='manager' AND status='scheduled' AND "endsAt">now();
COMMIT;
