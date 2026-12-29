-- Separate encrypted image payloads from list queries and payroll snapshots.
CREATE TABLE workforce_scans (
 property_id text NOT NULL,
 record_id text NOT NULL,
 sealed text NOT NULL,
 PRIMARY KEY (property_id,record_id),
 FOREIGN KEY (property_id,record_id) REFERENCES workforce_records(property_id,id)
);
CREATE TABLE workforce_clock (
 property_id text NOT NULL,
 employee text NOT NULL,
 sealed text NOT NULL,
 PRIMARY KEY (property_id,employee),
 FOREIGN KEY (property_id,employee) REFERENCES workforce_records(property_id,id)
);
