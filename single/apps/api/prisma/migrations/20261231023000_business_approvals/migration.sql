BEGIN;
CREATE TABLE hotel_approval_policy (
 property_id text NOT NULL REFERENCES properties(id), revision integer NOT NULL,
 author text NOT NULL REFERENCES users(id), recorded timestamptz NOT NULL DEFAULT now(),
 rules jsonb NOT NULL, reason text NOT NULL, PRIMARY KEY(property_id,revision)
);
CREATE TRIGGER approval_policy_permanent BEFORE DELETE OR UPDATE ON hotel_approval_policy FOR EACH ROW EXECUTE FUNCTION hotel_count_immutable();
CREATE TABLE hotel_approval_requests(
 id text PRIMARY KEY, property_id text NOT NULL, revision integer NOT NULL, author text NOT NULL REFERENCES users(id),
 fingerprint text NOT NULL, module text NOT NULL, operation text NOT NULL, details jsonb NOT NULL, policy jsonb NOT NULL,
 state text NOT NULL CHECK(state IN ('Pending','Approved','Rejected','Cancelled','Consumed','Expired')),
 submitted timestamptz NOT NULL DEFAULT now(), expires timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 FOREIGN KEY(property_id,revision) REFERENCES hotel_approval_policy(property_id,revision)
);
CREATE INDEX approval_property_date ON hotel_approval_requests(property_id,submitted DESC);
CREATE UNIQUE INDEX approval_unique_live ON hotel_approval_requests(property_id,author,fingerprint) WHERE state IN ('Pending','Approved');
CREATE TABLE hotel_approval_votes(
 ticket text NOT NULL REFERENCES hotel_approval_requests(id),actor text NOT NULL REFERENCES users(id),
 step text NOT NULL,reason text NOT NULL,choice text NOT NULL,recorded timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(ticket,actor),UNIQUE(ticket,step)
);
CREATE TRIGGER approval_vote_permanent BEFORE DELETE OR UPDATE ON hotel_approval_votes FOR EACH ROW EXECUTE FUNCTION hotel_count_immutable();

SET LOCAL lock_timeout='3s';
CREATE TABLE hotel_direct_decisions(
 id text PRIMARY KEY,property_id text NOT NULL REFERENCES properties(id),actor text NOT NULL REFERENCES users(id),
 target text NOT NULL,reference text NOT NULL,basis text NOT NULL,recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(property_id,target,reference)
);
CREATE TRIGGER approval_evidence_permanent BEFORE DELETE OR UPDATE ON hotel_direct_decisions FOR EACH ROW EXECUTE FUNCTION hotel_count_immutable();
CREATE FUNCTION hotel_review_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ref text; evidence text; data jsonb; starter text;
BEGIN
 data:=to_jsonb(NEW);
 starter:=data->>TG_ARGV[0];
 IF TG_OP='UPDATE' AND OLD.direct_decision IS NOT NULL THEN
   IF OLD.direct_decision IS DISTINCT FROM NEW.direct_decision OR OLD.reviewer IS DISTINCT FROM NEW.reviewer OR (to_jsonb(OLD)->>TG_ARGV[0]) IS DISTINCT FROM starter THEN RAISE EXCEPTION 'Cannot change signed approval'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.direct_decision IS NOT NULL THEN RAISE EXCEPTION 'Unexpected direct approval'; END IF;
 IF NEW.reviewer IS NULL OR (NEW.reviewer IS DISTINCT FROM starter AND NEW.reviewer IS DISTINCT FROM (data->>'endorser')) THEN RETURN NEW; END IF;
 ref:=data->>TG_ARGV[1];
 SELECT id INTO evidence FROM hotel_direct_decisions WHERE property_id=NEW.property_id AND actor=NEW.reviewer AND reference=ref AND target=TG_TABLE_NAME AND id=current_setting('hotelqr.decision_'||TG_TABLE_NAME,true);
 IF evidence IS NULL THEN RAISE EXCEPTION 'Independent approval or documented authorization required'; END IF;
 NEW.direct_decision:=evidence;
 RETURN NEW;
END $$;
ALTER TABLE workforce_records ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT workforce_records_check, ADD CONSTRAINT workforce_records_check CHECK (((reviewer is distinct from author) OR direct_decision IS NOT NULL) );
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON workforce_records FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('author','id');
ALTER TABLE hotel_requests ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT hotel_requests_check, ADD CONSTRAINT hotel_requests_check CHECK ((((author <> reviewer and reviewer <> endorser)) OR direct_decision IS NOT NULL) AND (author <> endorser));
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON hotel_requests FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('author','id');
ALTER TABLE booking_concessions ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT booking_concessions_check, ADD CONSTRAINT booking_concessions_check CHECK (((requester <> reviewer) OR direct_decision IS NOT NULL) );
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON booking_concessions FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('requester','id');
ALTER TABLE reception_credit ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT reception_credit_check, ADD CONSTRAINT reception_credit_check CHECK (((requester <> reviewer) OR direct_decision IS NOT NULL) );
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON reception_credit FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('requester','id');
ALTER TABLE residence_changes ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT residence_changes_check, ADD CONSTRAINT residence_changes_check CHECK (((actor <> reviewer) OR direct_decision IS NOT NULL) );
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON residence_changes FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('actor','id');
ALTER TABLE lodging_reports ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT lodging_reports_check, ADD CONSTRAINT lodging_reports_check CHECK (((preparer <> reviewer) OR direct_decision IS NOT NULL) AND length(digest)=64);
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON lodging_reports FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('preparer','ticket');
ALTER TABLE lodging_runs ADD COLUMN direct_decision text UNIQUE REFERENCES hotel_direct_decisions(id), DROP CONSTRAINT lodging_runs_check2, ADD CONSTRAINT lodging_runs_check2 CHECK ((((reviewer is null or (preparer is not null and reviewer <> preparer))) OR direct_decision IS NOT NULL) AND (reviewer is null or preparer is not null));
CREATE TRIGGER hotel_direct_review BEFORE INSERT OR UPDATE ON lodging_runs FOR EACH ROW EXECUTE FUNCTION hotel_review_evidence('preparer','ticket');
COMMIT;
