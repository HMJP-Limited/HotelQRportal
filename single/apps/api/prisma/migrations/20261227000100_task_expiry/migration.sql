BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE staff_page_grants ADD COLUMN task_expiry jsonb NOT NULL DEFAULT '{}'::jsonb;
-- Filter at the shared authorization boundary, including direct reporting and inventory queries.
-- Custom groups remain independent of a temporary individual grant.
CREATE OR REPLACE VIEW staff_effective_grants AS
 SELECT assignment_id,property_id,outlet_id,role,user_id,array_agg(DISTINCT task ORDER BY task) tasks
 FROM (
   SELECT assignment_id,property_id,outlet_id,role,user_id,x.task
   FROM staff_page_grants g CROSS JOIN LATERAL unnest(g.tasks) x(task)
   WHERE NOT (g.task_expiry ? x.task) OR (g.task_expiry->>x.task)::timestamptz > statement_timestamp()
   UNION ALL
   SELECT a.id,a."propertyId",a."outletId",a.role,a."userId",task
   FROM staff_group_members m JOIN staff_group_tree t ON t.id=m.group_id AND t.enabled
   JOIN role_assignments a ON a.id=m.assignment_id AND a."propertyId"=t.property_id
     AND a.role=m.role AND a."userId"=m.user_id AND a."outletId" IS NOT DISTINCT FROM m.outlet_id
   CROSS JOIN LATERAL unnest(t.permissions) task
   WHERE a.role NOT IN ('group_admin','director') AND NOT task=ANY(t.blocked)
     AND NOT EXISTS(SELECT 1 FROM role_assignments r WHERE r."userId"=a."userId"
       AND r."propertyId"=a."propertyId" AND r.role IN ('group_admin','director'))
 ) s GROUP BY assignment_id,property_id,outlet_id,role,user_id;
COMMIT;
