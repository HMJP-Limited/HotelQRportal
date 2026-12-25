BEGIN;
-- Read-through journal. Existing operational rows remain the source of truth.
CREATE OR REPLACE VIEW store_ledger23 AS
SELECT p.property_id,p.location,p.created,p.reference,
 CASE WHEN p.debit='Cost of sales' AND o."paymentMethod"='owner_internal' THEN 'Internal consumption' ELSE p.debit END debit,
 p.credit,p.amount,p.event FROM store_postings p
 LEFT JOIN stock_movements m ON starts_with(p.event,'movement/') AND m.id=split_part(p.event,'/',2) AND m.kind='fulfill'
 LEFT JOIN order_items i ON i.id=split_part(split_part(m."eventKey",':',2),'#',1)
 LEFT JOIN orders o ON o.id=i."orderId" AND o."propertyId"=p.property_id
 WHERE o.id IS NULL OR (o."retiredBatchId" IS NULL AND NOT o."isSynthetic")
UNION ALL
SELECT o."propertyId",o."outletId",j.at_time AT TIME ZONE 'UTC',o.number,j.dr,j.cr,j.units,j.event
FROM active_orders o JOIN properties h ON h.id=o."propertyId" AND h."baseCurrency"=o.currency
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
WHERE o."retiredBatchId" IS NULL AND NOT o."isSynthetic" AND o."paymentMethod"<>'owner_internal'
UNION ALL SELECT e."propertyId",coalesce(e."outletId",'shared'),e."incurredOn"::timestamp AT TIME ZONE h."timeZone",coalesce(e.reference,e.id),
 'Operating expenses',CASE e."paymentMethod" WHEN 'cash' THEN 'Cash' WHEN 'bank' THEN 'Bank' ELSE 'Trade payables' END,e."amountMinor",'expense/'||e.id
 FROM expenses e JOIN properties h ON h.id=e."propertyId" AND h."baseCurrency"=e.currency
 WHERE e.status='approved' AND NOT EXISTS (SELECT 1 FROM store_finance f WHERE f.expense=e.id);

-- Preserve store_closed24 and the original transaction history.
CREATE INDEX IF NOT EXISTS stock71_activity ON stock_movements("propertyId","createdAt","balanceId");
COMMIT;
