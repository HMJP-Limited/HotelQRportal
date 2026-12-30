BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE shift_correction_policy (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 settings jsonb NOT NULL
);
ALTER TABLE staff_shifts
 DROP CONSTRAINT staff_shifts_origin_check,
 DROP CONSTRAINT staff_shifts_role_check,
 ADD CONSTRAINT staff_shifts_origin_check CHECK (origin IN ('roster','staff_login','correction')),
 ADD CONSTRAINT staff_shifts_role_check CHECK (
   (origin IN ('staff_login','correction') AND length(trim(role))>0)
   OR (origin='roster' AND role IN ('manager','kitchen','runner','front_desk'))
 );
COMMIT;
