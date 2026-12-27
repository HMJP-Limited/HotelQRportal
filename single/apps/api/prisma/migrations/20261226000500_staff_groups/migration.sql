CREATE TABLE staff_access_groups (
 id text PRIMARY KEY, property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 name text NOT NULL, parent text, enabled boolean NOT NULL,
 permissions text[] NOT NULL, blocked text[] NOT NULL,
 revision integer NOT NULL DEFAULT 1, UNIQUE(property_id,id),
 FOREIGN KEY (property_id,parent) REFERENCES staff_access_groups(property_id,id)
);
CREATE UNIQUE INDEX staff_group_names ON staff_access_groups(property_id,lower(name));
CREATE TABLE staff_group_members (
 group_id text REFERENCES staff_access_groups(id) ON DELETE CASCADE,
 assignment_id text REFERENCES role_assignments(id) ON DELETE CASCADE,
 user_id text NOT NULL, role text NOT NULL, outlet_id text,
 PRIMARY KEY(group_id,assignment_id)
);
CREATE INDEX staff_group_members_assignment ON staff_group_members(assignment_id);
-- A suspended parent freezes its descendants. Explicit blocks are inherited and
-- win over allows within the custom group tree. Built-in duties stay independent.
CREATE VIEW staff_group_tree AS
 WITH RECURSIVE tree AS (
   SELECT id, property_id, enabled, permissions, blocked FROM staff_access_groups WHERE parent IS NULL
   UNION ALL
   SELECT g.id, g.property_id, g.enabled AND t.enabled,
          g.permissions || t.permissions,g.blocked || t.blocked
   FROM staff_access_groups g JOIN tree t ON g.parent=t.id AND g.property_id=t.property_id
 ) SELECT * FROM tree;
CREATE VIEW staff_effective_grants AS
 SELECT assignment_id,property_id,outlet_id,role,user_id,array_agg(DISTINCT task ORDER BY task) tasks
 FROM (
   SELECT assignment_id,property_id,outlet_id,role,user_id,unnest(tasks) task FROM staff_page_grants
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

ALTER TABLE staff_support_requests DROP CONSTRAINT staff_support_requests_kind_check,
 ADD CONSTRAINT staff_support_requests_kind_check CHECK(kind IN ('void','executive','cancel')) NOT VALID;
ALTER TABLE staff_support_requests VALIDATE CONSTRAINT staff_support_requests_kind_check;
