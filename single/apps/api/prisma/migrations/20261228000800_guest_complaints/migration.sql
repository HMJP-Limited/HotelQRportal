ALTER TABLE staff_desk_items
  ADD COLUMN guest_complaint boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT complaint_is_handover CHECK (NOT guest_complaint OR kind='handover');
