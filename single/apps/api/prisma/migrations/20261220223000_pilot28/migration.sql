BEGIN;
ALTER TABLE service_teams
 ADD COLUMN "retentionDays" integer NOT NULL DEFAULT 7 CHECK ("retentionDays" BETWEEN 1 AND 30),
 ADD COLUMN "repeatMinutes" integer NOT NULL DEFAULT 15 CHECK ("repeatMinutes" BETWEEN 2 AND 120);
CREATE TABLE service_print_jobs (
 job uuid PRIMARY KEY, "outletId" text NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
 "requestId" text NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
 team text NOT NULL, actor text NOT NULL, station text NOT NULL, ordinal integer NOT NULL,
 original boolean NOT NULL, state text NOT NULL DEFAULT 'issued'
 CHECK(state IN ('issued','submitted','unconfirmed','cancelled','failed','confirmed','missing')),
 created timestamp NOT NULL DEFAULT now(), changed timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_job_original ON service_print_jobs ("requestId") WHERE original;
CREATE INDEX service_print_recent ON service_print_jobs ("outletId",team,created DESC);
CREATE INDEX service_print_request ON service_print_jobs ("requestId",created DESC);
CREATE UNIQUE INDEX service_alert_opened ON service_activity ("requestId",actor) WHERE action='alert.opened';
COMMIT;
