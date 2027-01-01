# People & Payroll | Monthly settlement pilot

Use this workflow for a parallel monthly payroll check. Keep the existing payment, filing and accounting processes in place. HotelQR records evidence supplied by staff. It cannot confirm a bank transaction independently.

See the [staff and payroll pilot guide](staff-payroll-pilot.md) for employee-level comparisons and the payment restrictions in this branch.

## Enable the desk

In QR Admin → Settlement controls, enable the settlement desk, enter the change reference and reason, and send for approval by a different administrator. The desk starts disabled. Enable certificates and payroll exports to allow Payroll Review to download the private A4 report. Restrict downloads to trusted devices.

Assign separate Treasury and Payroll Review operators. Plan for two reviewers because one submits the close and another approves it. A Treasury operator cannot approve settlement evidence.

## Check a month

1. Reconcile the monthly preview with independent payroll figures. Open People & Payroll → Settlement and select the month and run reference. Check the outstanding payees and creditor balances.
2. Treasury enters Bank evidence for each positive net payment using the exact net amount and a distinct original reference. If the result is unknown, use Investigate bank response and cite the bank's follow-up evidence. Await approval. Only confirmed rejection permits another attempt. A cleared result settles the original attempt.
3. Use Match bank statement. Paste one line for every positive net payee, preserving leading zeros. Use the original payment reference, including when a later investigation confirmed clearance. For example, the following two fictional payments use amounts in naira without thousands separators.

```text
001,125000.00,SAMPLE001
002,94000.50,SAMPLE002
```

Omit column headings, account details and other bank transactions. Check the source independently. The statement fingerprint on the report covers the trimmed text entered into HotelQR. Keep the original statement securely for review.

4. Record remittance evidence against each applicable creditor. Partial amounts reduce the balance after review. Give every allocation a distinct reference and cross-check against the original receipt to avoid duplicate allocation. Record any filing acknowledgement separately in Filing evidence.
5. Clear pending reviews. In Verify monthly settlement, enter independently checked net pay and employer cost. The close date must cover the evidence dates and cannot be in the future. A different reviewer must check the evidence and approve. Approval locks the monthly settlement. Check all references before approval.
6. Download the A4 verification PDF and complete the signature and date after independent review. Retain it according to the hotel's payroll records policy.

The certificate excludes off-cycle reviews. It documents a simulation and does not authorise payments, submit statutory returns or post journals.
