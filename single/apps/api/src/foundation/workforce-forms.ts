import { recoveryClasses } from './payroll-controls.js';
import { outcomes } from './treasury-rehearsal.js';
import { devices } from './clock-punch.js';
import { providers, columns } from './compliance.js';
import { creditors } from './payroll-settlement.js';
import { z } from 'zod';
import { amount, requireThat, type Data } from './model.js';
export const schemes = [
  'PAYE',
  'Employee pension',
  'Employer pension',
  'NHF',
  'Employee health',
  'Employer health',
  'NSITF',
  'ITF',
];
type Form = { title: string; area: string; duty: string; keys: string[]; description: string };
export const forms: Record<string, Form> = {};
const form = (
  kind: string,
  title: string,
  area: string,
  duty: string,
  keys: string,
  description: string,
) => {
  forms[kind] = { title, area, duty, keys: keys.split(' '), description };
};

form(
  'ClockModel',
  'Attendance device adapter',
  'QR Admin',
  'admin',
  'deviceCode terminalModel activation reference',
  'Register the terminal first. Approve the exact model and outlet before sending verified IN and OUT events. Pausing disables single punches.',
);
form(
  'FileProvider',
  'Pension schedule provider',
  'QR Admin',
  'admin',
  'provider employerCode activation instructions reference',
  'Choose one active CSV destination. Enter one field=header per line in template order. Include ' +
    columns.join(', ') +
    '. Live enables reviewed files only. No money or filings are sent.',
);
form(
  'PortalReceipt',
  'Track portal submission',
  'Compliance',
  'pay',
  'calendar channelName response day reference',
  'Record the provider or authority and its external acknowledgement. Follow up rejected submissions before independent verification.',
);
form(
  'ParallelCheck',
  'Parallel payroll check',
  'Settlement',
  'pay',
  'run providerLines reference',
  'Compare reconciled employee amounts. Enter one headerless row per employee with staff number, gross, PAYE, employee pension, other deductions, net and employer cost in NGN. Submit a corrected check after resolving differences.',
);
form(
  'GatewayTest',
  'Gateway acceptance evidence',
  'QR Admin',
  'admin',
  'gateway vault verifiedThrough reference instructions',
  'Record an independent provider test report and its expiry. Enter the test references for account verification, payment, timeout, rejection and reversal on separate lines. Use primary for the default profile.',
);
form(
  'Vacancy',
  'Vacancy approval',
  'Recruitment',
  'hr',
  'code position department units budget day owner reference',
  'Approve funded posts and assign a hiring manager. Use a distinct vacancy code.',
);
form(
  'Selection',
  'Candidate pipeline',
  'Recruitment',
  'hr',
  'vacancy candidate step percent day reference',
  'Use the same private candidate ID at each stage. Enter the interview score and evidence reference. Use zero before assessment.',
);
form(
  'Letter',
  'Employment letters',
  'Recruitment',
  'hr',
  'vacancy candidate recipient letter start terms contractRef reference',
  'Use approved wording and the signed terms reference. Download the approved letter from the record.',
);
form(
  'Custody',
  'Uniforms, equipment and staff housing',
  'People',
  'hr',
  'employee assetType assetTag movement day reference',
  'Use a permanent unit code for each item or bed. Record a signed handover and return before reissue.',
);
form(
  'Succession',
  'Succession planning',
  'People',
  'hr',
  'employee nextRole development readiness verifiedThrough reference',
  'Record an agreed development plan and next review date. This never changes access or pay.',
);
form(
  'Fitness',
  'Occupational clearance',
  'People',
  'hr',
  'employee fitness day verifiedThrough reference',
  'Only clearance status and restricted evidence reference. Never enter diagnoses, symptoms or treatment.',
);
form(
  'Signature',
  'Signed employment letter',
  'Recruitment',
  'hr',
  'letterRef signer day reference',
  'Match the approved letter reference and recipient exactly. Retain the original signed document in secure storage.',
);
form(
  'PensionRoute',
  'PayPen draft export',
  'QR Admin',
  'admin',
  'employerCode activation reference',
  'Verify the employer code with PayPen. Live enables local draft exports only. No submission or payment occurs.',
);
form(
  'PensionCode',
  'Pension administrator mapping',
  'QR Admin',
  'admin',
  'pfa pfaCode reference',
  'Match the exact declaration PFA name to the current PayPen code. Preserve leading zeroes.',
);
form(
  'SchemeId',
  'Contribution identifiers',
  'Payroll',
  'pay',
  'employee fund memberId start reference',
  'Use the employer-verified scheme identifier. Changes apply from this date.',
);
form(
  'Milestone',
  'Performance & probation',
  'People',
  'hr',
  'employee milestone goal percent day verifiedThrough owner reference',
  'Set KPI achievement or course score and next review date. Use the transfer form to apply a grade step.',
);
form(
  'CaseAction',
  'Disciplinary follow-up',
  'People',
  'hr',
  'employee caseRef state owner day deadline reference',
  'Link the confidential case reference. Retain evidence separately. Only appeals reopen closed matters.',
);
form(
  'Departure',
  'Exit & revoke access',
  'People',
  'hr',
  'employee day exitType reference',
  'After the last paid day, request administrator approval to disable this linked operational login immediately. Multi-hotel and privileged accounts require separate security review.',
);

form(
  'Duty',
  'Plan a shift',
  'Roster',
  'time',
  'employee outlet arrival departure breakMinutes reference',
  'Schedule a future shift. Check staffing coverage and approved leave first.',
);
form(
  'Swap',
  'Exchange two shifts',
  'Roster',
  'hr',
  'dutyRef secondDuty reference',
  'Select two duties and reference consent from both employees. Independent review applies both changes together.',
);
form(
  'Cover',
  'Swap or replace',
  'Roster',
  'hr',
  'dutyRef employee reference',
  'Select the duty and replacement. Obtain both consents first. Record each side of a swap separately.',
);
form(
  'Staffing',
  'Daily staffing target',
  'Roster',
  'hr',
  'outlet day units reference',
  'Plan distinct staff per day and outlet. The latest approval replaces an earlier target.',
);
form(
  'ClockDevice',
  'Attendance terminal',
  'QR Admin',
  'admin',
  'deviceCode outlet activation reference',
  'Register a signed bridge device code and exact outlet code. Use a dedicated server key. Pause before changing hardware.',
);
form(
  'AttendanceCase',
  'Attendance exception',
  'Roster',
  'hr',
  'dutyRef disposition reference',
  'Document follow-up with the supervisor. A correction requires a separate verified attendance record. No pay deductions are automatic.',
);
form(
  'PunchFile',
  'Import attendance',
  'Roster',
  'hr',
  'providerLines reference',
  'Clock export without a header. One line per interval with staff number, local start and end (YYYY-MM-DDTHH:mm), unpaid minutes, outlet and device event ID. Never enter biometric templates.',
);
form(
  'Premium',
  'Shift premiums',
  'QR Admin',
  'admin',
  'outlet start minutes extraRate nightRate holidayRate reference',
  'Set regular minutes per interval and additional NGN per hour. Night is 22:00 to 06:00. Night and holiday pay stack, breaks are prorated and approved manual overtime overrides automatic overtime.',
);
form(
  'Holiday',
  'Holiday calendar',
  'QR Admin',
  'admin',
  'day title reference',
  'Approve a hotel holiday for additional pay. Overnight work is split at midnight for premiums.',
);

form(
  'Schedule',
  'Repayment plan',
  'Payroll',
  'pay',
  'employee loanRef period units reference',
  'Enter the approved loan reference, first payroll month and instalment count (1–120). Do not mix scheduled and manual recoveries for the same employee and category.',
);
form(
  'CostBase',
  'Labour productivity',
  'Payroll',
  'pay',
  'period value units reference',
  'Hotel revenue in NGN and output units such as occupied room nights for the month. Compare with reconciled employer costs including supplements.',
);

