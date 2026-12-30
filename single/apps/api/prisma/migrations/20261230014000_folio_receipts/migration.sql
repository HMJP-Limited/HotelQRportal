BEGIN;
CREATE UNIQUE INDEX folio_receipt_once ON folio_actions(property_id, lower(result->>'receipt')) WHERE result ? 'receipt';
CREATE INDEX folio_decisions ON folio_actions(property_id,booking,(request->>'claim')) WHERE request ? 'claim';
CREATE VIEW folio_pending AS
 SELECT a.property_id,a.booking,a.id,a.created,a.request->>'method' AS method
 FROM folio_actions a
 WHERE a.request->>'op'='claim' AND NOT EXISTS
 (SELECT FROM folio_actions d WHERE d.property_id=a.property_id AND d.booking=a.booking AND d.request ? 'claim'
 AND d.request->>'claim'=a.id AND (d.result ? 'receipt' OR d.request->>'op'='dismiss'));
CREATE VIEW folio_incidents AS
 SELECT a.property_id,a.booking,a.result->>'receipt' AS reference,i.kind,i.status,i.amount,i.external_id
 FROM folio_actions a JOIN ps_incidents i ON i.property_id=a.property_id AND i.ref=a.result->>'receipt'
 WHERE a.result ? 'receipt' AND a.result->>'method'='paystack';
COMMIT;
