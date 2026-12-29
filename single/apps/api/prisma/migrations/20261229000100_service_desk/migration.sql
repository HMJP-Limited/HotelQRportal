CREATE TABLE service_tickets (
 id text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 property text NOT NULL REFERENCES properties(id), outlet text REFERENCES outlets(id),
 requester text NOT NULL REFERENCES users(id), assignee text REFERENCES users(id),
 subject text NOT NULL, category text NOT NULL, priority text NOT NULL,
 state text NOT NULL CHECK(state IN ('assistant','queued','active','escalated','resolved','closed')),
 revision integer NOT NULL DEFAULT 1, updated timestamptz NOT NULL DEFAULT now(),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_queue ON service_tickets(property,updated DESC);
CREATE INDEX service_requester ON service_tickets(requester,property);
CREATE TABLE service_events (
 ticket text REFERENCES service_tickets(id), seq bigint GENERATED ALWAYS AS IDENTITY,
 author text REFERENCES users(id), kind text NOT NULL, message text NOT NULL,
 sent timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(ticket,seq)
);
CREATE TABLE service_routes (
 property text REFERENCES properties(id), staff text REFERENCES users(id),
 supervisor text NOT NULL REFERENCES users(id), PRIMARY KEY(property,staff), CHECK(staff<>supervisor)
);