form(
  'ExchangePolicy',
  'Exchange settings',
  'QR Admin',
  'admin',
  'exchange bankPartner ledgerPartner authorityPartner accounts reference',
  'Set processor names and ten comma-separated account codes in Journal order from Salary expense through Other deductions. Files are for independent validation only.',
);
form(
  'Exchange',
  'Prepare exchange file',
  'Settlement',
  'treasury',
  'run channel reference',
  'Prepare a reviewed batch from reconciled monthly payroll. Only verified unpaid beneficiaries are included in bank files. Download after independent review. No automatic transmission.',
);
form(
  'Receipt',
  'Provider response',
  'Settlement',
  'treasury',
  'batchRef processorResult reference',
  'Cite the original batch reference and provider response evidence. Rejections permit a replacement batch. Record individual outcomes separately before close.',
);

form(
  'Assurance',
  'Control evidence',
  'QR Admin',
  'admin',
  'control owner verifiedThrough reference',
  'Record independent evidence and expiry. Review access, privacy, provider security, restore exercises and statutory configuration before readiness review.',
);
form(
  'Readiness',
  'Parallel run review',
  'Settlement',
  'review',
  'day reference',
  'Requires two independently closed months and current control evidence. No live transfer or statutory submission is enabled.',
);
form(
  'Retention',
  'Personnel scan retention',
  'QR Admin',
  'admin',
  'units hold reference',
  'Set the minimum days after both upload and verification expiry. A legal hold suspends scan disposal across the property.',
);
form(
  'Dispose',
  'Dispose expired scan',
  'People',
  'hr',
  'scanId reference',
  'Permanently delete the encrypted document image after independent HR approval. The audit record remains. Check legal holds before submission.',
);

form(
  'Guide',
  'Publish illustrated guide',
  'QR Admin',
  'admin',
  'code title topic audience introduction instructions video learning deadline reference',
  'Use a stable short code and a redacted screenshot up to 585 KiB. A second administrator reviews the edition before release. Enter a YouTube or Vimeo URL or None. Use one step per line.',
);
form(
  'Withdraw',
  'Retire a guide',
  'QR Admin',
  'admin',
  'code reference',
  'Withdraw the current local edition from the library. Prior training history stays on file.',
);

