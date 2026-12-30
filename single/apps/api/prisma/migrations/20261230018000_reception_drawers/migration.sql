BEGIN;
-- Drawer custody uses the existing versioned hotel controls. Never infer custody
-- from a booking date, a work schedule or the employee who requested cash.
CREATE UNIQUE INDEX reception_till_custody ON hotel_controls(property_id, lower(data->>'till'))
 WHERE kind='ReceptionDrawer' AND data->>'state' IN ('Open','Offered');
CREATE UNIQUE INDEX reception_operator_custody ON hotel_controls(property_id,(data->>'operator'))
 WHERE kind='ReceptionDrawer' AND data->>'state'='Open';
CREATE TABLE reception_shift_entries (
 property_id text NOT NULL, drawer text NOT NULL, event text NOT NULL,
 actor text NOT NULL REFERENCES users(id), method text NOT NULL CHECK(method IN ('cash','pos','bank','online','pending')),
 amount bigint NOT NULL CHECK(amount<>0), reference text NOT NULL,
 created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(property_id,event),
 FOREIGN KEY(property_id,drawer) REFERENCES hotel_controls(property_id,id)
);
CREATE INDEX reception_entries_drawer ON reception_shift_entries(property_id,drawer);
CREATE TRIGGER protect_shift_entries BEFORE UPDATE OR DELETE ON reception_shift_entries FOR EACH ROW EXECUTE FUNCTION immutable_folio();
COMMIT;
