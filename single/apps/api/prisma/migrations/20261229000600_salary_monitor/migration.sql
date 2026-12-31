BEGIN;
ALTER TABLE payroll_dispatch ADD COLUMN replaces text UNIQUE REFERENCES payroll_dispatch(reference),
 ADD COLUMN cleared_at timestamptz,
 ADD COLUMN monitor text NOT NULL DEFAULT 'normal',
 DROP CONSTRAINT payroll_dispatch_property_id_run_employee_key;
CREATE UNIQUE INDEX payroll_single_active ON payroll_dispatch(property_id,run,employee) WHERE status <> 'rejected';
CREATE INDEX payroll_monitor ON payroll_dispatch(due) WHERE cleared_at IS NOT NULL AND monitor='normal';
COMMIT;