const modes = ['Unresolved', 'Enabled', 'Exempt', 'External'];
const features = [
  'recruitment',
  'training',
  'timekeeping',
  'leave',
  'benefits',
  'cases',
  'servicePool',
  'preview',
  'statements',
];
form(
  'Grant',
  'Specialist access',
  'QR Admin',
  'admin',
  'assignment duty action accessUntil reference',
  'Assign separate payroll review or treasury duties to a hotel-wide account. HR and payroll preparers use Hotel Controls duties.',
);
form(
  'Policy',
  'Employer & schemes',
  'QR Admin',
  'admin',
  'employer start payDay minimum employeeRate employerRate pensionBase housingRate healthRate coverRate compensationRate trainingRate reference',
  'Publish a dated policy for one legal employer. Use External for provider figures. For exemptions cite the legal decision. All previews are monthly in NGN.',
);
forms.Policy.keys.push(...schemes, 'Group life', ...features);
form(
  'TaxTable',
  'Annual PAYE bands',
  'QR Admin',
  'admin',
  'start instructions reference',
  'Use a verified law reference. Enter one band per line as width in whole NGN,percentage. Finish with unlimited,percentage. Use the first day of an unprocessed tax year. Independently verify the reference before approval.',
);
form(
  'Grade',
  'Salary grades',
  'QR Admin',
  'admin',
  'code title start floor basic housing transport other ceiling reference',
  'Add a dated monthly scale. Use the grade code plus step as one stable code. Fixed components form the default salary.',
);
form(
  'Calendar',
  'Compliance calendar',
  'QR Admin',
  'admin',
  'scheme authority payPeriod deadline owner reference',
  'Link the payroll month for amount checks. Set the accountable person and filing or renewal deadline. Include the authority instruction reference.',
);
form(
  'Applicant',
  'Recruitment',
  'People',
  'hr',
  'candidate position department stage day reference',
  'Track budget approval, interview, offer and induction using a private candidate reference.',
);
form(
  'Employee',
  'Employee files',
  'People',
  'hr',
  'number legalName login department position employment supervisor contact emergency residence verifiedThrough reference',
  'One permanent staff number per person. Login is optional. Use a protected document reference for identity evidence.',
);
form(
  'MyContacts',
  'Update my contact details',
  'Self service',
  'self',
  'contact emergency residence reference',
  'Submit corrections for independent HR approval. Use a reference without sensitive medical details.',
);
form(
  'Profile',
  'Profile reviews',
  'People',
  'hr',
  'employee department position supervisor contact emergency residence verifiedThrough reference',
  'Record a verified correction or recertification. The original file stays in history.',
);
form(
  'Contract',
  'Employment terms',
  'People',
  'hr',
  'employee grade start end outlet allocation reference',
  'Record signed terms and the primary cost allocation. A later start replaces the rate assignment from that day.',
);
form(
  'Assignment',
  'Transfers & promotions',
  'People',
  'hr',
  'employee grade outlet allocation start end reference',
  'Apply a new grade and cost assignment within a signed employment period. The most recent effective assignment takes precedence.',
);
form(
  'Induction',
  'Onboarding checklist',
  'People',
  'hr',
  'employee day owner induction assets security clearance verifiedThrough reference',
  'Confirm induction, equipment, safety and access using references. Store only fitness status here.',
);
form(
  'Benefit',
  'Welfare & benefits',
  'People',
  'hr',
  'employee benefit start end provider reference',
  'Record enrolment. Confirm the taxable value with payroll before reconciliation.',
);
form(
  'Development',
  'Skills & probation',
  'People',
  'hr',
  'employee activity day verifiedThrough reference',
  'Track training, probation, licences, appraisals and clearance expiry. Keep medical details outside this register.',
);
form(
  'Incident',
  'Confidential cases',
  'People',
  'hr',
  'employee caseType day owner deadline reference',
  'Track a restricted case reference, responsible officer and review deadline. Do not enter medical or investigation notes.',
);
form(
  'Exit',
  'Separation',
  'People',
  'hr',
  'employee day reference',
  'Last paid day. Confirm notice, assets, final pay, benefits and separate access revocation before approval.',
);
form(
  'Time',
  'Worked shifts',
  'Attendance',
  'time',
  'employee arrival departure breakMinutes outlet reference',
  'Use local dates and times including the next day for overnight work. Record individual intervals for split duties.',
);
form(
  'Leave',
  'Leave ledger',
  'Attendance',
  'time',
  'employee leaveType start end units leaveDates reference',
  'Use approved working days. For unpaid leave spanning rates or months list dates, for example 2027-01-08, 2027-01-11=0.5. The sum must equal the units.',
);
form(
  'Balance',
  'Leave credits',
  'Attendance',
  'hr',
  'employee leaveType units reference',
  'Credit an entitlement, carry-forward or reinstatement in working days.',
);
form(
  'Pool',
  'Service charge pool',
  'Attendance',
  'pay',
  'period pool amount points reference',
  'Enter the approved distributable amount and total points after refunds. Pool identity must be unique for the period.',
);
form(
  'Points',
  'Allocate service points',
  'Attendance',
  'pay',
  'employee period poolId points reference',
  'Assign each employee once per pool. The complete point total must reconcile before the preview.',
);
form(
  'Overtime',
  'Approved overtime',
  'Attendance',
  'pay',
  'employee period work minutes hourlyRate reference',
  'Select the verified work interval. Enter qualifying minutes and the approved overtime rate including premium.',
);
form(
  'Loan',
  'Loans and advances',
  'Payroll',
  'pay',
  'employee category day value reference',
  'Use Loan or Advance only. Cite the signed agreement. Collect through variable pay with a distinct reference.',
);
form(
  'Salary',
  'Salary overrides',
  'Payroll',
  'pay',
  'employee start end basic housing transport other reference',
  'Time-limited replacement of all four grade components. Cite the signed exception and independent budget review.',
);
form(
  'Declaration',
  'Tax & pension file',
  'Payroll',
  'pay',
  'employee year authority taxId pfa rsa housingElection rent otherRelief reference',
  'Declare evidenced annual rent and additional annual reliefs only. Do not repeat monthly contributions. Verify applicable minimum-wage exemptions separately.',
);
form(
  'Merchant',
  'Merchant credentials',
  'QR Admin',
  'admin',
  'gateway vault reference',
  'Select a provisioned credential profile for this hotel. Use primary for the original profile. Pause the gateway before rotation. Never enter a key or password.',
);
form(
  'Liquidity',
  'Refresh wallet',
  'Settlement',
  'treasury',
  'gateway reference',
  'Retrieve NGN availability from the merchant API. Results are timestamped. Use authorisation evidence for CoralPay.',
);
form(
  'WalletProof',
  'Confirmed bank balance',
  'Settlement',
  'treasury',
  'gateway day value reference',
  'Record NGN balance from a verified merchant statement when the API cannot return it. Requires independent review.',
);
form(
  'PayoutPolicy',
  'Live bank transfers',
  'QR Admin',
  'admin',
  'gateway activation value verifiedThrough reference',
  'Set the maximum total per payroll run in NGN. Live requires separately provisioned merchant credentials and independent approval. Pause stops new instructions.',
);
form(
  'Destination',
  'Payout destination',
  'Settlement',
  'treasury',
  'employee gateway bankCode accountNo holder verifiedThrough reference',
  'Use the provider bank code and exact registered holder name. Verify against independent bank evidence before submission.',
);
form(
  'ReplaceTransfer',
  'Replace rejected payment',
  'Settlement',
  'treasury',
  'original gateway net reference',
  'Confirm final rejection and absence of a debit with the bank. Enter original transfer reference and choose the approved gateway. Never replace an uncertain or reversed payment.',
);
form(
  'ExtraTransfer',
  'Pay approved off-cycle item',
  'Settlement',
  'treasury',
  'supplement gateway net reference',
  'Confirm that the off-cycle review has never been paid. Independent approval sends a real transfer.',
);
form(
  'TransferFees',
  'Reconcile fees and VAT',
  'Settlement',
  'treasury',
  'original fee taxAmount value reference',
  'Enter a cleared transfer reference, fees, VAT and total bank debit. Confirm against the bank statement before approval.',
);
form(
  'TransferCase',
  'Investigate bank exception',
  'Settlement',
  'treasury',
  'original owner deadline finding reference',
  'Assign an exception with evidence. A reversal requires an independent bank credit reference. It never creates a new payment automatically.',
);
form(
  'Disburse',
  'Queue LIVE payroll',
  'Settlement',
  'treasury',
  'run gateway net reference',
  'Approval authorises real NGN transfers for every positive net salary. Compare the complete run and independently verified destinations. Never also upload a bank file.',
);
form(
  'Bank',
  'Verified payee',
  'Payroll',
  'treasury',
  'employee bank lastFour verifiedThrough reference',
  'Enter only the last four digits. Check payee changes independently with a previously verified contact. Store full bank data with the bank.',
);
form(
  'PurchaseLimit',
  'Staff purchase limits',
  'Payroll',
  'creditManager',
  'employee period value reference',
  'Set the maximum authorised purchases for one payroll month. Enter zero to stop new requests. Record the signed authority and legal basis. Requires independent director approval.',
);
form(
  'ReleasePurchase',
  'Release staff purchase',
  'Payroll',
  'creditManager',
  'orderNumber reference',
  'Release an incorrectly assigned order before a payroll run is approved. Requires independent director approval.',
);
form(
  'StaffPurchase',
  'Assign staff purchase',
  'Payroll',
  'creditManager',
  'employee orderNumber period value reference',
  'Select the authorised buyer, not the cashier. Enter the full unpaid order number, payroll month, NGN amount and signed authorisation reference. Requires independent director approval.',
);
form(
  'Adjustment',
  'Variable pay',
  'Payroll',
  'pay',
  'employee period category value reference',
  'Use one unique source reference per authorised item. Reconcile actual time, pool entitlements and loan balances before approval.',
);
form(
  'Exception',
  'Scheme exceptions',
  'Payroll',
  'pay',
  'employee scheme start end mode percent reference',
  'Record authority evidence for exemptions and external treatment. Only higher pension rates can be entered here for native processing.',
);
form(
  'External',
  'Provider amounts',
  'Payroll',
  'pay',
  'employee period scheme value reference',
  'One verified monthly amount per external scheme and employee. Use an independent provider reference.',
);
form(
  'Run',
  'Monthly preview',
  'Payroll',
  'pay',
  'period reference',
  'Freeze all active employees. Verify provider figures before accepting. Annualised estimates only. This cannot release funds or submit tax returns.',
);
form(
  'Reconcile',
  'Payroll reconciliation',
  'Settlement',
  'review',
  'run providerLines reference',
  'Paste independent NGN results without a header. Totals alone are not sufficient. One row per employee in the order staff number, gross, deductions, net, employer cost. Exact match required.',
);
form(
  'Payment',
  'Bank evidence',
  'Settlement',
  'treasury',
  'run employee outcome value reference',
  'Record a simulated bank response against a reconciled preview. Investigate unknown responses before a retry. No transfer is initiated.',
);
form(
  'SettlementPolicy',
  'Settlement controls',
  'QR Admin',
  'admin',
  'settlementDesk certificates reference',
  'Enable the monthly reconciliation desk for Treasury and Payroll Review. Certificates additionally require export access. No bank files are submitted.',
);
form(
  'Resolution',
  'Investigate bank response',
  'Settlement',
  'treasury',
  'run employee attempt result day reference',
  'Choose the unknown attempt and record the confirmed outcome. Use a fresh investigation reference. Only a reviewed rejection permits another attempt.',
);
form(
  'Statement',
  'Match bank statement',
  'Settlement',
  'treasury',
  'run day providerLines reference',
  'For partial or combined payments use CSV or tabs with Staff, Amount, Reference, Transaction ID in any order. Use unique transaction IDs. Join combined staff numbers and matching references with +. Alternatively paste one line per positive net payee with no header. Enter staff number, cleared amount and original payment reference separated by commas. Exclude bank account details.',
);
form(
  'Remittance',
  'Record remittance',
  'Settlement',
  'treasury',
  'run creditor value day reference',
  'Record a full or partial settlement against a creditor. Use a distinct receipt reference per allocation. Keep filing acknowledgements in Filing evidence.',
);
form(
  'PayrollClose',
  'Verify monthly settlement',
  'Settlement',
  'review',
  'run net employerCost day reference',
  'Enter independent payroll and employer totals after bank and liability reconciliation. A second reviewer is required. This locks the settlement evidence only.',
);
form(
  'Filing',
  'Filing evidence',
  'Settlement',
  'review',
  'calendar day value reference',
  'Attach an independent payment or filing receipt reference to the compliance calendar.',
);
form(
  'ApplyLeave',
  'Request leave',
  'Self service',
  'self',
  'leaveType start end units leaveDates reference',
  'Enter the full absence and working days. For unpaid leave across rate or month boundaries list dates, e.g. 2027-01-08, 2027-01-11=0.5. Omit medical details.',
);
form(
  'Request',
  'My requests',
  'Self service',
  'self',
  'requestType start end reference',
  'Send a private correction, leave request or pay query to HR. Use a case reference in place of sensitive details.',
);
form(
  'Tools',
  'Workforce tools',
  'QR Admin',
  'admin',
  'documents clock corrections exports offCycle reference',
  'Activate only after privacy and payroll sign-off. Changes take effect on approval. Clock entries require timekeeping. Turning off a tool preserves historical evidence.',
);
form(
  'Document',
  'Personnel documents',
  'People',
  'hr',
  'employee documentType verifiedThrough reference',
  'Attach one JPEG or PNG page up to 585 KiB. HR only. Exclude medical files, financial credentials and identity numbers. Use a new reference for every revision.',
);
form(
  'Correction',
  'Prior period corrections',
  'Payroll',
  'pay',
  'employee run period treatment value reference',
  'Select a reconciled preview and a later open payroll month. Use an approved arrears amount or an independently authorised recovery. The original statement stays unchanged.',
);
form(
  'Clearance',
  'Exit clearance',
  'People',
  'hr',
  'employee returned accessClosed finalPay day reference',
  'Record independent confirmation of returned property, disabled access and final pay after separation. This does not change sign-in rights.',
);
form(
  'Cumulative',
  'Year-to-date PAYE',
  'Payroll',
  'pay',
  'employee period liability withheld reference',
  'For External PAYE only. Enter verified tax due through this month and amounts already withheld this tax year, including other pay runs. Resolve credits with the provider first. Replaces the monthly provider input.',
);
form(
  'Supplement',
  'Off-cycle review',
  'Payroll',
  'pay',
  'employee period purpose gross paye employeePension otherDeductions net employerCost reference',
  'Enter independently calculated provider figures. Keep this payment outside the monthly run. This review records evidence only and does not send funds.',
);
const toggle: Record<string, string[]> = Object.fromEntries(
  features.map((k) => [k, ['Disabled', 'Enabled']]),
);
const choices: Record<string, string[]> = {
  recoveryClass: recoveryClasses,
  benefitBasis: ['Documented exemption', 'Include in PAYE estimate', 'Included by provider'],
  filingStep: [
    'Prepared',
    'Reviewed',
    'Approved',
    'Submitted',
    'Rejected',
    'Acknowledged',
    'Verified',
    'Closed',
  ],
  metric: [
    'Room nights',
    'Room upgrades',
    'Housekeeping inspections',
    'Meals served',
    'Kitchen output',
    'Laundry units',
    'Restaurant sales',
    'Bar sales',
    'Guest recoveries',
    'Breakfast service',
  ],
  award: [
    'Guest compliment',
    'Service recovery',
    'Employee of the month',
    'Training achievement',
    'Team contribution',
  ],
  frequency: ['Monthly', 'Weekly', 'Fortnightly', 'Daily'],
  basis: ['Hourly', 'Daily'],
  availability: ['Available', 'Unavailable', 'Rest day'],
  careerEvent: [
    'Confirmation',
    'Promotion',
    'Transfer',
    'Resignation',
    'Termination',
    'Retirement',
    'Clearance',
  ],
  featureName: [
    'Personnel files',
    'Roster planner',
    'Station',
    'Pay estimates',
    'Treasury rehearsal',
    'Hospitality',
    'My workspace',
    'Executive intelligence',
    'Bulk import',
  ],
  measure: [
    'Rooms serviced',
    'Occupied room nights',
    'Kitchen covers',
    'Restaurant covers',
    'Sales orders',
  ],
  serviceAction: [
    'Staff meal',
    'Laundry sent',
    'Laundry returned',
    'Uniform cleaning',
    'Recognition',
    'Staff consumption',
  ],
  lossType: ['Stock shortage', 'Till shortage', 'Till overage', 'Breakage', 'Damage'],
  investigation: ['Open', 'Investigating', 'Cleared', 'Referred'],
  scenario: outcomes,
  unpaidRule: ['Review only', 'Prorate', 'Calendar dates'],
  provider: providers,
  terminalModel: [...devices],
  response: ['Submitted', 'Accepted', 'Rejected'],

  step: [
    'Applied',
    'Interviewed',
    'References checked',
    'Offered',
    'Accepted',
    'Appointed',
    'Declined',
  ],
  letter: ['Offer', 'Appointment'],
  milestone: [
    'Probation confirmed',
    'Probation extended',
    'KPI review',
    'Training',
    'Certification',
    'Increment recommendation',
  ],
  state: ['Investigating', 'Hearing', 'Decision', 'Appeal', 'Closed'],
  exitType: ['Resignation', 'Termination', 'Contract ended'],
  creditor: Object.keys(creditors),
  result: ['Cleared', 'Rejected'],
  settlementDesk: ['Disabled', 'Enabled'],
  certificates: ['Disabled', 'Enabled'],
  action: ['Grant', 'Revoke'],
  duty: ['review', 'treasury'],
  ...toggle,
  ...Object.fromEntries(
    ['documents', 'clock', 'corrections', 'exports', 'offCycle'].map((x) => [
      x,
      ['Disabled', 'Enabled'],
    ]),
  ),
  purpose: ['Final pay', 'Irregular bonus', 'Back pay', 'Supplemental pay'],
  documentType: [
    'Identification',
    'Guarantor evidence',
    'Promotion letter',
    'Clearance evidence',
    'Staff photograph',
    'Contract',
    'Training certificate',
    'Policy acknowledgement',
    'Qualification',
    'Reference',
  ],
  control: [
    'Access review',
    'Privacy assessment',
    'Processor security',
    'Restore test',
    'Statutory review',
  ],
  hold: ['Hold', 'Released'],
  learning: ['Optional', 'Required'],
  finding: ['Investigating', 'Confirmed reversal', 'Confirmed paid'],
  disposition: ['Investigating', 'Excused', 'Correction required', 'Resolved'],
  assetType: ['Bed', 'Uniform', 'Key', 'Device', 'Equipment'],
  movement: ['Issue', 'Return'],
  fitness: ['Cleared', 'Review due', 'Restricted'],
  readiness: ['Ready', 'Developing', 'Long term'],
  fund: ['NHF', 'Health', 'NSITF', 'ITF'],
  activation: ['Paused', 'Live'],
  gateway: ['Paystack', 'Monnify', 'Flutterwave', 'CoralPay'],
  exchange: ['Disabled', 'Enabled'],
  channel: ['Bank', 'Ledger', 'Statutory'],
  processorResult: ['Accepted', 'Rejected'],
  treatment: ['Arrears', 'Recovery'],
  returned: ['Returned', 'None issued'],
  accessClosed: ['Confirmed', 'No account'],
  finalPay: ['Checked', 'No outstanding pay'],
  ...Object.fromEntries(schemes.map((k) => [k, modes])),
  mode: ['External', 'Exempt', 'Enabled'],
  'Group life': ['Unresolved', 'External', 'Exempt'],
  pensionBase: ['Basic + housing + transport', 'Gross'],
  housingElection: ['No', 'Yes'],
  scheme: [...schemes, 'Group life'],
  employment: ['Permanent', 'Part time', 'Fixed term', 'Casual', 'Trainee', 'Agency', 'Contractor'],
  category: [
    'Transport allowance',
    'Performance bonus',
    'Thirteenth month',
    'Leave allowance',
    'Tips',
    'Holiday allowance',
    'Feeding allowance',
    'Acting',
    'Gratuity',
    'Commission',
    'Welfare',
    'Meal allowance',
    'Accommodation allowance',
    'Notice pay',
    'Leave payout',
    'Severance',
    'Bonus',
    'Arrears',
    'Loan',
    'Advance',
    'Dues',
  ],
  activity: [
    'Probation',
    'Induction',
    'Training',
    'Clearance',
    'Appraisal',
    'Promotion',
    'Licence',
  ],
  benefit: [
    'Health cover',
    'Group life',
    'Accommodation',
    'Transport',
    'Meals',
    'Uniform',
    'Other',
  ],
  caseType: ['Grievance', 'Investigation', 'Appeal', 'Resolution'],
  stage: ['Vacancy', 'Interview', 'Offer', 'Accepted', 'Declined'],
  leaveType: ['Annual', 'Sick', 'Maternity', 'Compassionate', 'Unpaid', 'Other'],
  outcome: ['Rejected', 'Unknown', 'Cleared'],
  requestType: [
    'Loan application',
    'Bank detail review',
    'Salary statement',
    'Leave balance dispute',
    'Policy acknowledgement',
    'Reference letter',
    'Document renewal',
    'Performance appeal',
    'Roster acknowledgement',
    'Missed shift',
    'Overtime approval',
    'Attendance dispute',
    'Profile correction',
    'Hours correction',
    'Pay dispute',
    'Confirm details',
    'Salary advance',
    'Shift swap',
    'Confidential complaint',
    'Training request',
    'Employment letter',
    'Support request',
  ],
};
const currency =
  'fee taxAmount budget minimum floor ceiling basic housing transport other rent otherRelief value amount gross paye employeePension otherDeductions net employerCost liability withheld'.split(
    ' ',
  );
