CREATE TABLE guest_register (
 property_id text NOT NULL REFERENCES properties(id), id text NOT NULL, booking text NOT NULL,
 guest_id text NOT NULL, room text NOT NULL, role text NOT NULL CHECK(role IN ('Lead','Companion','Visitor','Exited')),
 version integer NOT NULL DEFAULT 1, registration_version integer NOT NULL,
 sealed text NOT NULL, name_key text NOT NULL, address_key text, phone_key text, passport_key text,
 charge_digest text NOT NULL, candidates text[] NOT NULL DEFAULT '{}',
 creator text NOT NULL, recorded timestamptz NOT NULL DEFAULT now(), departed timestamptz,
 arrived timestamptz, held boolean NOT NULL DEFAULT false, retain_until timestamptz NOT NULL,
 PRIMARY KEY(property_id,id), UNIQUE(property_id,booking,guest_id),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE UNIQUE INDEX guest_register_lead ON guest_register(property_id,booking) WHERE role='Lead';
CREATE INDEX guest_name_lookup ON guest_register(property_id,name_key);
CREATE INDEX guest_phone_lookup ON guest_register(property_id,phone_key);
CREATE INDEX guest_passport_lookup ON guest_register(property_id,passport_key);
CREATE TABLE guest_revisions (
 property_id text NOT NULL, entry text NOT NULL, version integer NOT NULL,
 sealed text NOT NULL, actor text NOT NULL, recorded timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,entry,version),
 FOREIGN KEY(property_id,entry) REFERENCES guest_register(property_id,id) ON DELETE CASCADE
);
CREATE TABLE guest_papers (
 property_id text NOT NULL, entry text NOT NULL, version integer NOT NULL, entry_version integer NOT NULL,
 sealed text NOT NULL, digest text NOT NULL, author text NOT NULL, recorded timestamptz NOT NULL DEFAULT now(),
 reviewer text, reviewed timestamptz, accepted boolean, retain_until timestamptz NOT NULL,
 PRIMARY KEY(property_id,entry,version), UNIQUE(property_id,entry,digest),
 FOREIGN KEY(property_id,entry) REFERENCES guest_register(property_id,id) ON DELETE CASCADE
);
