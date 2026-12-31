# People & Payroll follow-up

This change extends the parallel payroll workspace. Existing payroll, banking and filing procedures remain authoritative. The code requires migration 20261229000400_people_files and matching API and portal builds. It has no effect on the RC48.133 installer.

## Setup

1. Verify encryption key recovery and the approved retention policy before collecting documents. Apply the migration to a test database. Back up the two additional tables with the personnel register and preserve the key separately.
2. In QR Admin under Access → People & Payroll → QR Admin, submit **Workforce tools** for separate approval. Documents, clock, prior-period corrections, exports and off-cycle reviews start disabled. Choose every setting in each replacement proposal. Use Employer & schemes for the existing timekeeping, leave, preview, statements and external PAYE controls.
3. Link staff to approved employee files and ensure contracts, supervisors, direct reports and specialist duties are correct. Do not share employee login credentials. Test an unrelated employee account and the reviewer before using real files.

## Working instructions

| Who | Task | What to check |
| --- | --- | --- |
| HR | People → Personnel documents | One PNG or JPEG page per reference, up to 585 KiB. Use only approved categories. Images are re-encoded and encrypted. HR downloads are logged and require step-up. Declining removes the scan. Approved scans persist. |
| Staff | Overview → Clock in | The hotel server supplies local time and the assigned outlet. This requires connectivity. Clock out with unpaid break minutes within 24 hours. Use the missed punch option for exceptions. A supervisor or HR checks the interval before it counts. |
| Staff | Self service → Request leave | Enter the full date interval and eligible working days. Approved paid leave reduces available credits. Unpaid leave does not automatically change salary. Old message-only leave requests still require ledger entry. |
| HR | Overview → HR follow-up | Check overdue and upcoming reviews, expiring contracts and missing induction. Exit clearance records confirmation. Disable access separately and verify final pay. Follow-up reminders appear inside the workspace. |
| Payroll | Prior period corrections | Cite the original reconciled month. Apply authorised arrears or recovery in a later open month. Use a unique source reference across adjustments, corrections and off-cycle entries. |
| Payroll | Year-to-date PAYE | Choose External PAYE for the period. Enter provider-certified cumulative liability and prior withholdings for the same tax year. Include other applicable runs. A credit requires provider review. Do not duplicate the monthly provider input. |
| Payroll and reviewer | Off-cycle review | Independently check provider figures and supporting evidence. A separate reviewer approves. These entries stay outside monthly previews, journal exports and year totals. Check they are not included under another reference. |
| Staff | Self service → My payroll previews | Download the private PDF on a trusted device. Year totals cover reconciled HotelQR monthly previews only. Local downloads remain on the device until removed. |
| Payroll and reviewer | Reconciled monthly run | Download the register, liabilities or balanced journal CSV. Import staff numbers as text. No export initiates a payment, submission or general ledger posting. |
| Management | Overview | Compare the latest 12 reconciled periods. Small groups have restricted financial totals. The contract and exit counts use current HR records. |

## Before enabling live processing

Complete the staff census and independent policy validation. Define retention and deletion procedures, including local downloads and backups. Approve providers, account mappings, integrations and recovery controls. Run two independent monthly comparisons, including irregular pay, corrections and off-cycle entries. Resolve all variances before a separately authorised production cutover.