const defaults: Data = {
  minimum: '70000',
  employeeRate: '8',
  employerRate: '10',
  healthRate: '0',
  coverRate: '0',
  housingRate: '2.5',
  trainingRate: '1',
  compensationRate: '1',
  payDay: '25',
  breakMinutes: '0',
  percent: '0',
  otherRelief: '0',
  rent: '0',
};
export function descriptor(k: string, kind?: string) {
  const type = ['day', 'start', 'end', 'verifiedThrough', 'deadline', 'accessUntil'].includes(k)
    ? 'date'
    : ['arrival', 'departure'].includes(k)
      ? 'datetime-local'
      : k === 'period' || k === 'payPeriod'
        ? 'month'
        : currency.includes(k) ||
            k.endsWith('Rate') ||
            ['minutes', 'payDay', 'points', 'units', 'percent', 'breakMinutes'].includes(k)
          ? 'number'
          : k === 'leaveDates' || k === 'providerLines' || k === 'instructions'
            ? 'textarea'
            : 'text';
  return {
    key: k,
    type,
    options: kind === 'Benefit' && k === 'provider' ? undefined : choices[k],
    initial: defaults[k],
    optional:
      k === 'leaveDates' ||
      k === 'accessUntil' ||
      (k === 'login' && kind !== 'StaffExclusion') ||
      k === 'payPeriod',
  };
}
export function validate(kind: string, v: Data) {
  const form = forms[kind];
  requireThat(form && Object.keys(v).every((k) => form.keys.includes(k)), 'Unexpected fields');
  for (const k of form.keys) {
    const { type, options, optional } = descriptor(k, kind),
      val = v[k];
    if (['accessUntil', 'payPeriod', 'leaveDates'].includes(k) && (val === undefined || val === ''))
      continue;
    requireThat(
      typeof val === 'string' &&
        (optional || !!val) &&
        val.length <= (type === 'textarea' ? 12000 : 180),
      'Check ' + k,
    );
    if (options) requireThat(options.includes(val), 'Select ' + k);
    if (type === 'date') requireThat(z.iso.date().safeParse(val).success, 'Check ' + k);
    if (type === 'month')
      requireThat(
        /^20[2-9]\d-(0[1-9]|1[012])$/.test(val) && val >= '2026-01',
        'Choose a month from 2026',
      );
    if (type === 'datetime-local')
      requireThat(
        z.iso.datetime({ local: true, precision: -1 }).safeParse(val).success && val.length === 16,
        'Use local date and time',
      );
    if (type === 'number')
      requireThat(
        amount(val) <= 100000000000 &&
          (!(
            (k.endsWith('Rate') &&
              !['hourlyRate', 'nightRate', 'weekendRate', 'extraRate', 'holidayRate'].includes(
                k,
              )) ||
            k === 'percent'
          ) ||
            Number(val) <= 100),
        'Check ' + k,
      );
  }
  if (v.start && v.end) requireThat(v.start <= v.end, 'End precedes start');
  if (v.number || v.code)
    requireThat(/^[A-Z0-9][A-Z0-9_-]{0,23}$/.test(v.number || v.code), 'Use an uppercase code');
  if (v.lastFour) requireThat(/^\d{4}$/.test(v.lastFour), 'Use only the final four digits');
  if (v.year) requireThat(/^20\d\d$/.test(v.year), 'Check year');
  if (kind === 'Loan')
    requireThat(['Loan', 'Advance'].includes(v.category) && +v.value > 0, 'Check loan or advance');
  if (kind === 'Policy') {
    requireThat(
      Number.isInteger(+v.payDay) &&
        +v.payDay > 0 &&
        +v.payDay <= 31 &&
        +v.minimum >= 70000 &&
        +v.employeeRate >= 8 &&
        +v.employerRate >= 10,
      'Check payday, wage floor and pension rates',
    );
  }
  if (kind === 'Exception' && v.mode === 'Enabled')
    requireThat(
      v.scheme.endsWith('pension') &&
        Number(v.percent) >= (v.scheme === 'Employee pension' ? 8 : 10),
      'Only qualifying pension increases are supported',
    );
  if (kind === 'Grade' || kind === 'Salary') {
    const gross = ['basic', 'housing', 'transport', 'other'].reduce((n, k) => n + amount(v[k]), 0);
    requireThat(
      gross >= 7000000 &&
        (kind === 'Salary' || (amount(v.floor) <= gross && gross <= amount(v.ceiling))),
      'Salary outside grade or below baseline',
    );
  }
}
form(
  'Personnel',
  'Family and employment history',
  'People',
  'hr',
  'employee nextOfKin relationship kinContact guarantor guarantorContact previousEmployer previousRole reference',
  'Record verified contacts and previous employment. Use None where inapplicable.',
);
form(
  'QualificationRecord',
  'Professional qualifications',
  'People',
  'hr',
  'employee qualification institution day verifiedThrough reference',
  'Record the qualification and certificate review date.',
);
form(
  'ProbationReview',
  'Probation and confirmation',
  'People',
  'hr',
  'employee day deadline outcomeNote owner reference',
  'Record the decision and follow-up deadline. Issue a confirmation letter separately.',
);
form(
  'StepPolicy',
  'Annual grade progression',
  'QR Admin',
  'admin',
  'grade start end percent unpaidRule reference',
  'Apply a simple annual increase to grade components on the anniversary of the contract. Overrides remain fixed. Prorate deducts approved working-day units. Calendar dates deducts the entire unpaid interval, including rest days. Review only leaves gross unchanged.',
);
form(
  'FilingImage',
  'Upload authority acknowledgement',
  'Compliance',
  'review',
  'calendar day reference',
  'Attach a redacted receipt or certificate page. Record the filing evidence separately after independent verification.',
);
form(
  'Rehearsal',
  'Simulate a transfer batch',
  'Settlement',
  'treasury',
  'run gateway scenario value budget reference',
  'Rehearsal only. Enter simulated wallet balance as Value and batch limit as Budget. No instructions, credentials, webhook calls or ledger postings are created.',
);
form(
  'HotelOutput',
  'Outlet output and targets',
  'Hospitality',
  'hr',
  'employee outlet period measure units goalUnits value budget percent reference',
  'Enter actual units, target units, revenue, sales target and commission percentage on sales above target. This calculates a proposal only.',
);
form(
  'ServiceLog',
  'Meals, laundry and recognition',
  'Hospitality',
  'hr',
  'employee outlet day serviceAction units value reference',
  'Record quantity, internal value and evidence. This does not deduct pay or issue stock.',
);
form(
  'LossCase',
  'Investigate a variance',
  'Hospitality',
  'hr',
  'employee outlet day lossType caseRef value owner deadline investigation reference',
  'Use a stable case reference from opening through closure. No financial recovery or disciplinary action is automatic.',
);
form(
  'SharePage',
  'Release employee document',
  'People',
  'hr',
  'employee scanId verifiedThrough reference',
  'Share an approved staff document with its owner until the review date. Verify the recipient before approving.',
);
form(
  'ModuleSwitch',
  'People workspace controls',
  'QR Admin',
  'admin',
  'featureName activation reference',
  'Pause new activity for a feature. Retain the approval history. Existing payroll policies continue until superseded.',
);
form(
  'LabourLimit',
  'Labour cost alert',
  'QR Admin',
  'admin',
  'percent reference',
  'Flag reconciled employer costs above this share of revenue in Insights.',
);
form(
  'ContactRecord',
  'Additional contacts and references',
  'People',
  'hr',
  'employee relationship legalName contact residence verifiedThrough reference',
  'Verify consent and use a separate reference per contact.',
);
form(
  'LifeEvent',
  'Employment changes and clearance',
  'People',
  'hr',
  'employee careerEvent day department position instructions reference',
  'Record the approved event and supporting evidence. Changes to salary or system access need separate approval.',
);
form(
  'Revalidation',
  'Annual personnel verification',
  'People',
  'hr',
  'employee verifiedThrough reference',
  'Verify identity, addresses, emergency contacts and qualifications against supporting evidence.',
);
form(
  'ClockRule',
  'Attendance tolerance',
  'QR Admin',
  'admin',
  'outlet minutes activation reference',
  'Minutes allowed for late arrivals and early departures. Live requires a current station PIN for new employee clock-ins at this outlet.',
);
form(
  'Availability',
  'Availability and rest days',
  'Roster',
  'hr',
  'employee start end availability reference',
  'Block roster proposals for approved unavailable dates. Review existing duties separately.',
);
form(
  'PublishDuty',
  'Publish roster period',
  'Roster',
  'hr',
  'outlet start end reference',
  'Confirm the duty schedule for this period and ask staff to acknowledge its reference.',
);
form(
  'Cycle',
  'Payroll calendar and group',
  'QR Admin',
  'admin',
  'code period frequency start end deadline day reference',
  'Record service dates, cut-off and pay day per group. Salary and statutory reporting still consolidate monthly.',
);
form(
  'Recurring',
  'Recurring pay instruction',
  'Payroll',
  'pay',
  'employee category start end value reference',
  'Enter the monthly NGN amount. Only whole payroll months. Use documented consent for recoveries. End by superseding the instruction through review.',
);
form(
  'StopRecurring',
  'End recurring instruction',
  'Payroll',
  'pay',
  'employee originalRef period reference',
  'Identify the approved instruction. The selected month is the first month without payment.',
);
form(
  'PayReview',
  'Salary review campaign',
  'Payroll',
  'pay',
  'grade start percent reference',
  'Model a grade increase. Check the budget and approve a dated grade change separately.',
);
form(
  'WorkRate',
  'Hourly and daily earnings',
  'Payroll',
  'pay',
  'employee period basis units hourlyRate reference',
  'Additional approved work only. Verify hours or days and enter the NGN rate per unit. Do not repeat hours covered by salary or overtime.',
);
form(
  'HotelKPI',
  'Departmental incentive assessment',
  'Hospitality',
  'hr',
  'employee outlet period metric units goalUnits value reference',
  'Enter completed units, target and incentive at target. Proposals are capped at target and require separate payroll approval.',
);
form(
  'TeamAward',
  'Recognition and guest feedback',
  'Hospitality',
  'hr',
  'employee day award reference',
  'Use a redacted operational reference. Retain confidential complaint evidence in the protected case file.',
);
form(
  'FilingStage',
  'Filing control register',
  'Compliance',
  'pay',
  'calendar filingStep day reference',
  'Record each milestone in order. Rejections return to preparation. Acknowledgement needs a portal receipt, and closure requires independently approved filing evidence.',
);
form(
  'TransferWindow',
  'Gateway dispatch window',
  'QR Admin',
  'admin',
  'gateway activation arrival reference',
  'Pause a gateway or schedule the earliest new dispatch in hotel time. Requires second approval. Already leased instructions and status enquiries continue. Existing merchant and payout restrictions remain in force.',
);

