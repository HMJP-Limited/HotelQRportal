# LadyLynx POS payroll transfers

## Before activation

Existing checkout credentials do not enable payroll. Provision a separate merchant disbursement account per hotel and provider. Test name resolution, transfer limits, amount units, insufficient funds, delayed confirmation, fees and reversals with the provider before authorising production. Keep the production switch off during certification. The automated tests simulate network responses.

The API reads LADYLYNX_PAYOUTS from the server secret store as a JSON object keyed first by property ID and then by exact provider name. Each entry requires a secret, a positive integer limitMinor in kobo and a boolean live flag. Do not store secrets in guides, approval records, client settings or Git.

| Provider    | Additional fields                                                                                                                        | Verification                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Paystack    | Transfer secret in secret                                                                                                                | Verify by reference and match the recipient         |
| Monnify     | apiKey and source account number in source                                                                                               | Query the single disbursement summary               |
| Flutterwave | v3 secret key in secret                                                                                                                  | Find the reference and query the unique transfer ID |
| CoralPay    | Fast Channel username in apiKey, password in secret, merchant ID in source and merchant-confirmed HTTPS FastChannel API base in endpoint | NameEnquiry, SinglePost and TransactionQuery        |

The Fast Channel document gives a test host. Confirm the production host with CoralPay. Bank Link is for inbound payments. Never substitute its credentials. Use a single dedicated merchant session per property. Complete any required provider-side verification independently.

## Approve a monthly payroll

1. Assign separate preparer, treasury, reviewer and administrator responsibilities. In QR Admin enable the settlement desk. Record the controls and complete two independently closed pilot months.
2. Freeze the run. Independently check employee lines. The internal reconciliation option accepts a single CSV line beginning with CONTROL followed by gross, deductions, net and employer cost in naira. A second reviewer must approve. Totals alone cannot detect offsetting employee errors.
3. Treasury records the bank verification and payout destination. Check the provider bank code, registered holder name, account and expiry with the employee using an independent channel. Another reviewer approves the masked record.
4. Complete the readiness review on the day of authorisation. In QR Admin set the provider, batch maximum, expiry date and approval reference. Live authorisation requires provisioned credentials and a separate approval.
5. Treasury selects Queue LIVE payroll, the reconciled run, gateway and full net amount. An independent approval creates the expense and liability postings and queues the transfers. Never upload a second bank file for that run.
6. Refresh Settlement to monitor the reference, amount, status, last check and check count. Checking means the outcome is still open. Attention requires investigation. A lost response permits status lookups only. Do not resend. Rejected or unresolved entries need operator investigation with the bank. Only a confirmed rejection permits a separately reviewed replacement. Never reroute an unknown outcome.
7. Match the statement, fees and reversals independently. Check creditor payments and submit remittance evidence before independent monthly close. File returns with the authorities separately. Use the separate approved supplement transfer action for off-cycle payments. Include these in the filing reconciliation.

Pausing an approved policy stops new sends after workers observe it. It cannot recall an instruction already sent. Review every outstanding reference with the provider before changing merchant accounts or credentials.

## Outbound events

Create a webhook subscription per destination in QR Admin. Select only the required events and protect each signing secret separately. Subscribe to payroll decisions, transfer outcomes and ledger postings as appropriate. Verify HMAC-SHA256 over the event ID, timestamp and raw request body joined by dots. Reject stale timestamps and deduplicate event IDs before applying any change. Test delivery and replay before relying on a receiver. New activity events contain record metadata. Retrieve private records only through authorised workflows.

## Merchant rotation and receipt checks

Keep secrets in the deployment vault. To rotate, provision a separate provider key such as Paystack@wages within the property object. Record the alias wages under Merchant credentials. Preserve old profiles until every reference is resolved. Changing the active profile does not change the alias captured for an earlier transfer. Use Treasury balance checks before approval. CoralPay Fast Channel requires independent balance evidence. Resolve a post-clearance exception with the bank before recording either confirmation or reversal. A failed status lookup cannot establish a reversal.

## Statutory review and manual filing

A Payroll preparer or independent reviewer with exports enabled can download from a reconciled payroll record. Complete step-up authentication. Store files only in the restricted payroll folder. Each PDF worksheet covers one authority or scheme. None is proof of payment or submission.

