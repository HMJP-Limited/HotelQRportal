const { chromium } = require('./repo/single/node_modules/@playwright/test');
const { forms, descriptor } = require('./forms.cjs'),
  fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const p = await b.newPage({ viewport: { width: 980, height: 1350 }, deviceScaleFactor: 1.5 });
    p.setDefaultTimeout(5500);
    p.on('pageerror', console.error);
    const run = {
      id: 'm',
      reference: 'DEMO-11',
      period: '2026-11',
      net: '245000.00',
      outstanding: '105000.00',
      cleared: '140000.00',
      balanced: true,
      unsettled: '35000.00',
      payees: [
        { number: '001', net: '140000.00', status: 'Cleared', reference: 'TR-001' },
        { number: '002', net: '105000.00', status: 'Unknown', reference: 'TR-002' },
      ],
      liabilities: [
        { creditor: 'PAYE', due: '15000.00', applied: '0.00', remaining: '15000.00' },
        { creditor: 'Pension', due: '20000.00', applied: '0.00', remaining: '20000.00' },
      ],
    };
    const closed = {
      ...run,
      id: 'c',
      period: '2026-10',
      reference: 'DEMO-10',
      matched: true,
      ready: true,
      closed: true,
      unsettled: '0.00',
      cleared: run.net,
      outstanding: '0.00',
      payees: run.payees.map((x) => ({ ...x, status: 'Cleared' })),
      liabilities: run.liabilities.map((x) => ({ ...x, applied: x.due, remaining: '0.00' })),
    };
    const fixture = {
      today: '2026-11-30',
      personal: [
        { period: '2026-11', gross: '155000.00', deductions: '15000.00', net: '140000.00' },
      ],
      records: [],
      balances: [],
      clock: { outlet: 'Example hotel', arrival: '2026-11-30T08:00' },
      canCertify: true,
      settlements: [run, closed],
      forms: Object.entries(forms).map(([kind, f]) => ({
        kind,
        ...f,
        fields: f.keys.map((k) => ({
          ...descriptor(k),
          choices: {
            login: [['a000001', 'Demo Employee']],
            run: [['m', '2026-11 · DEMO-11']],
            attempt: [['q', 'TR-002 · 002']],
            employee: [['e', '002']],
            assignment: [['a', 'Example reviewer']],
          }[k],
        })),
      })),
    };
    const btn = (name) => p.getByRole('button', { name, exact: true });
    async function show(data, lib = false) {
      await p.setContent(
        '<style>*{box-sizing:border-box}body{margin:0;font-family:Arial;background:white}</style><div id="app"></div>',
      );
      await p.evaluate(
        ([x, l]) => {
          window.fixture = x;
          window.library = l;
        },
        [data, lib],
      );
      await p.addStyleTag({ path: 'ui.css' });
      await p.addScriptTag({ path: 'ui.js' });
    }
    const shot = async (name, sel) => {
      let loc = p.locator(sel).first();
      await loc.screenshot({ path: name + '.png' });
      console.log(name, Math.round((await loc.boundingBox()).height));
    };
    await show(fixture);
    if (process.env.GUIDE_314) {
      for (const book of require(
        process.env.GUIDE_324 ? './operations.cjs' : './commissioning.cjs',
      ))
        for (const [key, , area] of book[3]) {
          console.log(area, key);
          if (process.env.GUIDE_324 && ['Kitchen', 'Backup Settings'].includes(area)) {
            const view = await b.newPage({
              viewport: { width: 940, height: 1300 },
              deviceScaleFactor: 1.5,
            });
            await view.setContent('<div id="app"></div>');
            await view.evaluate((k) => (window.fixture = k), key);
            await view.addStyleTag({ path: 'station.css' });
            await view.addStyleTag({
              content:
                'body{font:18px/1.5 Arial;color:#173155;background:white}#app{padding:16px}th,td,button,summary{padding:12px}th,button{background:#173155;color:white}button{border:none;border-radius:6px}table{width:100%}td{border-bottom:1px solid #ccd}summary{font-weight:bold}details{padding:16px;border:1px solid #ccd} .sw-line{padding:18px}',
            });
            view.on('pageerror', console.error);
            await view.addScriptTag({ path: 'station.js' });
            if (key !== 'Backup')
              await view
                .locator('details')
                .first()
                .evaluate((x) => (x.open = true));
            await view
              .locator(key === 'Backup' ? '.sw-line' : 'details')
              .first()
              .screenshot({ path: key + '.png' });
            await view.close();
            continue;
          }
          await btn(area).first().click();
          const title = {
            Lab: 'Attendance simulator',
            Accounts: 'Accounts without',
            Scenario: 'Grade progression',
            Sandbox: 'Payroll sandbox',
          }[key];
          if (title) {
            const pane = p
              .locator('details')
              .filter({ has: p.locator('summary').filter({ hasText: title }) })
              .last();
            await pane.locator('summary').first().click();
            await pane.screenshot({ path: key + '.png' });
          } else {
            await btn(forms[key].title).last().click();
            await shot(key, 'form[autocomplete=off]');
          }
        }
      return;
    }
    for (let [area, formsList] of Object.entries({
      'QR Admin': [
        'SettlementPolicy',
        'Grant',
        'Guide',
        'Withdraw',
        'Assurance',
        'Retention',
        'ExchangePolicy',
        'Premium',
      ],
      Settlement: [
        'Reconcile',
        'Payment',
        'Resolution',
        'Statement',
        'Remittance',
        'PayrollClose',
        'Exchange',
        'Receipt',
        'Readiness',
      ],
      Recruitment: ['Vacancy', 'Selection', 'Letter'],
      People: ['Milestone', 'Departure'],
      Roster: ['Duty', 'Cover', 'PunchFile'],
      Payroll: ['Schedule', 'Adjustment', 'CostBase'],
      'Self service': ['ApplyLeave'],
    })) {
      await btn(area).click();
      if (area === 'Settlement') {
        await shot('desk', '.pp-settlement');
        await p.locator('.pp-settlement select').selectOption('c');
        await shot('closed', '.pp-settlement');
        await p.locator('.pp-settlement select').selectOption('m');
      }
      if (area === 'Self service') {
        await p.getByText(/Estimated net/).click();
        await shot('slip', 'details[open]');
      }
      for (const k of formsList) {
        await btn(forms[k].title).click();
        const values = {
          settlementDesk: 'Enabled',
          certificates: 'Enabled',
          duty: 'review',
          action: 'Grant',
          result: 'Cleared',
          outcome: 'Unknown',
          creditor: 'PAYE',
          value: k === 'Payment' ? '105000.00' : '15000.00',
          net: '245000.00',
          employerCost: '280000.00',
          reference:
            {
              Payment: 'TR-002',
              Statement: 'ST-11',
              Resolution: 'TRACE-002',
              PayrollClose: 'CLOSE-11',
              Remittance: 'PAYE-11',
            }[k] || 'DEMO-11',
          providerLines:
            k === 'Reconcile'
              ? '001,155000,15000,140000,160000\n002,115000,10000,105000,120000'
              : '001,140000.00,TR-001\n002,105000.00,TR-002',
          day: '2026-11-30',
          reason: 'Training example',
          start: '2026-12-07',
          end: '2026-12-08',
          units: '2',
        };
        for (const el of await p.locator('form[autocomplete=off] [name]:visible').all()) {
          let key = await el.getAttribute('name');
          if (await el.evaluate((e) => e.tagName === 'SELECT'))
            await el.selectOption(values[key] || { index: 1 });
          else if (values[key]) await el.fill(values[key]);
        }
        await p.evaluate(() => document.activeElement.blur());
        await shot(k, 'form[autocomplete=off]');
        await btn('Cancel').click();
      }
    }
    await btn('Self service').click();
    await shot('time', 'form');
    await show(
      [
        {
          category: 'People & Payroll',
          title: 'Payroll settlement',
          audience: 'QR Admin, hotel managers, Payroll, Treasury and Payroll Review',
          description:
            'Match bank evidence, investigate exceptions, reconcile creditors and verify a monthly close.',
          edition: 'RC48.141',
          id: 'payroll-settlement',
        },
        {
          category: 'Getting started',
          title: 'Using the guide library',
          description:
            'Find the right instructions for your hotel, open a PDF and check the edition.',
          audience: 'All staff',
          edition: 'RC48.141',
          id: 'guide-library',
        },
      ],
      true,
    );
    await shot('library', '.guide-library');
    await p.getByRole('searchbox').fill('nothing');
    await p.getByText(/No matches/).waitFor();
    await p.getByRole('searchbox').fill('payroll');
    const assert = require('node:assert/strict');
    const path = 'repo/single/apps/api/assets/guides/payroll-settlement.pdf';
    if (fs.existsSync(path)) {
      const bytes = fs.readFileSync(path);
      await p.evaluate((data) => (window.guideBytes = data), bytes.toString('base64'));
      for (const width of [390, 1024, 1440]) {
        await p.setViewportSize({ width, height: 900 });
        const [download] = await Promise.all([
          p.waitForEvent('download'),
          btn('Download Payroll settlement PDF').click(),
        ]);
        assert.equal(download.suggestedFilename(), 'LadyLynx-POS-payroll-settlement-RC48.141.pdf');
        assert.ok(fs.readFileSync(await download.path()).equals(bytes));
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        console.log('PDF download passed', width);
      }
    }
  } finally {
    await b.close();
  }
})();
