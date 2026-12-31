import { rule } from './registration-gate.js';
import { z } from 'zod';
import { type Ctx, type Data, requireThat, permit, amount } from './model.js';
export const areas = ['Accounts', 'People', 'Reservations', 'Governance', 'Expenses'] as const;
type Area = (typeof areas)[number];
type Access = keyof Ctx['access'];
type Form = {
  title: string;
  area: Area;
  access: Access;
  review: boolean;
  fields: string;
  hint: string;
};
export const forms: Record<string, Form> = {};
function form(
  key: string,
  title: string,
  area: Area,
  access: Access,
  fields: string,
  hint: string,
  review = false,
) {
  forms[key] = { title, area, access, fields, hint, review };
}
form(
  'Duty',
  'Assign or remove a duty',
  'Governance',
  'owner',
  'assignment duty action',
  'Choose an active, hotel-wide assignment. Removing it also ends the duty.',
);
form(
  'Policy',
  'Set an approval route',
  'Governance',
  'owner',
  'area reviewer substitute hours limit',
  'Selecting Expenses also makes release mandatory in Finance. The substitute acts after the deadline. Amounts above the limit require two eligible reviewers. Enter 0 for one review.',
);
form(
  'Enforce',
  'Require verified periods',
  'Governance',
  'owner',
  'start',
  'One-way activation. New period closes from this date require reconciled accounts and seven verified days. Activate only after sign-off.',
);
form(
  'Retention',
  'Set audit review policy',
  'Governance',
  'owner',
  'officer years interval',
  'Minimum retention in years and review interval in days. Evidence is never automatically deleted.',
);
form(
  'Recovery',
  'Record a restore drill',
  'Governance',
  'audit',
  'period digest evidence',
  'Use the fingerprint from a separate restored database. This records evidence for independent review.',
  true,
);
form(
  'Centre',
  'Cost or profit centre',
  'Governance',
  'admin',
  'code name category department head budgetOwner location start',
  'Use a stable code. A new effective date preserves previous assignments.',
  true,
);
form(
  'Contract',
  'Employment terms',
  'People',
  'hr',
  'employee supervisor grade contract start end reference',
  'Use the signed contract reference. Dates are inclusive. No payroll is paid here.',
  true,
);
form(
  'Leave',
  'Leave request',
  'People',
  'hr',
  'employee leave start end',
  'Leave must fall inside an approved contract.',
  true,
);
form(
  'Attendance',
  'Attendance record',
  'People',
  'hr',
  'employee day arrival departure reference',
  'Record a worked shift in local time. An earlier finish means the following day.',
  true,
);
form(
  'Pay',
  'Payroll input',
  'People',
  'pay',
  'employee start end salary allowance deduction reference',
  'Enter the approved pay-period amounts. This register never moves money.',
  true,
);
form(
  'RoomType',
  'Assign a room type',
  'Reservations',
  'admin',
  'room type capacity',
  'Use the same type code on your rate plans.',
);
form(
  'Rate',
  'Rate plan',
  'Reservations',
  'admin',
  'code type nightly start end',
  'Rates cover each night from start through end, inclusive.',
);
form(
  'Hold',
  'Hold a room',
  'Reservations',
  'front',
  'reference room plan start end guests minutes bookingSource contactRef termsRef',
  'Departure is exclusive. Use private record references, not names, telephone numbers or emails.',
);
form(
  'Enquiry',
  'Record enquiry',
  'Reservations',
  'front',
  'reference room plan start end guests bookingSource contactRef termsRef',
  'Indicative quote only. No inventory is reserved. Use private contact and policy references.',
);
form(
  'Convert',
  'Convert enquiry to hold',
  'Reservations',
  'front',
  'booking bookingRevision minutes',
  'Recheck the original dates, rate and room. The enquiry stays open if the room is unavailable.',
);
form(
  'Amend',
  'Amend reservation',
  'Reservations',
  'front',
  'booking bookingRevision room plan start end guests agreedTotal consentRef',
  'Enter the complete replacement stay, agreed accommodation total and guest consent reference. Existing terms and any hold deadline are preserved.',
);
form(
  'NoShow',
  'Record no-show',
  'Reservations',
  'front',
  'booking bookingRevision',
  'Only after the local arrival day ends. Resolve advances with finance first. This releases inventory without charging a fee.',
);
form(
  'Confirm',
  'Confirm booking',
  'Reservations',
  'front',
  'booking',
  'Only unexpired holds can be confirmed.',
);
form(
  'Cancel',
  'Cancel booking',
  'Reservations',
  'front',
  'booking',
  'Return any verified deposit before cancellation. No fee is posted.',
);
form(
  'Deposit',
  'Booking deposit or refund',
  'Reservations',
  'finance',
  'booking direction account total reference',
  'Record a verified receipt or refund against guest advances. This does not initiate payment.',
  true,
);
form(
  'Departure',
  'Settle folio and check out',
  'Reservations',
  'finance',
  'booking account total reference',
  'Match the full remaining balance to a verified receipt. Enter zero for a fully prepaid stay. This posts the agreed stay including early departures and never initiates payment.',
  true,
);
form(
  'NightPost',
  'Post next missing stay',
  'Reservations',
  'finance',
  'day fingerprint',
  'Post the next eligible stay on the review date. Refresh after each step. Final approval completes remaining stays.',
);
form(
  'NightCarry',
  'Request pending transfer carry-forward',
  'Reservations',
  'finance',
  'day claimId evidence',
  'Provide an evidence reference and reason. You own follow-up. The claim stays uncredited and requires independent review.',
  true,
);
form(
  'Night',
  'Reconcile reception night',
  'Reservations',
  'finance',
  'day cash bank accommodation posted fingerprint evidence',
  'Compare independent cash, bank, room and POS totals in currency units for a finished day. Include refunds as negative amounts.',
  true,
);
form(
  'Arrival',
  'Register and check in',
  'Reservations',
  'front',
  'booking guest registration guests',
  'Check the identity document privately. Enter the guest name for room verification only and the registration reference, never the document number.',
);
form(
  'ReportRepair',
  'Report fault and block room',
  'Reservations',
  'repairBlock',
  'room severity fault start returnDate returnTime assignedEngineer dutyManager notifyOutlet',
  'Dates YYYY-MM-DD, time HH:mm in hotel time. Safety starts today. Choose an active handover outlet. Do not include guest details.',
);
form(
  'ExtendRepair',
  'Extend or reassign repair',
  'Reservations',
  'repairManage',
  'repairTicket returnDate returnTime assignedEngineer dutyManager notifyOutlet',
  'Use the same or later return date and time. A new handover is sent to the selected duty manager.',
);
form(
  'RepairContact',
  'Record alternative and guest contact',
  'Reservations',
  'repairManage',
  'repairTicket affectedBooking contactReference alternative',
  'Use the booking communication reference and agreed alternative. Move or amend the booking separately with consent.',
);
form(
  'FinishRepair',
  'Complete assigned repair',
  'Reservations',
  'repairComplete',
  'repairTicket workDone partsUsed',
  'Record the work and parts, or None. Do not enter an occupied room without permission.',
);
form(
  'VerifyRepair',
  'Verify completed repair',
  'Reservations',
  'repairVerify',
  'repairTicket finding verification',
  'Review the work independently in a vacant room. A pass starts fresh cleaning. A failure returns to the engineer.',
);
form(
  'ClearRepair',
  'Clear verified repair',
  'Reservations',
  'repairClear',
  'repairTicket',
  'Only after a fresh independent release. Other restrictions remain in effect.',
);
form(
  'RoomBlock',
  'Block or release a room',
  'Reservations',
  'admin',
  'room condition evidence',
  'Take a vacant room out of service for maintenance. Clear the block only after inspection.',
);
form(
  'PrepareRoom',
  'Record arrival preparation',
  'Reservations',
  'front',
  'booking bookingRevision preparation',
  'Select the agreed setup only. Never enter guest details.',
);
form(
  'StartCleaning',
  'Start cleaning',
  'Reservations',
  'cleaner',
  'room version',
  'Only the assigned cleaner may start a vacant room.',
);
form(
  'ReleaseRoom',
  'Approve inspected room',
  'Reservations',
  'inspector',
  'room version',
  'A different inspector must confirm the current inspection. Maintenance restrictions still apply.',
);
form(
  'Assign',
  'Assign room cleaning',
  'Reservations',
  'inspector',
  'room worker version',
  'Choose an assigned housekeeper. Verify the current room state first.',
);
form(
  'Clean',
  'Mark cleaned',
  'Reservations',
  'cleaner',
  'room version',
  'Only the assigned housekeeper can mark cleaning complete.',
);
form(
  'Inspect',
  'Inspect room',
  'Reservations',
  'inspector',
  'room outcome version',
  'Independently release a vacant room or return it for cleaning.',
);
form(
  'Mapping',
  'Map ledger account',
  'Accounts',
  'finance',
  'ledger code centre',
  'Assign a unique reporting code and an approved centre to a ledger account.',
  true,
);
form(
  'Expense',
  'Release an expense',
  'Expenses',
  'finance',
  'expense operation total reference',
  'For hotels with an Expenses approval route. Verify the expense here before approving or voiding it in Finance.',
  true,
);
form(
  'Correction',
  'Correct a journal entry',
  'Accounts',
  'finance',
  'event total reference',
  'Select a source in the displayed period. The approved correction posts a linked reversal in the current open period. Enter the amount to reverse.',
  true,
);
form(
  'Balance',
  'Reconcile an account',
  'Accounts',
  'finance',
  'ledger day actual reference',
  'Compare the cumulative signed balance with an independent schedule. Enter debit as positive and credit as negative.',
  true,
);
form(
  'Daily',
  'Verify a trading day',
  'Accounts',
  'finance',
  'day counts evidence',
  'Reconcile every active outlet and each payment method to the evidence displayed below. Include independent totals after refunds. Zero activity requires a closed day.',
  true,
);
form(
  'OperatingBudget',
  'Monthly expense budget',
  'Accounts',
  'finance',
  'location day total reference',
  'Select any day in the budget month. Compare approved budgets with actual outlet expenses.',
  true,
);
form(
  'TradeBill',
  'Supplier or customer invoice',
  'Accounts',
  'finance',
  'code side party location ledger day total reference',
  'Use only for invoices outside existing purchasing and sales. Select an income or expense ledger and scheduled settlement date.',
  true,
);
form(
  'FiscalDecision',
  'Review company fiscal evidence',
  'Accounts',
  'finance',
  'code outcomeFiscal reference',
  'Enter the invoice or credit note number and independent acknowledgement or exception reference. This does not transmit to a provider.',
  true,
);
form(
  'CreditBill',
  'Record a credit note',
  'Accounts',
  'finance',
  'invoice total reference',
  'Reverse part or all of an unpaid invoice against its original account. Enter the credit note reference.',
  true,
);
form(
  'ApplyBill',
  'Apply invoice payment',
  'Accounts',
  'finance',
  'invoice tender total reference',
  'Match independent bank or cash evidence. Partial payments are supported. This records an existing payment.',
  true,
);
form(
  'CashPlan',
  'Forecast cash movement',
  'Accounts',
  'finance',
  'code side day total reference',
  'Add future cash movements outside registered invoices. No ledger posting.',
  true,
);
form(
  'AccrualPlan',
  'Monthly accrual',
  'Accounts',
  'finance',
  'code location ledger start end total reference',
  'Monthly expense provision starting on the first of the month. Review total exposure for the entire term. Posts to accrued expenses while active.',
  true,
);
form(
  'StopAccrual',
  'Stop monthly accrual',
  'Accounts',
  'finance',
  'code reference',
  'Stop future postings for this schedule. Review previous accruals separately.',
  true,
);
form(
  'YearEnd',
  'Verify annual close',
  'Accounts',
  'finance',
  'day evidence',
  'Verify twelve certified months and carry the closed balances into January. Use 31 December.',
  true,
);
form(
  'CertifyMonth',
  'Certify monthly statements',
  'Accounts',
  'finance',
  'day evidence',
  'Select a closed month end and provide a supporting file reference. An accountant must submit or approve. All daily sign-offs and ledger balances must be current.',
  true,
);
form(
  'Close',
  'Authorise period close',
  'Accounts',
  'finance',
  'day evidence',
  'Approve a verified cutoff, then close the same date in Store & Inventory. Closed records stay frozen.',
  true,
);
form(
  'Reopen',
  'Authorise reopening',
  'Accounts',
  'finance',
  'day evidence',
  'Approve reopening the latest locked period in Store & Inventory before correcting its sources.',
  true,
);
form(
  'CloseIssue',
  'Assign reconciliation discrepancy',
  'Accounts',
  'finance',
  'reference day caseOwner deadline evidence',
  'Give the source control or order reference, discrepancy, owner and deadline. An open issue holds the review date.',
);
form(
  'ResolveIssue',
  'Resolve reconciliation discrepancy',
  'Accounts',
  'finance',
  'caseCode evidence',
  'Independent review of the resolution evidence is required. Correct source records separately.',
  true,
);
form(
  'BankIssue',
  'Log a bank exception',
  'Accounts',
  'finance',
  'day location problem reference total evidence',
  'Use the statement or provider reference. This immediately holds reconciliation and does not post money.',
);
form(
  'ClearBank',
  'Close a bank exception',
  'Accounts',
  'finance',
  'reference evidence',
  'Submit the original reference and proof of resolution for independent review. Post any correction separately.',
  true,
);
form(
  'Pilot',
  'Record device rehearsal',
  'Governance',
  'admin',
  'device build printer interrupted replay sync rollback evidence',
  'Use an approved pilot with a current matching heartbeat. Record real outcomes. A failed check prevents a pass.',
);
form(
  'AccessMonth',
  'Monthly access review',
  'Governance',
  'owner',
  'assignments exceptions evidence',
  'Review active assignments, revoked access and MFA exceptions. Use a register reference and remediation notes, without passwords.',
);
form(
  'RestoreTest',
  'Record isolated restore',
  'Governance',
  'admin',
  'snapshot minutes checks evidence',
  'Identify the backup and record integrity, data and recovery checks on an isolated target.',
);
const choices: Record<string, string[]> = {
  outcomeFiscal: ['Exception', 'Acknowledged'],
  bookingSource: ['Walk-in', 'Phone', 'WhatsApp', 'Website', 'Third party', 'Corporate', 'Other'],
  printer: ['Pass', 'Fail', 'Mobile only'],
  interrupted: ['Pass', 'Fail'],
  replay: ['Pass', 'Fail'],
  sync: ['Pass', 'Fail'],
  rollback: ['Pass', 'Fail'],
  checks: ['Pass', 'Fail'],
  condition: ['Maintenance', 'Available'],
  problem: ['Chargeback', 'Unresolved deposit'],
  side: ['Payable', 'Receivable'],
  tender: ['Bank', 'Cash'],
  operation: ['Approve', 'Void'],
  duty: ['HR', 'Payroll', 'Housekeeping', 'Inspector', 'Auditor'],
  action: ['Grant', 'Revoke'],
  area: [...areas],
  category: ['Cost', 'Profit'],
  contract: ['Permanent', 'Fixed term', 'Casual', 'Contractor'],
  leave: ['Annual', 'Medical', 'Parental', 'Unpaid', 'Other'],
  direction: ['Receipt', 'Refund'],
  account: ['Cash', 'Bank'],
  preparation: [
    'Standard',
    'Step-free route',
    'Shower chair',
    'Clear wheelchair space',
    'Visual alerts',
    'Step-free route and shower chair',
  ],
  severity: ['Minor', 'Major', 'Safety'],
  finding: ['Pass', 'Fail'],
  outcome: ['Released', 'Rework'],
};
export { choices };
const bounds: Record<string, [number, number]> = {
  hours: [1, 720],
  years: [1, 100],
  interval: [1, 365],
  guests: [1, 100],
  capacity: [1, 100],
  minutes: [5, 1440],
  version: [0, 1000000],
};
// Use the existing form protocol so installed clients post the exact item they reviewed.
export function roomChecks(c: Ctx, k: string) {
  const items =
    k === 'Clean'
      ? rule(c, 'cleaning').checklist
      : k === 'Inspect'
        ? rule(c, 'inspection').checklist
        : [];
  return Object.fromEntries(
    items.map((item, i) => [
      (k === 'Clean' ? 'cleaning' : 'inspection') + 'Check' + String.fromCharCode(65 + i),
      ['Pass · ' + item, 'Fault · ' + item],
    ]),
  );
}
export function repairReference(c: Ctx, k: string) {
  if (k === 'FinishRepair' && rule(c, 'maintenance').requirePartsReference) return 'partsReference';
  if (k === 'VerifyRepair' && rule(c, 'maintenance').requireVerificationReference)
    return 'verificationReference';
  return '';
}
export function validate(c: Ctx, k: string, v: Data) {
  const f = Object.hasOwn(forms, k) ? forms[k] : undefined;
  requireThat(f, 'Unknown operation');
  permit(c.access[f.access]);
  const legacyHold =
    k === 'Hold' &&
    !['bookingSource', 'contactRef', 'termsRef'].some((key) => Object.hasOwn(v, key));
  const keys = (legacyHold ? 'reference room plan start end guests minutes' : f.fields).split(' ');
  const reference = repairReference(c, k);
  if (reference) {
    keys.push(reference);
    requireThat(
      /^[a-z][a-z0-9._/-]{1,63}$/i.test(v[reference] ?? ''),
      'Enter a supporting reference code.',
    );
  }
  for (const [field, answers] of Object.entries(roomChecks(c, k))) {
    requireThat(
      answers.includes(v[field] ?? ''),
      'Complete the current room checklist. Refresh if it changed.',
    );
    keys.push(field);
  }
  if (['Cancel', 'Confirm', 'Arrival'].includes(k) && Object.hasOwn(v, 'bookingRevision'))
    keys.push('bookingRevision');
  // Older clients can create a hold without first requesting a quote.
  if (['Hold', 'Enquiry', 'Amend'].includes(k) && Object.hasOwn(v, 'quoteVersion'))
    keys.push('quoteVersion');
  requireThat(Object.keys(v).length === keys.length, 'Check the supplied fields');
  for (const field of keys) {
    const x = v[field];
    requireThat(
      x && x.length <= (field === 'counts' ? 12000 : 160) && !/[\p{Cc}]/u.test(x),
      'Enter ' + field,
    );
    if (['contactRef', 'termsRef', 'consentRef'].includes(field))
      requireThat(
        /^[a-z][a-z0-9._/-]{1,63}$/i.test(x),
        'Use a record code beginning with a letter, without personal details',
      );
    if (field === 'bookingRevision')
      requireThat(/^[1-9]\d{0,9}$/.test(x), 'Select a current reservation');
    if (choices[field]) requireThat(choices[field].includes(x), 'Check ' + field);
    if (bounds[field]) {
      const [min, max] = bounds[field];
      requireThat(
        /^\d+$/.test(x) && +x >= min && +x <= max,
        field + ' must be between ' + min + ' and ' + max,
      );
    }
    if (['start', 'end', 'day', 'deadline'].includes(field))
      requireThat(
        z.iso.date().safeParse(x).success && x >= '1900-01-01' && x < '2200-01-01',
        'Check date',
      );
    if (['code', 'type', 'grade'].includes(field))
      requireThat(
        /^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(x),
        'Use an uppercase code with up to 20 letters or digits',
      );
    if (['arrival', 'departure'].includes(field))
      requireThat(/^([01]\d|2[0-3]):[0-5]\d$/.test(x), 'Use 24-hour time');
    if (
      [
        'limit',
        'nightly',
        'total',
        'salary',
        'allowance',
        'deduction',
        'cash',
        'terminal',
        'transfer',
        'other',
        'actual',
      ].includes(field)
    )
      amount(x, ['cash', 'terminal', 'transfer', 'other', 'actual'].includes(field));
    if (
      [
        'employee',
        'supervisor',
        'officer',
        'head',
        'budgetOwner',
        'reviewer',
        'substitute',
        'worker',
      ].includes(field)
    )
      requireThat(
        c.staff.some((s) => s.id === x),
        'Choose an active employee at this hotel',
      );
  }
  if (k === 'Daily') {
    const count = z.string().max(24);
    const shape = z.array(
      z.strictObject({
        outlet: z.string().uuid(),
        cash: count,
        terminal: count,
        transfer: count,
        other: count,
      }),
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(v.counts);
    } catch {
      parsed = null;
    }
    requireThat(shape.safeParse(parsed).success, 'Check the outlet totals');
  }
  if (v.start && v.end) requireThat(v.start <= v.end, 'Check start and end dates');
  return f;
}
form(
  'Prepay',
  'Record prepaid expense',
  'Accounts',
  'finance',
  'code location ledger total reference',
  'Enter a paid bank item not already posted. Use a unique code and payment reference. Recognise the expense separately.',
  true,
);
form(
  'RecognisePrepay',
  'Release prepaid expense',
  'Accounts',
  'finance',
  'code total reference',
  'Enter the prepayment code, amount earned this period and unique release reference.',
  true,
);
form(
  'AssignException',
  'Daily release report and supervisor handover',
  'Reservations',
  'repairManage',
  'roomException dutyManager notifyOutlet',
  'Select today to assign each exception once. Review open handovers at the staff desk.',
);
form(
  'OpenDrawer',
  'Receive reception till',
  'Reservations',
  'drawerOpen',
  'stationTill shiftName countedFloat',
  'Name the shift and count the opening float in naira. The signed-in operator takes custody.',
);
form(
  'DrawerOut',
  'Request safe drop or payout',
  'Reservations',
  'drawerMove',
  'cashAction total voucher',
  'Use the approved voucher reference and naira amount. Record custody only. Do not post a guest refund here.',
);
form(
  'ReviewOut',
  'Verify safe drop or payout',
  'Reservations',
  'drawerReview',
  'movement outcomeCash',
  'Verify the voucher and receipt independently before confirming cash out.',
);
form(
  'CloseDrawer',
  'Blind count and outgoing handover',
  'Reservations',
  'drawerClose',
  'custody cashCount posCount bankCount onlineCount batchReference incoming handoverNote',
  'Count cash including float. Enter net terminal batch, verified bank and online totals in naira. Exclude pending claims. Enter None for no batch or issues. Submitting signs your counts and handover.',
);
form(
  'AcceptDrawer',
  'Acknowledge incoming handover',
  'Reservations',
  'drawerAccept',
  'custodyOffer',
  'Check the drawer, open items and deadline. Accept responsibility before reopening the till.',
);
form(
  'ResolveDrawer',
  'Shift reconciliation and independent resolution',
  'Reservations',
  'drawerReview',
  'reviewShift evidenceRef',
  'Review the selected day and outstanding handovers. Record the evidence reference and resolution in the reason. Original amounts are retained.',
);