1. Check the period, tax year, approved effective policy and employee declarations. Enter contribution identifiers in Payroll. Resolve any Check identifier flags. Confirm employer numbers and the current return template with the authority.
2. Download the filing worksheets, annual register, remittance evidence and supplement register. Match the year-to-date months to signed runs. The regular register excludes off-cycle corrections. Investigate gaps and adjust the authority return for approved supplements and credits. Independently verify all totals.
3. Split the PAYE schedule by the correct authority. Keep only the relevant employees and the columns requested in its current template. Use Download by tax authority or pension administrator for separate CSVs. Use separate pension files for the relevant PFAs, confirming employer code, RSA PIN and contribution splits. Keep the internal register private.
4. Reconcile housing, compensation, health and training amounts to the current assessment. Keep employer registration, applicable exemption evidence, staff schedules, receipts and any additional supporting statements requested by the authority.
5. The authorised officer submits through the appropriate portal. Record the receipt in Settlement and the official acknowledgement against the correct calendar entry in Filing evidence. Verify both independently before close. A timeout requires a lookup with the authority before trying again.

| Record                                            | Submission route                                                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| PAYE monthly schedules and annual employer return | Applicable state or FCT revenue service, for example [Lagos](https://etax.lirs.net/) or [FCT](https://fctirs.gov.ng/faq/) |
| Pension                                           | [PenCom PCRS](https://www.pencom.gov.ng/wp-content/uploads/2025/11/PCRS.pdf) through an approved provider                 |
| NHF                                               | [FMBN employer service](https://ibank.fmbn.gov.ng/)                                                                       |
| Employee compensation                             | [NSITF ECS](https://ecsonline.nsitf.gov.ng/)                                                                              |
| Training                                          | [ITF employer service](https://www.itf.gov.ng/employer_reg/)                                                              |
| Health                                            | [NHIA](https://www.nhia.gov.ng/faq/) or the applicable scheme administrator                                               |

These routes require employer access. Direct filing needs the authority's current schema, an authorised integration account, a test submission and an independent acknowledgement check before activation.

## Attendance terminal pilot

Choose a supported vendor log interface. Candidates include [ZKTeco SpeedFace V5L](https://www.zkteco.com/en/SpeedFaceSeries/SpeedFace-V5L-Series), [Hikvision MinMoe](https://tpp.hikvision.com/solutions/TimeAttendance-Integration) and [Suprema BioStation 2](https://kb.supremainc.com/kbtest/doku.php?id=en%3Alog_management_api). Confirm the firmware, event IDs, licensing and access to attendance logs first. Raw door swipes require pairing and exception checks in the vendor system. Only send completed intervals. Never export face or fingerprint templates.

1. Enable timekeeping. Register each bridge with an exact device and outlet code in QR Admin, then have a second administrator approve. Provision LADYLYNX_CLOCKS as an object keyed by hotel UUID then device code, with a unique high-entropy key of at least 32 characters per terminal. Bind LADYLYNX_CLOCK_KEY on the bridge to its own key only.
2. Export a UTF-8 CSV with header number,arrival,departure,breakMinutes,outlet,eventId. Use hotel-local YYYY-MM-DDTHH:mm. Codes contain only letters, digits, underscore or hyphen. Use an immutable event ID per device. Check overnight dates, unpaid breaks, staff mapping and totals.
3. Validate with `python3 scripts/clock-intervals.py file.csv HOTEL_UUID DEVICE`. Map different headers with --columns in the same field order. To send the reviewed records, add --submit and the approved HTTPS API origin. A partial failure can be retried with the same IDs. The bridge checks the five-minute timestamp window and signature and rejects altered duplicates. An acknowledgement means received, including a prior submission that may have been declined.
4. HR checks pending intervals in Roster. Review exceptions against the terminal log, correct invalid records using a new event ID after decline, and independently approve. Compare approved minutes with payroll before freezing the period. Pause a compromised clock immediately and replace its key.

## Pilot verification

Test duplicates, loss of network after dispatch, declines, independent approvals, invalid signatures, closed months and out-of-scope users on a test property. Confirm instructor sign-off and role visibility. Check the operating bank and statutory portal acknowledgement separately. Publishing an installer does not assign it or activate salary payments.

### Optional PayPen schedule draft

QR Admin can enable local draft generation after verifying the employer code and mapping each exact PFA name to the provider's current code. The Payroll and Review teams can then download a mandatory-only JSON draft from a reconciled monthly run. Check unique RSA PINs and both contribution amounts. Voluntary and other contributions are zero in this draft. Handle these and any supplements separately. The [PayPen schedule reference](https://paypen.ng/docs/employer/schedule-creation) shows HTTP examples. Confirm an authorised HTTPS service and employer profile before considering any transmission. This action only downloads a private file.
