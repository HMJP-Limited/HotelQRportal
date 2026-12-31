CREATE TABLE channel_keys(
 property_id text PRIMARY KEY REFERENCES properties(id), envelope text NOT NULL,
 version integer NOT NULL DEFAULT 1, rotated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE channel_inbox(
 property_id text NOT NULL REFERENCES properties(id), provider text NOT NULL, event text NOT NULL,
 external_id text NOT NULL, revision integer NOT NULL CHECK(revision>0), body jsonb NOT NULL,
 policy_revision integer NOT NULL, state text NOT NULL DEFAULT 'Received',
 received timestamptz NOT NULL DEFAULT now(), processed timestamptz,
 PRIMARY KEY(property_id,provider,event)
);
CREATE INDEX channel_sequence ON channel_inbox(property_id,provider,external_id,revision);
CREATE TABLE channel_links(
 property_id text NOT NULL, provider text NOT NULL, external_id text NOT NULL,
 booking text NOT NULL, guest_key text NOT NULL, revision integer NOT NULL, local_revision integer NOT NULL,
 PRIMARY KEY(property_id,provider,external_id), UNIQUE(property_id,booking),
 FOREIGN KEY(property_id,booking) REFERENCES hotel_bookings(property_id,id)
);
CREATE TABLE channel_feed(
 property_id text NOT NULL REFERENCES properties(id), provider text NOT NULL, seq bigserial,
 policy_revision integer NOT NULL, payload jsonb NOT NULL, state text NOT NULL DEFAULT 'Ready',
 created timestamptz NOT NULL DEFAULT now(), due timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0, acknowledged timestamptz,
 PRIMARY KEY(property_id,provider,seq)
);
CREATE TABLE channel_issues(
 property_id text NOT NULL REFERENCES properties(id), provider text NOT NULL, id text NOT NULL,
 reason text NOT NULL, subject text NOT NULL, owner_id text NOT NULL REFERENCES users(id),
 opened timestamptz NOT NULL DEFAULT now(), closed timestamptz, resolution text, reviewer text REFERENCES users(id),
 PRIMARY KEY(property_id,id)
);
CREATE INDEX channel_open ON channel_issues(property_id,opened) WHERE closed IS NULL;
CREATE UNIQUE INDEX channel_one_issue ON channel_issues(property_id,provider,reason,subject) WHERE closed IS NULL;