Object.assign(choices, {
  hiringStage: [
    'Applied',
    'Shortlisted',
    'Interviewed',
    'Offered',
    'Hired',
    'Rejected',
    'Withdrawn',
  ],
  letterType: ['Appointment', 'Confirmation', 'Promotion', 'Transfer', 'Employment verification'],
  accent: ['Forest', 'Navy', 'Burgundy'],
  layout: ['Role first', 'Department first'],
});
form(
  'CandidateStage',
  'Applicant pipeline',
  'People',
  'hr',
  'candidateCode position hiringStage day reference',
  'Use a private applicant code and the file reference. Record each decision separately.',
);
form(
  'StaffLetter',
  'Employment letters',
  'People',
  'hr',
  'employee letterType day instructions reference',
  'Enter the approved wording. After review, download the letter for signature.',
);
form(
  'BadgeStyle',
  'ID card design',
  'People',
  'hr',
  'heading accent layout reference',
  'Choose the heading, colour and field order for single and batch ID cards.',
);
form(
  'StationKey',
  'Register attendance kiosk',
  'QR Admin',
  'admin',
  'outlet stationKey latitude longitude radius activation reference',
  'Paste the public key from the signed-in device. Enter coordinates in decimal degrees and a radius in metres. Pause a key to prevent new submissions.',
);
form(
  'KioskEvent',
  'Kiosk evidence',
  'Attendance',
  'self',
  'stationKey captured direction latitude longitude accuracy reference proof',
  'Check identity and location before adding confirmed hours to Worked shifts. This evidence does not release pay.',
);
choices.payBasis = ['Approved hours', 'Worked days', 'Fixed period'];
form(
  'CyclePay',
  'Calculate period pay',
  'Payroll',
  'pay',
  'employee cycleId payBasis hourlyRate amount otherDeductions reference',
  'Use the unit rate or fixed period pay. Amount adds approved arrears or separation earnings. Enter reviewed aggregate deductions. Reconcile to the monthly register before settlement. No automatic transfer.',
);
form(
  'SalesBonus',
  'POS commission calculation',
  'Payroll',
  'pay',
  'employee period budget percent reference',
  'Threshold in Budget. Calculates commission above threshold for completed, settled direct orders delivered in this month. Excludes split and executive orders. Approve before monthly calculation.',
);
choices.welfareType = [
  'Uniform',
  'Staff meal',
  'Medical benefit',
  'Accommodation',
  'Transport',
  'Training sponsorship',
  'Hardship assistance',
];
choices.appraisalResult = ['Exceeds expectations', 'Meets expectations', 'Development required'];
form(
  'WelfareAward',
  'Welfare entitlements',
  'People',
  'hr',
  'employee welfareType start end units reference',
  'Describe entitlements with a private reference. Keep medical details out of the register.',
);
form(
  'StaffAppraisal',
  'Performance review',
  'People',
  'hr',
  'employee period appraisalResult goal deadline reference',
  'Record the agreed outcome and next goal. Approved reviews are shared with the employee.',
);
choices.requestType.push(
  'Welfare application',
  'Housing issue',
  'Uniform replacement',
  'Promotion review',
  'Pension discrepancy',
  'Payslip correction',
);
form(
  'RouteQuote',
  'Payment route costs',
  'QR Admin',
  'admin',
  'gateway fee percent budget verifiedThrough reference',
  'Record fixed fee per transfer, percentage charge and available funds for rehearsal. Estimates only. No automatic redirection of uncertain payments.',
);
choices.duty.push('workforceInsights', 'recruitmentDesk', 'welfareDesk');
form(
  'HireLink',
  'Onboarding handoff',
  'People',
  'hr',
  'candidateCode employee owner deadline reference',
  'Connect a hired application to its employee record and assign onboarding responsibility.',
);
form(
  'LetterDesign',
  'Letter stationery',
  'People',
  'hr',
  'heading accent reference',
  'Set the heading and colour for future employment letters. Existing letters retain their original design.',
);
form(
  'CycleReceipt',
  'Period payment reconciliation',
  'Payroll',
  'pay',
  'employee period cycleReference value day reference',
  'Match a confirmed bank payment to the approved period pay reference. Approval credits the net amount once against the monthly payroll. Do not also enter an advance.',
);
form(
  'ExitEstimate',
  'Final settlement worksheet',
  'Payroll',
  'pay',
  'employee period hourlyRate units amount otherDeductions reference',
  'Hourly rate × unused leave hours, plus confirmed outstanding earnings and less authorised deductions. This worksheet requires independent review before a separate settlement.',
);
choices.distribution = ['Equal shares', 'Equal by department', 'Worked minutes', 'Distinct days'];
choices.incentive = [
  'Service charge',
  'Cash tips',
  'Electronic tips',
  'Split-order commission',
  'Sales target',
  'Attendance',
  'Night duty',
  'Holiday',
  'Overtime',
];
form(
  'TeamPool',
  'Distribute outlet incentives',
  'Payroll',
  'pay',
  'outlet period incentive distribution amount reference',
  'Enter 0 for automatic service charges or POS tips (Electronic tips). Use the exact English outlet name. Settled bills count once at origin including splits, after credits. Otherwise enter a verified positive total. Include only amounts still due. Approved worked shifts determine eligibility. Do not also assign these funds through points, premiums or manual bonuses.',
);
choices.milestoneStatus = ['Assigned', 'In progress', 'Completed', 'Waived'];
choices.handoverStep = [
  'Notice',
  'Handover',
  'Property returned',
  'Access review',
  'Exit interview',
  'Final settlement review',
];
form(
  'ExitStep',
  'Separation checklist',
  'People',
  'hr',
  'employee handoverStep milestoneStatus owner deadline reference',
  'Visible to the employee after review. A checklist entry never revokes access or pays a balance.',
);
form(
  'GoalCheck',
  'Appraisal follow-up',
  'People',
  'hr',
  'employee period goal percent deadline reference',
  'Record progress on the approved appraisal. Employees see the latest approved progress and deadline.',
);
choices.requestType.push(
  'Hearing reschedule',
  'Decision appeal',
  'Exit clearance query',
  'Exit interview request',
  'Development support',
);
form(
  'LabourPlan',
  'Labour budget and revenue',
  'Payroll',
  'pay',
  'period budget value units reference',
  'Hotel-wide monthly labour budget, recorded revenue in Value and occupied room nights in Units. Zero means no occupancy denominator. Requires independent approval.',
);
form(
  'AttendanceCheck',
  'Certify duty hours',
  'Attendance',
  'hr',
  'dutyRef day reference',
  'Check the approved interval against the duty, including site, late arrival and early departure. A second reviewer must confirm your evidence reference. This does not add hours.',
);
form(
  'ExitSignoff',
  'Certify final payroll settlement',
  'Payroll',
  'pay',
  'employee period day reference',
  'Confirm the exit worksheet matches the reconciled final monthly net, cleared bank evidence and approved HR clearance. This records sign-off only. Never pay the worksheet separately.',
);
import { checkpoints } from './workforce-operations.js';
choices.joinStep = checkpoints;
form(
  'JoinCheck',
  'Onboarding verification',
  'People',
  'hr',
  'employee joinStep milestoneStatus owner deadline verifiedThrough reference',
  'Work through each stage. Check supporting files before completion. Reference the protected evidence and enter the next verification date. Waivers remain visible as gaps.',
);
form(
  'RestRule',
  'Minimum duty rest',
  'Roster',
  'hr',
  'outlet minutes reference',
  'Minimum gap before or after a duty, including split shifts. Applies to future proposals, cover and duty checks across outlets. Enter zero to retire this outlet rule.',
);
form(
  'ParallelLedger',
  'Historical parallel pay',
  'Payroll',
  'pay',
  'employee period gross paye employeePension otherDeductions net employerCost reference',
  'Enter independent payroll figures. Other deductions exclude PAYE and employee pension. This comparison never posts or pays. Use a new reference for corrections.',
);
choices.requestType.push(
  'Payslip acknowledgement',
  'Incentive dispute',
  'Employment confirmation',
  'Service charge enquiry',
  'Private grievance follow-up',
);
form(
  'CostCentre',
  'Department cost plan',
  'Payroll',
  'pay',
  'department period budget value reference',
  'Use the staff file department exactly. Enter the total approved budget and non-payroll expenditure in Value. Compare with reconciled employer cost. No duplicate journal is posted.',
);
choices.finding = ['Investigating', 'Escalated', 'Cleared with evidence', 'Correction required'];
form(
  'PayInquiry',
  'Payroll investigation',
  'Settlement',
  'review',
  'employee period finding owner deadline reference',
  'Use a restricted evidence reference only. Obtain independent review. A cleared alert remains in history and does not change payroll or transfer status.',
);
form(
  'CloseTrial',
  'Month-end rehearsal',
  'Payroll',
  'pay',
  'period owner milestoneStatus day reference',
  'Use synthetic records in a test property. Check payroll, reconciliation, provider rejection, duplicate prevention and backup recovery. Reference the signed test log for independent review. No live settlement or filing is performed.',
);
import { launchTasks } from './workforce-launch.js';
choices.launchTask = launchTasks;
form(
  'LaunchStep',
  'Verify setup stage',
  'QR Admin',
  'admin',
  'launchTask owner milestoneStatus verifiedThrough reference',
  'Review the source records and attach an evidence reference. Document exceptions for staff without logins.',
);
form(
  'LaunchControl',
  'Controlled payroll activation',
  'QR Admin',
  'admin',
  'activation verifiedThrough reference',
  'Opt into controlled reconciliation. Paused blocks new reconciliations. Live requires all eight verified stages and current approval.',
);
choices.fileSection = [
  'Complete personnel dossier',
  'Identification',
  'Home address',
  'Mailing address',
  'Reference checks',
  'Guarantor checks',
  'Emergency contacts',
  'Medical fitness',
  'Food handler certificate',
  'Equipment custody',
  'Uniform issue',
  'Staff housing',
  'Disciplinary outcome',
  'Training renewal',
  'Access review',
  'Return of property',
];
form(
  'FileReview',
  'Employee file reviews',
  'People',
  'hr',
  'employee fileSection day owner verifiedThrough reference',
  'For dossier certification first verify identification, guarantor, references, emergency contacts and medical fitness through the certificate date. Use protected references only. Never enter medical or disciplinary details in the reference.',
);
choices.dutyPreference = ['Day', 'Night', 'Weekend', 'Unavailable'];
form(
  'DutyPreference',
  'Scheduling preferences',
  'Roster',
  'hr',
  'employee start end dutyPreference reference',
  'Use an approved staff preference to prioritise matching shifts. Unavailable excludes the employee from generated schedules.',
);
form(
  'ParallelSignoff',
  'Parallel payroll certificate',
  'Payroll',
  'review',
  'period day reference',
  'Certify the independently checked register after resolving every employee difference. This does not release payments.',
);
choices.requestType.push(
  'Private HR complaint',
  'Employment verification letter',
  'Review my pension record',
  'Tax certificate request',
  'Incentive dispute',
  'Separation clearance',
);
import { departmentMetrics } from './workforce-launch.js';
choices.serviceTeam = Object.keys(departmentMetrics);
choices.serviceMetric = [...new Set(Object.values(departmentMetrics).flat())];
form(
  'DepartmentResult',
  'Department scorecard',
  'Hospitality',
  'hr',
  'serviceTeam outlet period serviceMetric units goalUnits owner reference',
  'Use the approved department register. Enter amounts in NGN, accuracy and satisfaction as percentages. Review missed targets before separate incentive approval.',
);
form(
  'LedgerCheck',
  'Ledger control totals',
  'Payroll',
  'pay',
  'period employerCost net reference',
  'From the signed trial balance enter payroll expense including employer obligations and the net salary accrued before payments. Submit a new reference for a correction. No posting is made.',
);
import { trials } from './workforce-launch.js';
choices.trialArea = trials;
form(
  'Acceptance',
  'Record launch rehearsal',
  'QR Admin',
  'admin',
  'trialArea owner milestoneStatus day verifiedThrough reference',
  'Capture the test lead and signed evidence from a test property. Rehearsal records do not enable payments or change permissions.',
);
form(
  'DutyPay',
  'Weekend and split duty allowance',
  'QR Admin',
  'admin',
  'outlet start weekendRate value minutes reference',
  'Weekend supplement in NGN per hour on Saturday and Sunday, prorated for breaks. Split duty value is paid once per outlet per arrival day after the minimum unpaid gap in minutes. Both stack with shift premiums. Set either amount to zero to disable it.',
);
choices.payAccount = ['Payroll expense', 'Salary', ...Object.keys(creditors)];
form(
  'PayMapping',
  'Payroll chart of accounts',
  'Payroll',
  'pay',
  'payAccount code start reference',
  'Map payroll expense and payable balances to your external account codes. Effective from the first day of a month. Existing postings are unchanged.',
);
choices.recommendation = ['Advance', 'Hold', 'Decline'];
choices.eligibility = ['Eligible', 'Not eligible', 'Review required'];
form(
  'InterviewRating',
  'Interview assessment',
  'People',
  'hr',
  'candidateCode day owner percent recommendation reference',
  'Score the shortlisted applicant out of 100. Record a protected assessment reference. Approval does not automatically offer a position.',
);
form(
  'ReturnReview',
  'Rehire eligibility',
  'People',
  'hr',
  'employee day eligibility owner verifiedThrough reference',
  'Review a separated employee against clearance and settlement. Never reactivate the previous login automatically.',
);
form(
  'FilingLayout',
  'Submission cover sheet',
  'Compliance',
  'pay',
  'scheme authority heading instructions reference',
  'Set an authority-specific cover heading and filing instructions. Include required document names and portal format. Replace by submitting a reviewed revision with a new reference. Do not enter credentials.',
);
form(
  'DepartmentTrial',
  'Department commissioning',
  'QR Admin',
  'admin',
  'serviceTeam trialArea owner milestoneStatus day verifiedThrough reference',
  'Record a department test and role training evidence. Use a signed, independently reviewed reference. This does not activate live processing.',
);

