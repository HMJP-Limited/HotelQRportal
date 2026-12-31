# LadyLynx POS • Supervisor duty review

RC48.365 shares the duty dashboard between the staff portal and both Windows editions. Publishing an installer leaves device targets and staff assignments intact.

## Configure a controlled pilot

In QR Admin, open the team member and expand **Additional responsibilities**. Choose the page and review the existing tasks before saving. The pilot button adds selections to the form on that page. It does not save or change a role. Review expiry settings for existing tasks on the same page.

| Page             | Tasks to consider                                                              | Decision                                                                      |
| ---------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Hotel operations | ops.coordinate, duty.bills, duty.counts, ops.rooms, ops.breakfast, ops.service | Six pilot tasks on a property Supervisor assignment                           |
| Shift handover   | handover.manage                                                                | Seventh pilot task, including reopen                                          |
| Hotel operations | duty.splits                                                                    | Delegate read-only split inspection where needed. Both ends must be in scope  |
| Shift reports    | shifts.history                                                                 | Add team history to a Supervisor's own history                                |
| Staff shifts     | shifts.print, shifts.spreadsheet                                               | Approve print and PDF separately from Excel. Neither gives final verification |

Check access using a restricted test identity first. Property grants can cover every outlet. Assess duty.stock, duty.lots, duty.transfers, supplies.review, ops.sales, ops.stock, approvals.review and rota.review individually. Keep paid reversals, shift changes, adjustments and final approval with authorised reviewers.

## Run one day and one overnight shift

1. Open **Supervisor duty dashboard**. Check the dashboard sync time and resolve local order, offline till or print warnings on the affected sign-in. A submitted print still needs a physical output check.
2. In **Shift checks**, choose the correct personal shift and Start. Record each check with evidence. A failure needs another responder and a future deadline in the device's time zone. Close checks remain available for 24 hours after shift end.
3. From the worklist, inspect a split ticket. Compare the order taker, destination staff, item lines, queue stage, payment and delivery timestamps. For a ₦10,000 test ticket split ₦6,000 and ₦4,000 the combined figure must stay ₦10,000.
4. Use **Order issues** to look up related orders. Compare the products and references before selecting a match. Assign a dispute to a senior responder. Review the outcome in Follow-ups. Opening the case does not collect, cancel or refund a payment.
5. In **Stock witness**, select the correct outlet, counter, phase and time. Count the goods independently. Enter zero only for an observed zero. Mark unavailable checks Missing. Refer differences and print the signed or referred record with its version. Recheck a revised count.
6. At relief, complete Close checks and review open cases in Shift handover. Check deadlines, named responders, escalation history and acceptance. Confirm that a responder cannot verify their own completion.

## Station acceptance

On Standard and Legacy, use an isolated test station. Interrupt the connection and check that sign-off stops. Restore the connection and reconcile queued records once. With a controlled printer fault, inspect the spooler and physical output before reprinting. Confirm that an unresolved warning blocks sign-off. Check the printed count version against the screen.

Record missed relief, urgent responses beyond five minutes, preparation waits beyond ten minutes and overdue cases. Review the pilot after a full cycle. Revoke any unnecessary grants. Stop expansion if a user sees out-of-scope data, signs their own count or posts duplicate financial records.
