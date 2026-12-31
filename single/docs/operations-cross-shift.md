# LadyLynx POS · Cross-shift review

Open **Hotel Operations → Cross-shift review** on the staff portal or Windows app. The live list follows the property, independent of the date selected for the sales report. It refreshes every minute while no editor is open. Choose a group, filter for urgent or unassigned work, or search by order, location or handler. Totals reflect the visible records, grouped by currency.

## Who can see what

The server rechecks active property assignments. Property-wide sales access exposes the due and captured queues. Property-wide service access exposes outstanding preparation and split receiver gaps. Seeing a delivery exception alone does not grant access to the payment amounts. Owner access includes launch checks, staff requests and approved Windows terminals. Coordination permission controls Assign review. Existing assignment, backup, note, completion and independent verification rules apply.

## Resolve one order once

1. Check the order reference and original staff event. For a split, inspect each destination and confirm the actual receiver. Do not substitute the person reviewing the ticket.
2. One record can show several issues. Balance due takes priority, followed by missing receiver, preparation and capture awaiting service confirmation. Read the evidence column for all applicable checks.
3. Match every receipt against the original collection or late settlement. Check reversals and partial payments. A capture can coexist with an amount due. Do not collect again based on an alert.
4. Check the kitchen and delivery history before asking anyone to reprint or prepare a meal. Record a missing handover as an unresolved exception.
5. Use Assign review to choose a responsible person, a deadline and a note. Add evidence references without attaching secrets or bank details. Reopen the existing follow-up from the handler button. A separate reviewer should verify completion.
6. Use the authorised source workflow for any decision. Resolving a follow-up does not approve a void, collect money or change a kitchen ticket. The live alert remains while the underlying facts still require action.

## End of shift

Review capture dates in hotel time. Closeout counts use the recorded report date and outlet. A missing settlement link can be legitimate for some methods. Compare cash, transfers, terminal and room postings separately. Confirm the physical stock count, verify receipts and adjustments against documents and sign both stock reports. Check breakfast service dates against each shift before close.

## Technical verification

Run the API cross-shift integration suite against a dedicated migrated test database. The browser test exercises the dashboard, totals and assignment form. Run the payroll and booking rehearsals only with approved testing fixtures. A passing simulation does not establish live provider or hardware readiness.

On the backup host, run `python3 -I config/resources/verify-latest.py` to verify the current encrypted offsite object against the backup manifest. Use the separate isolated restore rehearsal to validate a fresh database snapshot. Recovery of a particular encrypted archive requires the recovery key holder.

Install `config/resources/retention-space.conf` as a drop-in for the retention service. Compare the before and after journal entries for one invocation by multiplying available blocks by bytes per block. Net filesystem change includes concurrent writes. The hooks perform no deletions.
