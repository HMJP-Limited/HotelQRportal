# Staff reporting and oversight

The Staff Portal sidebar and POS desktop Menu use the same access checks. Reports need a connection. Offline orders and payments appear after synchronisation. Use RC48.32 for the cumulative release.

## Reporting access

In QR Admin open Staff Management, select a person, then open Roles & scope and Reporting access. A hotel super admin can change another person's profile and confirm with MFA. Each profile uses that person's existing hotel and outlet assignments. Custom replaces inherited reporting capabilities. Additional rights extend a profile. Order changes use the existing order policies.

| Default or profile | Transaction Centre | God View | Tax | Export |
| --- | --- | --- | --- | --- |
| Supervisor, hotel administrator | Yes | No | No | No |
| Manager | Yes | Yes | No | Yes |
| Accountant | Yes | Yes | Read and prepare | Yes |
| Director / owner reporting profile | Yes | Yes | Read | Yes |
| Super admin | Yes | Yes | All | Yes |
| Other | By grant | By grant | By grant | By grant |

A manager assignment with a Supervisor job title defaults to supervisor reporting. Review legacy manager assignments without job titles. Assigning a Director reporting profile does not grant system administration or change the person's other privileges. Keep preparers separate from filers. Grant NRS operations separately for trusted users with hotel-wide Tax access.

## RC48.29 Transaction Centre

Choose outlet, staff and period. Actual shift replaces the period, selects that staff member and uses the recorded shift boundaries. Recent shifts include extensions. Calendar windows start at hotel midnight, weeks start on Monday, and the end is exclusive. Use Custom for exact times up to 370 days. Choose the financial year start month for a fiscal view.

Sales follow order attribution and split shares. Collections follow the cashier and collection date. Outstanding is the remaining balance on orders placed in the window, reflecting subsequent payments. Check the Tills & handover tab for the overlapping cash drawers, cash variance and close status. Use the existing Till handover workflow to transfer responsibility. Click an order number for items and recorded edits. Only the source outlet can open the full history. Use the export controls for the full period summary irrespective of the active tab.

## RC48.30 God View

Figures refresh every 30 seconds while visible. Compare against the equivalent elapsed part of the preceding interval. Alerts include unpaid orders by age, stock by available units and terminals with stale heartbeats. Adjust thresholds in the current view. Hotel-wide room figures depend on recorded stays. Duty is roster or shift data. Stock and device states are live only. Kitchen stages and balances can change after the order period. RC48.32 adds on-demand hotel totals snapshots from midnight to capture, with the most recent 100 in the selected period.

## RC48.31 Tax & Compliance

Review order VAT and reconcile supply dates to invoices. Record input VAT, credit and debit notes only once. Enter an assessment for other taxes using approved external payroll, accounts and state records. Amounts are in major currency units. Use a unique document reference and a secure evidence location. The spreadsheet import accepts 200 rows per batch and rejects the entire import on error. Pair a deadline with its filing by tax category and reference.

Recording a filing seals that category and month in the register. The preparer cannot record their own filing. Enter payments separately. The register stores evidence references. Retain the source documents in the controlled accounting archive. Filing entries record submissions made outside this app. Excel includes the register when viewing the whole hotel. Declared VAT, input eligibility and treatment of internal consumption need accountant review. An absence of recorded tax does not establish an exemption.

## RC48.32 E-invoicing

Use the NRS e-invoicing panel within Tax & Compliance. Local simulation uses synthetic values and makes no network submission. Configure onboarding, TIN and approved NInvoiceX credentials through QR Admin before using the external sandbox. Verify invoice classification, buyer details, rounding, IRN and provider acknowledgement with the accountant and provider before production activation. Mixed or unclassified rates require review. Check provider status before retrying any uncertain transmission. Keep reported and cleared records and reconcile amendments externally. No tax return or bank payment is submitted from these reports.
