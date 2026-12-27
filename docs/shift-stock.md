# Shift stock for bar orders

The deployment enables only Inner Bar and Outside Pool Bar. The opening boundary is 27 December 2026 at 08:00 Africa/Lagos (07:00 UTC). It stays fixed after handover. Moving it daily would skip valid orders placed by outgoing staff.

- A count becomes available for orders when an authorised employee sets or adjusts the outlet balance. The opening and closing shift forms remain independent count evidence.
- Stock follows the supplying bar. The credited split seller takes precedence, then an explicit reassignment, then the staff member who entered the order. Payment collection does not select a shift. If an order lacks a matching shift, the bar still records consumption and the shift remains unassigned for review.
- A shift that started before the opening boundary is covered by the original book. Orders on later shifts consume once, including during future overlaps. Repeated payment and status changes do not consume again. A void or cancellation returns only previously deducted units.
- A stock check at selection does not reserve a drink. The order transaction serialises the final debit. Pending card checkouts consume immediately and release on cancellation or expiry. The existing reservation system remains responsible for globally tracked SKUs.
- Uncounted drinks and zero available balances are blocked. Resolve a disputed product by identifying the correct SKU and posting its verified balance at the correct outlet. Do not create a receipt to clear a shortage without evidence.

## Deployment and review

Deploy the migration before the API. Other properties and outlets remain outside the policy until explicitly enabled in shift_stock_sites. Set first_shift to a UTC timestamp. For an existing outlet reconcile all prior debits against order line IDs before activation. Hold writes during the initial reconciliation, seed previously applied quantities in shift_stock_lines and call shift_stock_apply for each subsequent order in chronological order in the same transaction. The historical option is only for this initial reconciliation. It caps deductions at available stock and preserves shortages for review.

Review movements in duty stock. The following read-only check identifies shortages and missing shift assignments in an authorised property's ledger. Guest orders can have no staff assignment.

```sql
SELECT l.outlet_id, l.order_id, l.item_id, l.staff_id, l.shift_id,
       l.requested, l.deducted, l.covered
FROM shift_stock_lines l JOIN shift_stock_sites s USING (outlet_id)
WHERE s.property_id = $1
  AND (l.shift_id IS NULL OR (NOT l.covered AND l.requested > l.deducted));
```
