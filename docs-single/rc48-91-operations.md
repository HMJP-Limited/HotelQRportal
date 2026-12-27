# LadyLynx POS RC48.87 to RC48.91

The five increments ship together as RC48.91. Publication uses the pilot catalogue. Terminal assignment is a separate owner action.

## RC48.87 • Daily reconciliation

Open **Daily reconciliation** in Accounts or Management. **Shift reports → Daily operations & reconciliation** also opens the review for authorised whole-property roles. The default range covers the last seven completed hotel dates. Select up to 31 days, a location, status and follow-up state. A director has read-only access. An outlet-only assignment is insufficient for this property-wide report.

- **Orders** separates customer balance from fulfilment. A covered order may still need service. Check the original record, preparation status, supply and evidence. Assign a responsible reviewer and due date. An eligible historical counter order can be submitted with proof of service. A different manager must approve. Approval records fulfilment, closes the remaining reservations and writes an event. It never issues a receipt, payment or credit. Same-day service review for eligible unsplit bar orders is an owner option, initially off.
- **Collections** lists captured amounts and outstanding bank allocations. Search by number or bank reference. A unique exact value and reference can suggest a match. Review the original statement, allocations, date, fees and outlet before submitting the deposit through the existing bank approval process. Use independent batches for different outlets. Cash, customer debt and bank settlement are separate checks.
- **Closing calendar** flags outstanding dates after the configured local cutoff. Only a past, missing outlet-day with no activity can be declared non-trading. A second reviewer is required. Later activity invalidates that exception.
- **Needs attention** shows reopened and overdue follow-ups. A resolved follow-up by itself never alters financial totals or clears an underlying control. Recheck the linked source after corrections.

## RC48.88 • Physical supply and procurement

Use **Stock readiness**. Verify classification, product and recipe costs, supplier and stock keeper, stock controls, routes, unit and opening count. Check origin outlets against the actual supplying outlet. Count stock once there even when several outlets place orders. Use the physical count and independent approval workflows for starting quantities. A missing cost remains a gap.

Review pack-rounded replenishment using stock on hand less reservations. Check pending purchases, approval limits, budgets and supplier terms before submitting a new order. Follow receipt, billing and posting separately. Compare the latest signed stocktake with expected quantities before investigating losses. Opening stock and deductions must be explicitly activated through the existing controls.

## RC48.89 • Staff review

In QR Admin, compare two default roles in **Access groups**. For the individual, use **Staff Management → Roles & scope → Effective access, attendance and changes**. Review location, current duties, recent audit events and 30 days of ended shift dates against recorded attendance. Investigate missing records, leave conflicts or time differences with the People team. A missing entry does not prove absence.

Under **Additional responsibilities**, select a page, task, duration and reason. The displayed time zone is the administrator's browser zone. Temporary grants expire at the stored instant. Permanent roles and separate group grants remain in force. Owner identity verification, assignment scope, revision checks and restrictions on self-grants apply.

## RC48.90 • Management report

Select a chart bar to see the dated records. Compare original order activity with the outlet and staff credited after split allocation. Check payment methods, combined receipt references, due age, VAT, service, internal use, adjustments, expenses, stock and breakfast. Cash payouts reduce collections. Never add the combined receipt total to the per-order receipts again.

Download **Management PDF** or **Excel** for the selected period and location. Use filtered exports for the current record list. The provisional ledger appears at whole-property level. Compare it with the existing signed period statements, operating costs and opening records before relying on profit. Current outstanding amounts can reflect later payments.

## RC48.91 • Delivery and recovery

Open **QR Admin → Software Updates → Deployment overview**. Check updater contact, observed holds, pending jobs, failed installs and signed rollback availability separately. The one-hour filter is a review prompt. Investigate connectivity and the updater before retrying. Local Windows recovery and server package retention require separate verification.

After building the API run `node scripts/verify-update-set.mjs ARTIFACT_DIRECTORY < inventory.json`. Use JSON with a devices array of installed version, previous and target fields, a releases array of version and signed envelope fields from the available catalogue, and optional include listing newly published versions. Scope input to the property and omit retired packages. The command verifies signature, expiry, version, edition, file size and SHA-256 for every referenced installer. Verify the separate Legacy Auto Setup wrapper against its signed payload mapping and embedded checksums.

Apply the additive task-expiry migration before switching the API image. Keep the existing view filter when rolling back. Older clients omit the new optional field. Preserve the previous production images, signed packages and assignment snapshot. Recheck service health, protected endpoints, portal assets and downloads after rollout.
