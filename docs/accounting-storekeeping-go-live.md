# Accounting and Storekeeping go-live

Publishing the desktop software leaves the hotel in its current operating state. Use the **Entire hotel** scope in Accounting, Management or Storekeeping. The Staff Portal and desktop app share the same controls and hotel time zone.

## RC48.74 · Parallel operations

1. Assign the hotel-wide storekeeper and finance roles, configure suppliers and review stock locations. Check classifications, recipes, supply locations and deduction settings for stock-controlled outlets. Record approved opening stock with costs, units and reorder rules. Have each opening count countersigned. Enter the opening journal once through the existing opening journal approval process.
2. A hotel-wide manager or administrator opens **Go-live controls → Parallel operations**. Enter the authorisation reference and review the start date. The run starts on the current hotel date. The start cannot be backdated.
3. Keep independent sheets for each day. Use the date selector to choose the day being checked. Finance compares net cash, manual POS, manual transfer and other receipts by outlet. Storekeeping compares physical units by location and SKU after countersignature. Complete all locations on the same hotel day.
4. Use **Blank CSV** for each comparison or enter figures directly. Preserve the header and IDs, enter all rows once, and enter zero explicitly. Use whole units for stock. For money, enter currency amounts with a decimal point and up to two fractional digits. Omit thousands separators.
5. Review the differences, supply an evidence reference and record the comparison. A difference stays open. Correct the source through the appropriate approval process, then compare again. The history shows the latest revision. The audit log retains previous submissions.
6. Close and count all tills, settle outstanding transactions, match payments, and complete **Verify a trading day** for each outlet day through Hotel controls. Map and reconcile all accounts through the last completed hotel day.

Comparisons do not post journals, adjust stock or settle orders. Keep the original signed records in the hotel's document store. Use references in this workflow.

## RC48.75 · Opening certification

Choose **Go-live controls → Opening certification** in Accounting or Management. Use the last completed hotel day. Review all seven days, including days with no transactions. A missing close, unresolved variance, stale count or missing sign-off requires further review.

| Responsible person | Action |
| --- | --- |
| Accountant or authorised administrator | Compare the signed opening journal total and the physical inventory valuation with the displayed totals. Enter both from the independent records and certify. |
| Separate manager or administrator | Review the evidence, including bank and supplier balances, receivables, payables, floats, and physical stock. Sign off or return for correction. |
| Separate super admin | Review the final evidence and type **ACTIVATE** to seal the opening records. |

These steps require identity verification. Changes to reconciled evidence can invalidate approval before activation. Resubmit the affected checks and review again. Test accounts and outlet-only assignments cannot use the hotel-wide controls.

Activation is permanent. It enforces verified period closes and seals opening entries. Record subsequent deliveries as receipts and use authorised adjustments for corrections. It leaves existing orders, payments, terminal assignments and payment provider settings unchanged.
