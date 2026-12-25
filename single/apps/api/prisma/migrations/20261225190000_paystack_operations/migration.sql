-- Provider events contain only the fields required for verified processing.
CREATE TABLE ps_inbox (
 property_id text REFERENCES properties(id) ON DELETE CASCADE,
 id text NOT NULL, kind text NOT NULL, payload jsonb NOT NULL, state text NOT NULL DEFAULT 'queued',
 attempts int NOT NULL DEFAULT 0, duplicates int NOT NULL DEFAULT 0,
 due timestamptz NOT NULL DEFAULT now(), received timestamptz NOT NULL DEFAULT now(),
 updated timestamptz NOT NULL DEFAULT now(), error text, primary key(property_id,id)
);
CREATE INDEX ps_inbox_due ON ps_inbox(due) WHERE state IN ('queued','working');
CREATE INDEX ps_inbox_recent ON ps_inbox(property_id,received DESC);
CREATE TABLE ps_diagnostics (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE, checked timestamptz NOT NULL,
 result jsonb NOT NULL, revision int NOT NULL
);
CREATE TABLE ps_cases (
 id text PRIMARY KEY, property_id text REFERENCES properties(id) ON DELETE CASCADE,
 credit text NOT NULL, plan jsonb NOT NULL, maker text NOT NULL, checker text, note text NOT NULL,
 state text NOT NULL, created timestamptz DEFAULT now(), updated timestamptz DEFAULT now(),
 refund int NOT NULL DEFAULT 0 CHECK(refund>=0), evidence text, CHECK(checker<>maker)
);
CREATE UNIQUE INDEX ps_credit_open ON ps_cases(credit) WHERE state <> 'rejected';
CREATE TABLE ps_applications (
 case_id text REFERENCES ps_cases(id) ON DELETE CASCADE, order_id text NOT NULL, payment_id text UNIQUE NOT NULL,
 amount int NOT NULL CHECK(amount>0), PRIMARY KEY(case_id,order_id)
);
CREATE TABLE ps_incidents (
 property_id text REFERENCES properties(id) ON DELETE CASCADE, ref text NOT NULL, kind text NOT NULL,
 external_id text NOT NULL, status text NOT NULL, amount int, updated timestamptz DEFAULT now(),
 PRIMARY KEY(property_id,kind,external_id)
);
CREATE TABLE ps_preferences (
 property_id text REFERENCES properties(id) ON DELETE CASCADE, outlet text NOT NULL,
 station text NOT NULL, terminal text NOT NULL, PRIMARY KEY(property_id,outlet,station)
);
CREATE TABLE ps_delivery (
 property_id text REFERENCES properties(id) ON DELETE CASCADE, ref text NOT NULL, actor text, terminal text,
 status text NOT NULL, updated timestamptz DEFAULT now(), PRIMARY KEY(property_id,ref)
);
CREATE TABLE ps_payout_queue (
 property_id text REFERENCES properties(id) ON DELETE CASCADE, ref text, recipient text, actor text NOT NULL, version int NOT NULL, due timestamptz NOT NULL,
 state text NOT NULL, updated timestamptz DEFAULT now(), PRIMARY KEY(property_id,ref,recipient)
);
CREATE TABLE shift_mail_policy (
 property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
 employee boolean NOT NULL DEFAULT false, recipients text[] NOT NULL DEFAULT '{}',
 revision int NOT NULL DEFAULT 1, changed timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shift_report (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 shift_id text NOT NULL REFERENCES staff_shifts(id) ON DELETE CASCADE,
 starts timestamp NOT NULL, ends timestamp NOT NULL, staff_id text NOT NULL, scope text NOT NULL,
 detail jsonb NOT NULL, issued timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,shift_id,staff_id,starts,ends,scope)
);
CREATE TABLE shift_report_mail (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 shift_id text NOT NULL REFERENCES staff_shifts(id) ON DELETE CASCADE,
 ends timestamp NOT NULL, recipient text NOT NULL, state text NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,shift_id,ends,recipient)
);
CREATE INDEX shift_reports_due ON staff_shifts ("endsAt","propertyId") WHERE status <> 'cancelled';
