# Phase 1 · Hotel controls

Open **Staff portal → Management → Hotel controls**. Check the property selector before entering data. A hotel-wide account sees only the areas granted to it. Orders, cash collections, bank credits, supplier documents and existing close records continue to come from their original workspaces.

## Owner decisions before cutover

| Decision | Who prepares it | Where to record it |
| --- | --- | --- |
| Approve the departmental structure, effective dates, centre codes, heads and budget owners | Operations | Governance → Cost or profit centre. A second administrator or owner reviews it. Use the same centre code with a later effective date when responsibility changes. |
| Decide who can handle private records, rooms and audit evidence | Hotel owner | Governance → Assign or remove a duty. Choose an active property-wide assignment for another employee. No duty is assigned by the migration. |
| Agree on signatories, substitutes, thresholds and deadlines | Owner and finance lead | Governance → Set an approval route. Enter the limit in hotel currency. Zero means one independent review. A higher amount than a positive limit requires two reviewers. |
| Approve account codes, cost evidence, opening balances and the first cut-off date | Finance lead and independent reviewer | Accounts → Map ledger account, then Reconcile an account. Use the existing Store & Inventory workflow for approved opening entries. |
| Choose the authoritative reservations calendar, rates, capacities and deposit rules | Reservations lead | Reservations. Check the external diary and in-house guests before accepting a booking. |
| Approve evidence retention, review interval and the restore operator | Owner and independent auditor | Governance → Set audit review policy, then Record a restore drill. The retention period is a minimum. There is no automatic purge. |
| Require the new checks at close | Hotel owner | Only after the trial, use Governance → Require verified periods. This is a permanent setting in the portal. |

## Roles and review

Owners administer the controls. Property administrators manage centres, rooms and finance. Accountants manage financial entries. Front desk users work with room availability and bookings. The additional HR and Payroll duties are separate. Housekeepers receive assigned tasks only. An inspector assigns and checks work. Auditors can inspect financial evidence and verify recovery. Assigning a specialist duty adds to that person's existing permissions. Use a restricted underlying role when segregation is required. Removing the role assignment ends its duties.

The Reviews tab shows requests, their deadlines and decisions. The maker, the affected employee for personnel records and a prior endorser cannot sign the final decision. For a routed expense the creator and submitter are also excluded. A substitute may act after the deadline or if the original reviewer cannot act. The owner can resolve overdue requests only if eligible. If the approval route or authorisation changes, reject or withdraw an obsolete request and resubmit. MFA is required for approval, specialist duties and owner policy changes. History retains a restricted decision trail with supporting references. Keep passwords, bank credentials and guest contact data out of notes.

**Expenses** is optional. Setting a route for this area immediately requires an independent release before Finance can approve or void an expense. Choose the correct expense, operation, amount and supporting reference. A change to the expense or route invalidates the release. A release is consumed by the matching Finance decision. Establish sufficient independent staff before enabling this.

## People and rooms

1. HR submits employment dates, contract reference, grade and supervisor. Once approved, record attendance or leave within the contract dates. Use the date a shift started for overnight shifts. Payroll submits the pay-period amounts for review. Net pay is a register entry only. No bank transfer or statutory payroll filing occurs.
2. Assign room types and capacity, then create dated rate plans for those type codes. Use a unique booking reference. A hold reserves each night up to, but excluding, departure. Confirm before expiry. Live stays block conflicting work. This local calendar does not synchronise an external booking engine, check guests in or issue door keys.
3. Record a confirmed booking's deposit only after checking the receipt. It posts against Guest advances after approval. Refunds need their own verified reference. Clear deposits before cancellation. These entries do not initiate bank payments.
4. Assign cleaning to a housekeeper. The worker marks the room cleaned. A different inspector returns it for rework or releases the vacant room. Resolve active stays before release.

## Financial acceptance

1. Review open orders, payment evidence, costs, outstanding expenses and settlement matches in the source workspaces. A captured payment alone cannot establish delivery. Resolve each exception on evidence. Never clear orders to meet a cut-off.
2. For each of seven consecutive completed hotel-local dates, close every active outlet's business day, including zero-activity days. Reconcile tills and match payment evidence. In Accounts select the date and submit independent cash, POS, transfer and other receipts net of refunds for each outlet. Record where the evidence is held. An independent reviewer verifies each day. Changed source totals invalidate stale verification.
3. Compare the cumulative signed balance of each account with its independent schedule. Enter debits as positive and credits as negative. Resolve missing costs, missing mappings, foreign currency differences, outstanding orders, unposted expenses and late changes. Compare with the trial balance and statements in Store & Inventory. Figures remain provisional until reviewed.
4. For an error use Correct a journal entry on the source date. A reviewed reversal posts now with its own reference, within the remaining reversible amount. Document the business reason and use the appropriate original workflow for any replacement. A reversal neither edits the source order nor refunds a customer.
5. After owner activation, obtain independent authorisation for the same cut-off in Accounts, then complete the actual Close Period in Store & Inventory. Current evidence is rechecked on finalisation. The authority is single-use. Reopening follows the same two-stage process for the latest period. Keep its original snapshot and review subsequent corrections before closing again.

## Recovery drill

Restore a protected backup to an isolated database, with external jobs and outbound connections disabled. Record the backup ID, restore date and test output in the independent evidence store. Obtain the closed-period fingerprint from **the restored copy** using the query below. Replace the property parameter with the property ID through a bound parameter. Select the corresponding period in Governance and submit this digest and the evidence reference for independent verification. An empty result means no eligible snapshot is available. A checksum comparison is only one part of the drill. Test application access, order and payment totals and supporting documents separately.

```sql
SELECT s.document, s.through_day,
       encode(sha256(convert_to(string_agg(jsonb_build_array(
           f.event, f.reference, f.location, f.debit, f.credit,
           f.amount, extract(epoch from f.created)
       )::text, ',' ORDER BY f.event), 'UTF8')), 'hex') AS fingerprint
FROM store_periods22 s
JOIN store_closed24 f USING (document, property_id)
WHERE s.property_id = $1 AND s.opened_by IS NULL
GROUP BY 1, 2 ORDER BY 2 DESC;
```

## Deployment and rollback

Apply the additive hotel foundation migration before serving the new API. Deploy API before the staff bundle. Confirm the protected endpoint rejects anonymous requests, the original balances match and the portal displays only authorised areas. If rollback is needed, restore the previous staff and API images together and preserve the added tables and evidence. If the owner has activated mandatory policies, pause affected approvals and closing until the checks are available again. Never restore over live transactions as part of a software rollback.