choices.personnelStage = [
  'Probation',
  'Promotion',
  'Department transfer',
  'Warning',
  'Disciplinary review',
  'Resignation',
  'Termination',
  'Exit interview',
  'Final clearance',
];
form(
  'PersonnelCase',
  'Personnel case and follow-up',
  'People',
  'hr',
  'employee personnelStage day deadline owner milestoneStatus outcomeNote reference',
  'Use the original case reference for follow-up. Enter a protected file reference and a brief outcome. Confirm profile, contract, final settlement and access changes separately.',
);
form(
  'CoveragePlan',
  'Occupancy and relief planning',
  'Roster',
  'hr',
  'outlet department arrival departure occupiedRooms roomsPerWorker minimumStaff standardHours restHours hourlyRate reference',
  'Enter forecast occupied rooms, maximum rooms per person and minimum staffing. Only staff covering the whole window count. Estimate includes overtime at 1.5 times the planning rate. This estimate does not adjust pay.',
);
form(
  'ReleaseRule',
  'Independent payroll thresholds',
  'QR Admin',
  'admin',
  'budget percent ruleState reference',
  'Set a batch net limit and maximum percentage change in individual net pay or deductions as a share of gross. When enabled, flagged reconciled runs need a signed exception review before dispatch.',
);
choices.ruleState = ['Enabled', 'Disabled'];
form(
  'VarianceSignoff',
  'Certify pre-payment exceptions',
  'Payroll',
  'pay',
  'run outcomeNote reference',
  'Explain grade changes, arrears, deductions and outliers against the prior register. Supply the signed worksheet reference. A separate reviewer must approve before payment.',
);
choices.securitySeverity = ['Low', 'Moderate', 'High', 'Critical'];
form(
  'SecurityCase',
  'Access incident and recertification',
  'QR Admin',
  'admin',
  'securitySeverity day owner deadline milestoneStatus outcomeNote reference',
  'Use a protected incident or access-review reference. Record containment, access changes and independent recheck. Do not include passwords, account numbers or bank data.',
);
form(
  'OpeningTrial',
  'Opening balance rehearsal',
  'Payroll',
  'pay',
  'period providerLines reference',
  'One unique uppercase account per line. Paste account, debit, credit in NGN without thousands separators. Use zero for the other side. Balanced batches require review and never post to the ledger.',
);
form(
  'ActionCase',
  'Escalation update',
  'QR Admin',
  'admin',
  'issueCode securitySeverity owner day deadline milestoneStatus outcomeNote reference',
  'Use the issue code from Management follow-up. Give the owner, agreed deadline, action and signed evidence reference. Completion never clears a failing source check.',
);
choices.attestation = [
  'I confirm the details are accurate and supplied for employment verification',
];
form(
  'ReadinessGate',
  'Department payroll activation',
  'QR Admin',
  'admin',
  'serviceTeam activation owner day verifiedThrough reference',
  'Optional property payroll safeguard. A paused department stops new payroll reconciliation for the whole property. Submit Live again with current department trials and independent approval to resume.',
);
form(
  'StaffInvite',
  'Invite an existing staff account',
  'People',
  'hr',
  'login verifiedThrough reference',
  'Choose the staff login and an expiry within 30 days. Once independently approved, the invitation appears in My Employment for that login only. Share the link privately.',
);
form(
  'Starter',
  'Submit my employment details',
  'Self service',
  'self',
  'inviteId legalName contact emergency residence previousEmployment documentReference bank lastFour pensionReference taxReference attestation',
  'Enter the invitation ID from My Employment. Use protected document references only. Never enter full bank, identity or tax numbers. HR checks the details before opening a staff record.',
);

