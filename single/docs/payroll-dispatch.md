# LadyLynx POS payroll transfers

## Before activation

Existing checkout credentials do not enable payroll. Provision a separate merchant disbursement account per hotel and provider. Test name resolution, transfer limits, amount units, insufficient funds, delayed confirmation, fees and reversals with the provider before authorising production. Keep the production switch off during certification. The automated tests simulate network responses.

The API reads LADYLYNX_PAYOUTS from the server secret store as a JSON object keyed first by property ID and then by exact provider name. Each entry requires a secret, a positive integer limitMinor in kobo and a boolean live flag. Do not store secrets in guides, approval records, client settings or Git.

| Provider | Additional fields | Verification |
| --- | --- | --- |
| Paystack | Transfer secret in secret | Verify by reference and match the recipient |
| Monnify | apiKey and source account number in source | Query the single disbursement summary |
| Flutterwave | v3 secret key in secret | Find the reference and query the unique transfer ID |
| CoralPay | Fast Channel username in apiKey, password in secret, merchant ID in source and merchant-confirmed HTTPS FastChannel API base in endpoint | NameEnquiry, SinglePost and TransactionQuery |

The Fast Channel document gives a test host. Confirm the production host with CoralPay. Bank Link is for inbound payments. Never substitute its credentials. Use a single dedicated merchant session per property. Complete any required provider-side verification independently.

## Approve a monthly payroll

1. Assign separate preparer, treasury, reviewer and administrator responsibilities. In QR Admin enable the settlement desk. Record the controls and complete two independently closed pilot months.
2. Freeze the run. Independently check employee lines. The internal reconciliation option accepts a single CSV line beginning with CONTROL followed by gross, deductions, net and employer cost in naira. A second reviewer must approve. Totals alone cannot detect offsetting employee errors.
3. Treasury records the bank verification and payout destination. Check the provider bank code, registered holder name, account and expiry with the employee using an independent channel. Another reviewer approves the masked record.
4. Complete the readiness review on the day of authorisation. In QR Admin set the provider, batch maximum, expiry date and approval reference. Live authorisation requires provisioned credentials and a separate approval.
5. Treasury selects Queue LIVE payroll, the reconciled run, gateway and full net amount. An independent approval creates the expense and liability postings and queues the transfers. Never upload a second bank file for that run.
6. Refresh Settlement to monitor the reference, amount, status, last check and check count. Checking means the outcome is still open. Attention requires investigation. A lost response permits status lookups only. Do not resend. Rejected or unresolved entries need operator investigation with the bank. A replacement transfer is deliberately blocked for the same employee and run.
7. Match the statement, fees and reversals independently. Check creditor payments and submit remittance evidence before independent monthly close. File returns with the authorities separately. Off-cycle reviews remain separate from this queue.

Pausing an approved policy stops new sends after workers observe it. It cannot recall an instruction already sent. Review every outstanding reference with the provider before changing merchant accounts or credentials.

## Outbound events

Create a webhook subscription per destination in QR Admin. Select only the required events and protect each signing secret separately. Subscribe to payroll decisions, transfer outcomes and ledger postings as appropriate. Verify HMAC-SHA256 over the event ID, timestamp and raw request body joined by dots. Reject stale timestamps and deduplicate event IDs before applying any change. Test delivery and replay before relying on a receiver. New activity events contain record metadata. Retrieve private records only through authorised workflows.
