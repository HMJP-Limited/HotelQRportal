# LadyLynx POS · RC48.335–344 commissioning

## Before rollout

Review QR Admin storage first. The inventory is a snapshot. Shared files and installed dependencies cannot be retired through the historical build queue. Confirm workspace ownership and closure before approving a retirement. Keep the independent recovery key off the production host. See [Offsite recovery](../config/resources/OFFSITE.md) for setup and restore tests.

## Booking and Reception

1. In the room register, compare existing numbers and QR identities with the signed inventory. Choose the category and capacity per room. Stop on duplicate identities, stay conflicts or missing evidence. Preparing the CSV does not import it.
2. Inspect the import preview, obtain independent review and verify the old QR against the same room before releasing availability.
3. In Rate plans, select the dates and guest count and open the forecast. Resolve rate ties and missing nights. Simulate occupancy, cancellations and no-shows. Treat projected gross as an estimate. Test a known quotation before publishing a rate.
4. In Reception layout, rehearse QA-104. Include the offline retry and reconcile the folio. Save the certificate and have a second person observe a practical trial.

## People and payroll

1. HR selects the existing login, enters a unique evidence reference and chooses an expiry within 30 days. Another HR user reviews the invitation. The intended user opens My Employment and submits against the approved invitation.
2. Check the staff file for duplicates. Record references to protected documents, not full identity or account numbers. Verify the declaration before opening a personnel file.
3. In Payroll sandbox, compare gross, deductions, employer cost, service shares and net by month. Test an exit, a failed bank transfer and a reversed transfer. Sandbox assumptions are examples. Require independently approved source data for a parallel run.
4. In management accounts, check departmental movements against the same month and report date. Investigate clearing entries, outstanding salaries and statutory changes. Check delivery attempts independently of the accounting result.
5. QR Admin may opt into department controls. A paused, expired or unverified enrolled department blocks new reconciliation across the property. Complete the trials and approve a fresh Live submission to resume. To pause again, submit Paused for a second reviewer. This does not reverse existing entries or cancel a transfer.

Publishing installers leaves terminal targets unchanged. Verify the signed hashes before selecting any pilot devices in a separate rollout.