form(
  'Accrual',
  'Monthly leave accrual',
  'Attendance',
  'hr',
  'employee leaveType period units reference',
  'Credit the approved working days once per completed month and type. Supply the policy reference.',
);
form(
  'CancelLeave',
  'Cancel approved leave',
  'Attendance',
  'hr',
  'employee leaveId reference',
  'Return the original leave units and remove the absence after independent review. Reconciled periods require a correction.',
);

form(
  'DirectoryNumber',
  'Confirm directory number',
  'People',
  'hr',
  'employee number reference',
  'After independent approval, fill a blank staff number on the linked local account. Existing numbers and roles cannot be changed here.',
);

const yearFields =
  'employee period gross paye employeePension otherDeductions net employerCost reference';
form(
  'YearOpening',
  'Prior payroll through month',
  'Payroll',
  'pay',
  yearFields,
  'Enter verified prior year-to-date figures through the last completed external month, before the first internal pay for this employee. Exclude PAYE and employee pension from other deductions. Control register only.',
);
form(
  'YearCheck',
  'Independent year-to-date comparison',
  'Payroll',
  'pay',
  yearFields,
  'Enter independent totals through the latest month including opening figures, reconciled monthly pay and approved supplements. Other deductions exclude PAYE and employee pension. Review differences in the year-to-date register.',
);
form(
  'RecoveryLimit',
  'Deduction limits by class',
  'Payroll',
  'pay',
  'recoveryClass start end percent reference',
  'Set an approved maximum percentage of cash gross. Use full months and a signed policy reference. A breach holds the preview for review. A zero limit blocks that category.',
);
form(
  'BenefitValue',
  'Non-cash benefit valuation',
  'Payroll',
  'pay',
  'employee period benefit value benefitBasis reference',
  'Use an enrolled benefit and signed valuation. Only Include in PAYE estimate adds the approved value to the estimate base. Provider treatment requires External PAYE. These values never add cash or create deductions for the benefit itself.',
);

form(
  'StaffExclusion',
  'Explain a non-payroll account',
  'People',
  'hr',
  'login outcomeNote verifiedThrough reference',
  'Record a signed reason for excluding an unlinked account from onboarding. This does not disable the account or remove an employee from payroll. A new staff file supersedes this exception.',
);
