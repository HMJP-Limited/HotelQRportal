CREATE TABLE payroll_window (
 property_id text NOT NULL REFERENCES properties(id),
 gateway text NOT NULL,
 paused boolean NOT NULL,
 earliest timestamptz NOT NULL,
 PRIMARY KEY (property_id,gateway)
);
