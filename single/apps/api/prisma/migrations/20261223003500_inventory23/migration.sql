BEGIN;
-- Read-through journal. Existing operational rows remain the source of truth.
CREATE VIEW store_ledger23 AS
SELECT property_id,location,created,reference,debit,credit,amount,event FROM store_postings
UNION ALL
SELECT o."propertyId",o."outletId",j.at_time,o.number,j.dr,j.cr,j.units,j.event
FROM orders o JOIN properties h ON h.id=o."propertyId" AND h."baseCurrency"=o.currency
CROSS JOIN LATERAL (
 SELECT coalesce(o."deliveredAt",o."placedAt") at_time,'Guest receivables'::text dr,t.account cr,t.n::numeric units,'sale/'||o.id||'/'||t.account event
 FROM (VALUES
 ('Sales',o."totalMinor"::bigint-o."serviceChargeMinor"-o."taxMinor"-coalesce(o."tipMinor",0)),
 ('VAT payable',o."taxMinor"),('Service charges payable',o."serviceChargeMinor"),('Tips payable',o."tipMinor")) t(account,n)
 WHERE o.status IN ('completed','delivered','completed_with_comp') AND t.n<>0
 UNION ALL SELECT "collectedAt",'Cash','Guest receivables',"amountMinor",'cash/'||id FROM cash_collections WHERE "orderId"=o.id
 UNION ALL SELECT "createdAt",'Guest receivables','Cash',"amountMinor",'payout/'||id FROM cash_payouts WHERE "orderId"=o.id
 UNION ALL SELECT coalesce("executedAt","updatedAt"),'Sales adjustments','Guest receivables',"amountMinor",'adjust/'||id FROM manager_action_requests
 WHERE "orderId"=o.id AND status='completed' AND o.status IN ('completed','delivered','completed_with_comp')
 UNION ALL SELECT "createdAt",'Room receivables','Guest receivables',"amountMinor",'folio/'||id FROM pms_postings WHERE "orderId"=o.id AND status='posted'
 UNION ALL SELECT coalesce(p."capturedAt",p."createdAt"),'Settlement clearing','Guest receivables',p."amountMinor",'payment/'||p.id
 FROM payments p WHERE p."orderId"=o.id AND p.currency=o.currency AND p.status IN ('captured','refund_pending','refund_unknown','refunded','refund_initiating')
 UNION ALL SELECT p."updatedAt",'Guest receivables','Settlement clearing',p."refundedAmountMinor",'refund/'||p.id FROM payments p WHERE p."orderId"=o.id AND p.currency=o.currency AND p."refundedAmountMinor">0
) j
WHERE NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal'
UNION ALL SELECT e."propertyId",coalesce(e."outletId",'shared'),e."incurredOn"::timestamp AT TIME ZONE h."timeZone",coalesce(e.reference,e.id),
 'Operating expenses',CASE e."paymentMethod" WHEN 'cash' THEN 'Cash' WHEN 'bank' THEN 'Bank' ELSE 'Trade payables' END,e."amountMinor",'expense/'||e.id
 FROM expenses e JOIN properties h ON h.id=e."propertyId" AND h."baseCurrency"=e.currency
 WHERE e.status='approved' AND NOT EXISTS (SELECT 1 FROM store_finance f WHERE f.expense=e.id);

CREATE TABLE store_reconciled23 (
 property_id text NOT NULL REFERENCES properties(id), reference text NOT NULL,
 payment text UNIQUE NOT NULL REFERENCES payments(id), document text UNIQUE NOT NULL REFERENCES store_documents(id),
 PRIMARY KEY(property_id,reference)
);
CREATE INDEX store_actions_archive23 ON store_actions(property_id,created,request);
CREATE INDEX store_custody23 ON store_documents(property_id,source,item,state) WHERE kind='Custody';
COMMIT;
