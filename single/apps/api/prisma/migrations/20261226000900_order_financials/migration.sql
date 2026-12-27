-- Read-only projection. Credit money comes solely from completed actions.
-- Linked items allocate that credit and are never an additional deduction.
CREATE VIEW financial_orders AS
SELECT o.*,
  c.credit::int AS credit_minor, c.discount::int AS discount_minor,
  c.removed::int AS void_minor, c.linked::int AS linked_minor,
  c.bad_link, c.unassigned,
  greatest(0,o."totalMinor"-c.credit)::int AS net_total,
  greatest(0,o."subtotalMinor"-c.sub-round((o."subtotalMinor"-c.sub)*f.rate))::int AS net_sub,
  greatest(0,o."taxMinor"-c.tax-round((o."taxMinor"-c.tax)*f.rate))::int AS net_tax,
  greatest(0,o."serviceChargeMinor"-c.service-round((o."serviceChargeMinor"-c.service)*f.rate))::int AS net_service,
  greatest(0,coalesce(o."tipMinor",0)-c.tip-round((coalesce(o."tipMinor",0)-c.tip)*f.rate))::int AS net_tip
FROM active_orders o
CROSS JOIN LATERAL (
  SELECT coalesce(sum(a."amountMinor"),0) credit,
    coalesce(sum(a."amountMinor") filter(where a.action='discount'),0) discount,
    coalesce(sum(a."amountMinor") filter(where a.action in ('void','partial_void')),0) removed,
    coalesce(sum(v.amount),0) linked, coalesce(sum(v.sub),0) sub,
    coalesce(sum(v.tax),0) tax, coalesce(sum(v.service),0) service, coalesce(sum(v.tip),0) tip,
    coalesce(bool_or(v.amount<>a."amountMinor" or v.invalid),false) bad_link,
    coalesce(bool_or(a.action in ('void','partial_void') and v.amount is null
      and a."idempotencyKey" not like 'split-void:%'),false) unassigned
  FROM manager_action_requests a
  LEFT JOIN LATERAL (
    SELECT sum((l->>'amount')::bigint) amount, sum((l->>'sub')::bigint) sub,
      sum((l->>'tax')::bigint) tax, sum((l->>'service')::bigint) service,
      sum((l->>'tip')::bigint) tip,
      bool_or(i.id is null or (l->>'qty')::int<=0 or (l->>'qty')::int>(l->>'before')::int) invalid
    FROM order_item_voids r CROSS JOIN LATERAL jsonb_array_elements(r.lines) l
    LEFT JOIN order_items i ON i.id=l->>'id' AND i."orderId"=o.id
    WHERE r.action_id=a.id and r.order_id=o.id
  ) v ON true
  WHERE a."orderId"=o.id AND a."propertyId"=o."propertyId" AND a.status='completed'
) c
-- Historical amount-only voids have no per-item tax allocation. Allocate only
-- their residual, and flag open amounts requiring item assignment for review.
CROSS JOIN LATERAL (
 SELECT CASE WHEN c.removed<=c.linked THEN 0::numeric
   ELSE least(1::numeric,(c.removed-c.linked)/greatest(1,o."totalMinor"-c.discount-c.linked)) END rate
) f;

-- The register evaluates existing and future orders without changing issued
-- snapshots. A collection is a settlement, never a second sales deduction.
CREATE VIEW order_financial_checks AS
SELECT o.id,o."propertyId",o."outletId",o."placedAt",o.number,o.currency,o."isSynthetic",
       o."totalMinor" original,o.void_minor,o.net_total,o.net_tax,
       greatest(0,o.net_total-paid.amount) AS due,
       array_remove(ARRAY[
        CASE WHEN o.bad_link OR o.linked_minor>o.void_minor THEN 'Void allocation mismatch' END,
        CASE WHEN o.unassigned AND o.net_total>0 THEN 'Match earlier void to items' END,
        CASE WHEN items.amount<>o.net_sub THEN 'Active items differ from subtotal' END,
        CASE WHEN o.credit_minor>o."totalMinor" OR o.net_sub+o.net_service+o.net_tip-o.discount_minor<>o.net_total
          THEN 'Check adjustments and total' END,
        CASE WHEN o.net_tax>o.net_sub OR (o."appliedVatRate" IS NOT NULL AND o."appliedVatRate"::numeric>=0
           AND abs(o.net_tax-round((o.net_sub-o.discount_minor)*o."appliedVatRate"::numeric/(1+o."appliedVatRate"::numeric)))>1)
          THEN 'Check VAT' END,
        CASE WHEN paid.amount<0 OR paid.amount>o.net_total THEN 'Review payment balance' END
       ],NULL) issues
FROM financial_orders o
CROSS JOIN LATERAL (SELECT coalesce(sum(i."linePriceMinor"),0) amount FROM order_items i
 WHERE i."orderId"=o.id AND i.status NOT IN ('cancelled','voided','rejected','unavailable')) items
CROSS JOIN LATERAL (SELECT
 coalesce((SELECT sum(p."amountMinor"-coalesce(p."refundedAmountMinor",0)) FROM payments p
 WHERE p."orderId"=o.id AND p.status IN ('captured','refund_pending','refund_unknown','refunded','refund_initiating')),0)
 + coalesce((SELECT sum("amountMinor") FROM cash_collections WHERE "orderId"=o.id),0)
 + coalesce((SELECT sum("amountMinor") FROM pms_postings WHERE "orderId"=o.id AND status='posted'),0)
 - coalesce((SELECT sum("amountMinor") FROM cash_payouts WHERE "orderId"=o.id),0) amount) paid
WHERE o.status NOT IN ('cart_pending','expired','cancelled','voided') AND o."paymentMethod"<>'owner_internal';
