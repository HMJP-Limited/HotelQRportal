const { chromium } = require('./repo/single/node_modules/@playwright/test'),
  fs = require('fs'),
  { PDFDocument } = require('./repo/single/apps/api/node_modules/pdf-lib');
const brand = 'LadyLynx POS',
  edition = process.env.GUIDE_324?'RC48.324':process.env.GUIDE_314?'RC48.314':'RC48.141';
const file = (f, m) => 'data:' + m + ';base64,' + fs.readFileSync(f).toString('base64');
const style = `@font-face{font-family:Inter;src:url(${file('repo/single/apps/api/assets/reports/inter-400.ttf', 'font/ttf')})}
@page{size:794px 1123px;margin:0}*{box-sizing:border-box}body{margin:0;font:17px/1.55 Inter;color:#123646;-webkit-print-color-adjust:exact}
section{height:1122px;width:794px;position:relative;padding:46px 53px 84px;break-after:page}section:last-child{break-after:auto}
header,footer{display:flex;align-items:center;justify-content:space-between;font-size:13px;letter-spacing:1px}
header{padding-bottom:16px;border-bottom:2px solid #149086;margin-bottom:26px}
header b{font:bold 21px Arial;letter-spacing:-.6px}footer{position:absolute;bottom:35px;left:53px;right:53px;border-top:1px solid #acbfc2;padding-top:14px}
h1,h2,h3{font-family:Arial;margin:0;line-height:1.1}h1{font-size:72px;letter-spacing:-3px;max-width:600px;margin:28px 0 25px}h2{font-size:39px;letter-spacing:-1.4px;margin:10px 0 15px}
small{font-size:13px;letter-spacing:2px;color:#006e69;font-weight:bold;text-transform:uppercase}
p{margin:10px 0 18px}figure{margin:12px 0 10px}img{display:block;margin:auto;max-height:420px;object-fit:contain;width:100%;border:1px solid #b8cdd0;border-radius:9px}
figcaption{font-size:12px;color:#47646b;margin:8px 0}
ol{padding:0;list-style:none;counter-reset:step}li{padding:0 0 13px 44px;position:relative;counter-increment:step}
li:before{content:counter(step);position:absolute;left:0;background:#d8f4eb;color:#006452;text-align:center;width:29px;line-height:29px;border-radius:9px;font-weight:bold}
aside{padding:15px 18px;background:#ecf7f5;border-left:4px solid #00847a;border-radius:4px;font-size:16px}
.cover{background:#0b2b38;color:white;overflow:hidden}.cover header{margin-bottom:80px}.cover small{color:#67e1c3}.cover p{font-size:21px;max-width:545px;color:#d7efe9}
.cover svg{position:absolute;right:-50px;top:70px;opacity:.76}.index{position:absolute;bottom:120px;left:53px;right:53px}.index a{display:flex;justify-content:space-between;color:white;text-decoration:none;padding:10px 0;border-bottom:1px solid #42616b}
.index b{color:#83ead2}code{display:block;background:#103846;color:#e0fff9;padding:12px 15px;border-radius:7px;font:16px/1.5 monospace;white-space:pre-wrap;margin:12px 0}
`;
const books = [];
function book(id, title, intro, contents) {
  books.push({ id, title, intro, contents, pages: [] });
}
function page(tag, title, lead, shot, caption, steps, note, example = '') {
  books.at(-1).pages.push({ tag, title, lead, shot, caption, steps, note, example });
}
book(
  'payroll-settlement',
  'Payroll settlement',
  'A monthly field guide for QR Admin, Payroll, Treasury and independent reviewers. Follow one example from the first control total to the signed certificate.',
  [
    ['Purpose and responsibilities', 2],
    ['Configure access and certificates', 3],
    ['Reconcile the monthly preview', 5],
    ['Review bank results and exceptions', 6],
    ['Match the statement and clear creditors', 9],
    ['Verify, sign and file the close', 11],
    ['Troubleshooting and final checklist', 13],
  ],
);
page(
  '01   /   Introduction',
  'What a close proves',
  'A monthly close records agreement between the approved payroll preview and evidence entered by staff. The software does not contact a bank, transfer money, post a journal or submit a statutory return. Continue using your authorised systems.',
  'library',
  'Guide library • Illustrations use fictional data. Available guides and actions depend on access.',
  [
    'In QR Admin, open Guide library in the access menu. In a staff workspace, look under My account or Shifts & team. Choose the right hotel first.',
    'QR Admin sets controls. Payroll prepares the monthly preview. Treasury records evidence. Payroll Review verifies each submission and prepares the close.',
    'Assign two distinct reviewers. The person who submits the close cannot approve it. Keep original evidence with the authorised finance team.',
  ],
  'The example follows November 2026. All amounts are in Nigerian naira. Off-cycle reviews stay separate. Reading this guide grants no payroll permissions.',
);
page(
  '02   /   QR Admin',
  'Assign independent duties',
  'Open People & Payroll → QR Admin → Specialist access. This example shows the review duty. Only the group administrator initiates specialist grants.',
  'Grant',
  'Specialist access • Assign the duty to a hotel-wide assignment.',
  [
    'Choose an active hotel-wide staff assignment. Select review for a reviewer or treasury for an evidence operator. Choose Grant and enter a unique reference and reason.',
    'Submit for review. Another eligible administrator checks the assignment and approves in Reviews. The recipient cannot approve their own grant.',
    'Repeat for a second reviewer and a separate Treasury operator. Keep payroll preparation separate. If both specialist duties are held, review takes priority.',
    'To remove access, submit Revoke for the same assignment and duty. Have the change independently reviewed, then confirm the menu has updated.',
  ],
  'Use individual accounts. Never share sign-ins, approval codes or bank credentials. Where required, complete the authentication challenge before submitting.',
);
page(
  '03   /   QR Admin',
  'Enable the settlement desk',
  'Start with an approved monthly payroll configuration. In People & Payroll → QR Admin, open Settlement controls.',
  'SettlementPolicy',
  'Settlement controls • The desk and certificate settings require approval.',
  [
    'Set Settlement desk to Enabled. Leave certificates disabled if the hotel has not approved local downloads.',
    'To allow the certificate, enable Certificates here and Exports in Workforce tools. Check all other tool settings before submitting that form.',
    'Enter the supporting reference and review note. Submit each change and have a different administrator approve it. Refresh People & Payroll.',
    'Ask Treasury to open Settlement and a reviewer to verify the same month. A reconciled preview is needed before a month appears.',
  ],
  'If the desk is empty, check the hotel, approved controls and specialist grant before preparing another run. Avoid duplicate payroll entries.',
);
page(
  '04   /   Payroll Review',
  'Match the monthly preview',
  'Payroll prepares the monthly preview. A separate reviewer approves it. In Settlement → Parallel reconciliation, use the independent provider’s figures for the same period.',
  'Reconcile',
  'Parallel reconciliation • Five values per line, without a header.',
  [
    'Choose the approved run. Keep staff numbers as text, including leading zeros. Enter staff number, gross, deductions, net and employer cost in that order.',
    'Check every employee appears once. Resolve differences at source. Never change the provider figures simply to make the file pass.',
    'Enter a reference and reason. Submit for independent review. Refresh Settlement after approval and select the reconciled month.',
  ],
  'Example totals are NGN 270,000 gross less NGN 25,000 deductions = NGN 245,000 net. Employer cost is NGN 280,000. The difference of NGN 35,000 must be accounted for.',
);
page(
  '05   /   Treasury & review',
  'Read the dashboard',
  'Open People & Payroll → Settlement. Confirm the month and run reference before acting. The desk shows approved evidence. Pending submissions remain in review.',
  'desk',
  'Monthly settlement • The second payment is unresolved and both creditors are outstanding.',
  [
    'Compare net pay with cleared amounts. Here NGN 140,000 has cleared and NGN 105,000 remains. Select Outstanding only to focus on exceptions.',
    'Read the creditor table separately. Due is the original liability. Applied is approved evidence. Remaining is the amount still to explain.',
  ],
  'Use Show all payees to restore the full list. Refresh after approvals. Zero unpaid wages alone is insufficient to close the month.',
);
page(
  '06   /   Treasury',
  'Record a bank result',
  'In Settlement → Bank evidence, enter one simulated response per employee against the reconciled run. Use the result from the supporting evidence.',
  'Payment',
  'Bank evidence • Example of an uncertain response for employee 002.',
  [
    'Confirm the run and employee number. Enter the exact positive net amount. Use a distinct transaction reference such as TR-002.',
    'Choose Cleared only for confirmed success. Use Rejected for confirmed failure and Unknown when the source cannot yet confirm the result.',
    'Add a reason and submit. The reviewer opens Reviews, inspects the original evidence and selects Approve or Decline with a note.',
    'Refresh the desk. A cleared payment cannot be entered again. A rejected payment permits a new attempt with a fresh reference.',
  ],
  'An unknown result blocks a retry. Do not pay again while investigating. This form records evidence and never initiates a payment.',
);
page(
  '07   /   Treasury',
  'Investigate an unknown result',
  'Obtain a confirmed result from the authorised provider. Go to Settlement → Investigate bank response. Keep the original attempt in the audit history.',
  'Resolution',
  'Investigation • TR-002 is the original payment. TRACE-002 identifies the investigation.',
  [
    'Select the same run, employee and unknown attempt. Verify the staff number in the attempt label.',
    'Enter the confirmed result, evidence date and a fresh investigation reference. Submit with a clear reason for independent review.',
    'After approval, Cleared resolves the original payment. Use its original reference in the statement. Rejected permits a new payment attempt.',
  ],
  'If the result is still unclear, leave it open. Escalate through the hotel’s finance process and retain the provider case reference.',
);
page(
  '08   /   Treasury',
  'Match the bank statement',
  'Use Settlement → Match bank statement after all positive net payments are confirmed. Prepare a plain-text extract using the original payment references.',
  'Statement',
  'Statement matching • Use three values per line. Omit headings and bank account details.',
  [
    'Select the run and evidence date. Paste one row for each positive net payee. Use a decimal point and omit thousands separators.',
    'Check for missing, duplicated or extra staff numbers. Confirm amount and original reference exactly. Use a new reference for the statement itself.',
    'Submit and obtain independent approval. Retain the submitted text securely for comparison with the fingerprint on the certificate.',
  ],
  'The input accepts 12,000 characters. If the complete statement will not fit, stop and ask for assistance. A partial statement cannot reconcile the run.',
  '001,140000.00,TR-001\n002,105000.00,TR-002',
);
page(
  '09   /   Treasury',
  'Clear the creditor balances',
  'Choose Settlement → Record remittance. Work from the approved creditor schedule. It can include PAYE, pension, NHF, health, NSITF, ITF and recoveries.',
  'Remittance',
  'Record remittance • This receipt accounts for the example PAYE balance of NGN 15,000.',
  [
    'Select the correct run and creditor. Check the receipt against the hotel’s records. Enter the amount covered, evidence date and distinct allocation reference.',
    'Submit for review. For a partial payment of NGN 10,000 against NGN 15,000, check that only NGN 5,000 remains after approval.',
    'Use a separate reference for each additional allocation. Check the same receipt has not already been counted under another reference.',
    'Confirm the remaining balance for each creditor is zero. Record a filing acknowledgement separately in Filing evidence where applicable.',
  ],
  'In this example NGN 15,000 PAYE plus NGN 20,000 pension accounts for NGN 35,000. These are fictional amounts for this exercise, not prescribed rates.',
);
page(
  '10   /   Payroll Review',
  'Prepare the monthly close',
  'Open Settlement → Verify monthly settlement when the statement is matched, all liabilities are cleared and no bank or creditor submissions await review.',
  'PayrollClose',
  'Monthly verification • Enter control totals from independently checked records.',
  [
    'Recalculate net and employer cost independently. Confirm the total cost equals net pay plus the full creditor schedule.',
    'Choose the correct run and enter both totals. Select a date on or after all settlement evidence, no earlier than the payroll month and no later than the hotel date.',
    'Enter a unique close reference and explain the checks performed. Submit for review. A second reviewer checks the originals, dates and totals before approving.',
    'Refresh and confirm Closed. Approval locks settlement evidence for this run. If an error is found later, preserve the originals and escalate to Finance.',
  ],
  'For this run, NGN 245,000 net + NGN 35,000 creditors = NGN 280,000 employer cost. Investigate every difference before approval.',
);
page(
  '11   /   Payroll Review',
  'Sign and retain the certificate',
  'Select an approved closed month. The screen below shows an earlier closed example. Confirm the month on the report itself before printing.',
  'closed',
  'Closed month • The download action is available to eligible reviewers with both controls enabled.',
  [
    'Choose Download A4 verification PDF. Check the month, employer, run and close IDs, payments, creditor balances, evidence date and reviewer identifiers.',
    'Compare with source evidence. Print on A4, then sign and date only after independent verification. Store the signed copy with the reconciliation.',
  ],
  'The statement SHA-256 fingerprint identifies the trimmed input text. It does not authenticate a bank or replace the original evidence.',
);
page(
  '12   /   Reference',
  'Before you sign',
  'Use this checklist at the monthly review. If a check fails, keep the month open and record the issue for follow-up.',
  null,
  '',
  [
    'Correct scope. Check hotel, payroll month and run reference. Exclude off-cycle items. Confirm the provider reconciliation was independently approved.',
    'Missing desk. Verify the approved settlement controls and specialist access. Check that the intended account has the correct hotel-wide assignment.',
    'Blocked retry. Look up the previous attempt. Wait for review of any pending evidence. Investigate an unknown response before retrying.',
    'Statement rejected. Check leading zeros, original references, decimal amounts, complete coverage and duplicate rows. Keep the five-column provider extract separate.',
    'Creditor mismatch. Compare each approved allocation with the original receipt. Check other references for the same evidence before adding a balance.',
    'Close unavailable. Check pending reviews, dates, statement approval, unpaid amounts, remaining liabilities and the independent cost calculation.',
    'Missing PDF. Confirm Closed, Payroll Review access, Certificates and Exports. Check download restrictions on the device.',
    'Final sign-off. Use the authorised finance process for any real transfers, journals and statutory submissions. Retain evidence securely and remove temporary copies.',
  ],
  'When requesting help, give the hotel, month, run reference and exact error. Do not send salaries, bank details, passcodes or unredacted files through ordinary chat.',
);
book(
  'staff-self-service',
  'Staff self service',
  'A quick guide to personal attendance, leave requests and monthly previews. Use your own staff login and check the selected hotel before entering personal information.',
  [
    ['Attendance and leave', 2],
    ['Monthly preview and privacy', 3],
  ],
);
page(
  '01   /   Employee',
  'Attendance and leave',
  'Open People & Payroll → Self service. Your hotel must link your staff profile and enable the relevant features. For attendance, use Clock in once at the start of work.',
  'ApplyLeave',
  'Request leave • For illustration only. Use the actual dates and eligible working days.',
  [
    'At the end of the shift, verify your start time. Enter the unpaid break in minutes and select Clock out for review. If a time is wrong, report the missed punch for review.',
    'For leave, check your balance. Select Request leave, choose a type and enter the full date range. Enter eligible working days, a reference and a short reason.',
    'Choose Submit for review. Check the record status before making plans. A pending submission is not approval. Contact your supervisor if the dates change.',
    'After approval, check the updated balance. Ask HR about any discrepancy before entering another request.',
  ],
  'If a control is missing, confirm your hotel and profile with HR. Never use a colleague’s account to submit your request.',
);
page(
  '02   /   Employee',
  'Check your monthly preview',
  'In Self service, scroll to My payroll previews. Choose the month and confirm that it matches the period you want to check.',
  'slip',
  'Monthly preview • The example uses fictional amounts.',
  [
    'Open the month. Review gross pay and deductions against the payroll information provided by your employer. Gross less deductions should equal the estimated net.',
    'Choose Download preview PDF on a trusted device. Open the downloaded file and check the month again. Keep personal files private.',
    'For a missing month, check whether payroll has completed reconciliation. Year totals include reconciled monthly previews only.',
    'For an unexpected figure, send HR the month and a short description through the approved private channel. Share sensitive documents only when authorised.',
  ],
  'The preview is an estimate. Confirm actual payment using the normal hotel process. Sign out on shared terminals and remove any downloaded copies.',
);
book(
  'guide-library',
  'Guide library',
  'Start here to find illustrated instructions for the features available to your role. Each hotel can have a different set of guides.',
  [['Search, download and use a guide', 2]],
);
page(
  '01   /   All staff',
  'Find a feature guide',
  'Sign in to the correct hotel. Choose Guide library under My account or Shifts & team. In QR Admin, use the access menu.',
  'library',
  'Guide library • Your list is filtered for your account and the selected hotel.',
  [
    'Search for a task, feature or role. Try “payroll” or “review”. Clear the search to restore the full list.',
    'Check the audience and edition on the card. Choose Download PDF. Open the file from your downloads and select a topic on its cover.',
    'If an expected guide is missing, confirm your hotel, internet connection and access with your administrator. A guide does not enable the feature.',
    'Revisit the library after updates. Keep role-specific files on approved devices and sign out after use.',
  ],
  'The examples use fictional records. Follow the hotel’s own procedures for approvals, privacy and record keeping.',
);
const fieldGuides = [
  [
    'staff-lifecycle',
    'Staff lifecycle',
    'HR and hiring managers can use this guide to document hiring decisions, follow up probation and manage staff departures.',
    [
      [
        'Vacancy',
        'Approve headcount',
        'Recruitment',
        'Confirm the position and department with the hiring manager.|Enter the funded headcount, budget and effective date. Use a distinct short code for this vacancy.|Record the budget approval reference and ask another HR officer to review.',
        'Use the same vacancy code when you add candidates.',
      ],
      [
        'Selection',
        'Record each hiring decision',
        'Recruitment',
        'Start with Applied. Use a private candidate ID and record the actual date.|Enter Interviewed, References checked, Offered, Accepted and Appointed in sequence. Record a decline if the process stops.|Use Employment letters at offer and appointment. Review the start date and signed terms before downloading.',
        'Appointment consumes an approved position. Create the employee record, employment terms and induction evidence separately.',
      ],
      [
        'Milestone',
        'Review performance',
        'People',
        'Select an employee and the type of assessment. Record the goal and measured percentage.|Attach an evidence reference and set the next review date and owner.|For a promotion, submit the effective grade change separately. Record sensitive case evidence outside the score field.',
        'Follow up expiring qualifications before scheduling affected work.',
      ],
      [
        'Departure',
        'Close a staff record',
        'People',
        'Agree the last paid day, property return and clearance. Record the exit and confirm the final pay inputs.|Only after the last paid day, request access revocation for the correct login.|Have an administrator verify the person and approve. Check privileged and multi-hotel logins separately.',
        'This action affects access. Never demonstrate it with a live account.',
      ],
    ],
  ],
  [
    'roster',
    'Roster and attendance',
    'For shift leads, HR and administrators. Plan cover and compare planned shifts with independently checked attendance.',
    [
      [
        'Duty',
        'Plan a duty',
        'Roster',
        'Set staffing targets by outlet and day. Choose an available employee and outlet.|Enter local start and finish dates, including the next day for overnight duties. Deduct unpaid breaks in minutes.|Check leave and overlaps before approval. Compare the coverage count with the staffing target.',
        'Use Exchange two shifts to approve both changes together. Use Swap or replace for a single replacement.',
      ],
      [
        'PunchFile',
        'Import a clock file',
        'Roster',
        'Export intervals from the attendance device. Remove the header and any personal biometric data.|Use the six fields shown. Verify every staff number, outlet and unique event reference against the device log.|Submit and have HR review the intervals. Check the roster for missing or late arrivals.',
        'A duplicate or conflicting event can block a batch. Check the original device record before resubmitting.',
      ],
      [
        'Premium',
        'Confirm additional rates',
        'QR Admin',
        'Select an outlet and start date. Enter the normal minutes per interval and additional hourly rates.|Enter approved holidays in Holiday calendar. Check combined night and holiday rates on a sample shift.|Compare the payroll preview with time records before reconciliation.',
        'Manual approved overtime takes precedence for its interval. Night hours run from 22:00 to 06:00.',
      ],
    ],
  ],
  [
    'pay-control',
    'Payroll adjustments',
    'For payroll staff and reviewers. Work from approved evidence and check amounts before locking a monthly preview.',
    [
      [
        'Schedule',
        'Schedule repayments',
        'Payroll',
        'Approve a signed loan or advance. Select the employee and enter the exact loan reference.|Choose the first open month and number of instalments. Submit the plan for independent review.|Check Scheduled recoveries on Overview. For NGN 1,000 over three months expect 333.33, 333.34 and 333.33.',
        'A scheduled balance assumes each instalment runs. Check actual deductions and outstanding debt on departure.',
      ],
      [
        'Adjustment',
        'Prepare final pay',
        'Payroll',
        'Approve the exit date and identify the final payroll month.|Use separate references for notice pay, leave payout and severance. Check the amounts with the signed calculation.|Review the prorated monthly preview, outstanding debts and any separately approved off-cycle figures.',
        'Never include the same payment in an adjustment and an off-cycle review. Confirm tax treatment independently.',
      ],
      [
        'CostBase',
        'Compare labour cost',
        'Payroll',
        'Use hotel revenue for the same month as the reconciled payroll.|Enter a positive output quantity such as occupied room nights. Keep a consistent measure between months.|Compare cost per unit and labour share on Overview. Check approved supplements when explaining changes.',
        'This comparison uses entered revenue. Check the source report and scope before making staffing decisions.',
      ],
    ],
  ],
  [
    'exchange',
    'Provider exchanges',
    'For treasury and independent reviewers. Prepare controlled pilot files for review with your external provider.',
    [
      [
        'ExchangePolicy',
        'Map accounts',
        'QR Admin',
        'Enable exports and the settlement desk. Record the approved partner names.|Map ten account codes in journal order. Check salary, employer expense, net payable and each creditor with Finance.|Approve the settings independently before creating a batch.',
        'Use test data and confirm the provider file format first. These files do not initiate payments or filings.',
      ],
      [
        'Exchange',
        'Review a batch',
        'Settlement',
        'Select a reconciled run, choose Bank, Ledger or Statutory and give it a unique batch code.|Check bank suffixes and unpaid amounts, or the journal balance and creditor totals. A second reviewer must approve.|Download the approved CSV from its record. Retain its digest and reference with the evidence.',
        'A changed batch must be investigated. Files contain confidential data.',
      ],
      [
        'Receipt',
        'Record a response',
        'Settlement',
        'Match the batch to independent provider evidence. Check the response before selecting Accepted or Rejected.|Enter the original batch code and new evidence reference. Submit for review.|Continue individual payment, statement and remittance checks in Payroll settlement.',
        'Never retry an uncertain transfer. A batch acknowledgement alone does not prove payment.',
      ],
    ],
  ],
  [
    'controls',
    'Readiness and retention',
    'For hotel administrators and independent reviewers. Check the evidence behind each control before recommending a payroll change.',
    [
      [
        'Assurance',
        'Record evidence',
        'QR Admin',
        'Choose a control. Check the source evidence with the responsible officer.|Enter the owner, expiry and evidence reference. Request independent approval.|Review missing controls, deadlines and payment exceptions on Overview.',
        'A shared bank suffix is a reason to investigate. It does not prove that two employees share an account.',
      ],
      [
        'Retention',
        'Protect personnel scans',
        'QR Admin',
        'Set the approved retention duration in days. Use Hold to suspend disposal.|Check both the document expiry and upload date. Resolve investigation holds before release.|HR can submit an eligible expired scan for independent disposal approval. Check the evidence before approving.',
        'Disposal permanently removes the image. Keep the approval history and manage backups separately.',
      ],
      [
        'Readiness',
        'Review two payroll cycles',
        'Settlement',
        'Check two independently closed months and their verification certificates.|Resolve expiring evidence, overdue filings, large net changes and unknown bank outcomes.|Enter the review date and decision reference. Request a second review.',
        'This review records evidence only. Live operation requires separate authorization and provider validation.',
      ],
    ],
  ],
  [
    'publishing',
    'Publishing guides',
    'For QR Admin. Prepare illustrated instructions for a specific hotel role and check who has acknowledged the current edition.',
    [
      [
        'Guide',
        'Prepare a guide',
        'QR Admin',
        'Choose a stable code, title, topic and role. Use All only for hotel-wide instructions.|Introduce the task. Write one step per line and attach a redacted JPEG or PNG screenshot.|Set optional or required reading, a deadline and a supported video link or None. Request independent review.',
        'Review the screenshot and audience before approval. Each approved revision requires a new acknowledgement.',
      ],
      [
        'Withdraw',
        'Update or retire',
        'QR Admin',
        'Check Training acknowledgements for the current edition. Follow up required reading with the named staff.|To replace a guide, submit a corrected edition using its existing code.|To remove it from the library, submit the code and withdrawal reference for approval.',
        'Withdrawal prevents new downloads. Follow your hotel procedure for previously saved files.',
      ],
    ],
  ],
];
if(process.env.GUIDE_314) books.length=0;
for (const [id, title, intro, entries] of (process.env.GUIDE_314?require(process.env.GUIDE_324?'./operations.cjs':'./commissioning.cjs'):fieldGuides)) {
  book(
    id,
    title,
    intro,
    entries.map(([, name], i) => [name, i + 2]),
  );
  entries.forEach(([shot, name, area, steps, note], i) =>
    page(
      '0' + (i + 1) + ' / ' + area,
      name,
      ['Kitchen','Backup Settings'].includes(area)?'Open '+area+'.':'Open People & Payroll and choose ' + area + '.',
      shot,
      'LadyLynx POS   /   Training example',
      steps.split('|'),
      note,
    ),
  );
}

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const book of books) {
      fs.writeFileSync(
        'repo/single/apps/api/assets/guides/' + book.id + '.json',
        JSON.stringify(
          book.pages.map((x) => ({ ...x, shot: x.shot ? file(x.shot + '.png', 'image/png') : '' })),
        ),
      );
      let idx = 0;
      function sheet(body, cls = '') {
        return `<section class="${cls}" id="p${++idx}"><header><b>${brand}</b><span>GUIDE LIBRARY   /   ${edition}</span></header><article>${body}</article><footer><span>${brand}   /   ${book.title}</span><strong>${String(idx).padStart(2, '0')}   /   ${book.pages.length + 1}</strong></footer></section>`;
      }
      let html = sheet(
        `<svg width="275" height="245">${Array.from({ length: 10 }, (_, i) => '<circle cx="220" cy="100" r="' + (56 + i * 12) + '" stroke="#42b9a7" stroke-width="1.6" fill="none"/>').join('')}</svg><small>Illustrated guide   /   ${book.pages.length + 1} pages</small><h1>${book.title}</h1><p>${book.intro}</p><div class="index"><small>Contents</small>${book.contents.map(([t, n]) => '<a href="#p' + n + '">' + t + '<b>' + String(n).padStart(2, '0') + '  ↗</b></a>').join('')}</div>`,
        'cover',
      );
      for (const x of book.pages)
        html += sheet(
          `<small>${x.tag}</small><h2>${x.title}</h2><p>${x.lead}</p>${x.shot ? '<figure><img alt="' + x.caption + '" src="' + file(x.shot + '.png', 'image/png') + '"><figcaption>' + x.caption + '</figcaption></figure>' : ''}${x.example ? '<code>' + x.example + '</code>' : ''}<ol>${x.steps.map((t) => '<li>' + t + '</li>').join('')}</ol><aside>${x.note}</aside>`,
        );
      const p = await b.newPage({ viewport: { width: 794, height: 1123 } });
      await p.setContent(
        '<!doctype html><title>' +
          brand +
          ' | ' +
          book.title +
          '</title><style>' +
          style +
          '</style>' +
          html,
      );
      await p.evaluate(() => document.fonts.ready);
      console.log(
        book.id,
        await p.evaluate(() =>
          Array.from(document.querySelectorAll('section'), (s) => {
            let a = s.querySelector('article'),
              size = 17;
            const space = () =>
              s.querySelector('footer').getBoundingClientRect().top -
              a.getBoundingClientRect().bottom;
            while (space() < 20 && size > 14) {
              size -= 0.25;
              a.style.fontSize = size + 'px';
            }
            if (space() < 15) throw Error('overlap ' + s.id + ' ' + space());
            return size;
          }),
        ),
      );
      for (const n of [1, 2, 6, 9, 12].filter((n) => n <= idx))
        await p.locator('#p' + n).screenshot({ path: book.id + n + '.png' });
      const pdf = await PDFDocument.load(
        await p.pdf({ printBackground: true, preferCSSPageSize: true, tagged: true }),
      );
      if (pdf.getPageCount() !== idx) throw Error('wrong count ' + pdf.getPageCount());
      pdf.setAuthor(brand);
      pdf.setCreator(brand + ' Guide Library');
      pdf.setTitle(brand + ' | ' + book.title);
      pdf.setSubject(edition + ' illustrated guide');
      const bytes = await pdf.save();
      fs.writeFileSync('repo/single/apps/api/assets/guides/' + book.id + '.pdf', bytes);
      await p.close();
    }
  } finally {
    await b.close();
  }
})();
