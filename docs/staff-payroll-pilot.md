# Staff records and parallel payroll

This branch is for payroll comparisons only. Live salary transfers, replacement payments, off-cycle transfers, balance checks and bank instruction files are disabled. Existing queued instructions stay queued. The dispatcher may look up the status of transfers already submitted. The pilot leaves staff purchases unpaid in the point of sale. Use a training property and fictional bills for the entire rehearsal. Continue using the authorised payroll process for actual wages, remittances and filings.

## HR and the staff register

1. Open **People & Payroll → People → Staff migration centre**. Compare the directory with HR’s signed staff list, including duplicate names, local staff numbers and staff with multiple roles. Operational shift windows help identify accounts to review. They do not establish hours worked.
2. Use **Prepare file** to prefill the account details. Confirm the legal name, approved staff number, start date, department and employment evidence. Keep confidential identifiers in the approved records store. File approval leaves the sign-in account unchanged.
3. For an approved linked file with a missing number, choose **Confirm directory number**, supply the evidence reference and request independent approval. Only a blank number on the same active local account can change. Existing numbers, roles and passwords stay intact. Investigate conflicts with the staff administrator.
4. Use **Explain a non-payroll account** for an unlinked account that should be excluded from onboarding. Supply a dated reason, expiry and approval reference. An exclusion never stops pay for an employee. An approved file supersedes it. Staff without a login need private statement delivery and a documented route to HR.
5. Review account invitations separately from workforce onboarding invitations. Check the intended recipient and access before reissuing a link in staff administration. Use the evidence and exit sheets to follow up expiring documents, expired records and still-active logins. Multi-property and privileged accounts require administrator review. The exit report itself changes no access.

![Staff migration on a phone using fictional data](images/payroll-pilot-mobile.png)

## Attendance and leave

Use approved work intervals with recorded breaks. A shift is assigned to its arrival month, including an overnight shift. Check split duties, missing punches and premiums with the supervisor. The staff login window never becomes a payable time record.

Use **Balance** for opening leave credits, **Monthly leave accrual** for a completed employment month and **Cancel approved leave** for a reviewed reversal. Cancellation keeps the original history and restores consumed credits. Late changes to reconciled leave require a separate correction.

**Annual grade progression** provides three choices for unpaid leave. HR and Finance must agree on the method before setup.

| Method | Effect on fixed pay |
| --- | --- |
| Review only | Leave is recorded and salary stays unchanged. |
| Prorate | Deduct approved working-day units using calendar days in the month as the divisor. |
| Calendar dates | Deduct every date in the absence, including rest days. |

For partial unpaid leave crossing months or rates, enter exact dates such as `2026-04-30=0.5,2026-05-04` for 1.5 units. Entries must be unique, in range and add to the approved units. Review a fully unpaid month separately. The engine holds the preview when no paid days remain.

## Finance and independent review

- Configure the approved policy, grades, contracts, declarations, scheme treatment and pay period before preparing a month. January 1 of the current or a future unprocessed year can start an approved tax table. No rate change is supplied by this branch. The built-in basis remains an estimate. Obtain an independent check of contributions, tax and reporting requirements.
- Review **Payee coverage**. Resolve missing terms, missing declarations, excluded workers and missing or unexpected lines. Confirm approved hours separately. The comparison uses the current month and the most recently approved run.
- Record benefits only after HR enrolment. Use a documented exemption, a verified non-cash value for the PAYE estimate or an amount already handled by the external provider. The value does not increase cash gross. Record any separate authorised recovery once.
- Enter signed **Deduction limits by class** as full-month policies. A breach stops the calculation for review. The existing one-third check on total deductions when staff purchases are included still applies. Review consent, outstanding loans and previous payments independently.
- Use **Prior payroll through month** once per person and year before the first overlapping internal month. **Independent year-to-date comparison** checks approved opening figures, reconciled months and approved supplements. The source sheet identifies each item. These controls leave the monthly statement, external tax inputs and filing worksheets separate. Recheck after supplements or a change of period.
- Submit a monthly preview to a different authorised reviewer. A person cannot approve their own submission or a run containing their own pay. Assign reviewers who can independently cover every employee. An input change can require a new preview. Decline stale drafts and rebuild them from approved records.
- **Reconcile** expects one headerless row per employee in the order `number,gross,deductions,net,employerCost`. Totals alone cannot pass. **Parallel payroll check** expects `number,gross,paye,employeePension,otherDeductions,net,employerCost`. Other deductions exclude PAYE and employee pension. Older four-amount parallel checks remain readable and require review.
- **My Employment** lets the employee open a reconciled period, download a private payslip and start a correction request. Add the details before submitting. Reconcile the separate off-cycle register and historical amounts to the year totals.
- Record a balanced opening trial and obtain evidence for the launch checklist. Confirm that two distinct active reviewers can act. Rehearse two consecutive closed months with employee-level comparisons. Completing these steps cannot enable live payments in this build.

## Engineering checks

Use a disposable PostgreSQL database with a name ending in `_test` and no production credentials. Apply migrations with the repository tooling. The tests use injected responses for external payment paths. Do not run them against hotel data.

From `single/apps/api`, run the payroll unit and database checks.

```sh
pnpm exec vitest run src/foundation src/auth/staff-permissions.spec.ts src/manager/shift-plan.spec.ts
pnpm exec vitest run --config vitest.integration.config.ts workforce.integration activation.integration staff-revocation.integration
```

From `single`, build the staff portal and run its desktop and mobile flows.

```sh
pnpm --filter @hotelqr/staff build
pnpm exec playwright test --config staff-workspaces.playwright.config.ts payroll-pilot.spec.ts
```

The API uses the existing workforce record store. No schema migration is required for these forms. Release the API, dispatcher and both portals together in an isolated environment. Before reverting, preserve the record history and ensure readers understand the new form kinds. Do not start a previous payment-enabled dispatcher against queued instructions.
