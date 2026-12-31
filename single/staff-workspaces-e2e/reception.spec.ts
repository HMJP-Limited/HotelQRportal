import { test, expect } from '@playwright/test';
import { fixture, propertyId } from './fixtures.js';

for (const layout of ['08', '12'])
  test(
    'Reception ' + layout + ' labels, keyboard, comparison, zoom and disconnect',
    async ({ page }, info) => {
      await fixture(page, 'front_desk');
      const day = '2026-12-30',
        booking = '22222222-2222-4222-8222-222222222222';
      const entry = {
        kind: 'Held',
        booking,
        reference: 'TD-132',
        start: day,
        end: '2027-01-01',
        expires: '2026-12-30T12:10:00Z',
      };
      const room = {
        id: 'a',
        number: '103',
        floor: '1',
        category: 'Deluxe',
        approved: true,
        cleaning: 'Cleaned',
        occupied: false,
        blocked: false,
        next: entry,
        events: [entry, { kind: 'Blocked', start: '2027-01-01', end: '2027-01-02' }],
      };
      await page.route('**/staff/reception/workspace*', (route) => {
        const query = new URL(route.request().url()).searchParams;
        const selected =
          query.get('booking') === booking
            ? {
                id: booking,
                number: '103',
                reference: 'TD-132',
                state: 'Held',
                arrival: day,
                departure: entry.end,
                detail: {
                  revision: 2,
                  expires: entry.expires,
                  action: 'Confirm hold',
                  balance: null,
                  owner: 'Desk',
                  source: 'Phone',
                },
              }
            : null;
        return route.fulfill({
          json: {
            layout,
            property: propertyId,
            operator: 'Fixture',
            operatorId: 'fixture-owner',
            properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
            now: '2026-12-30T12:00:00Z',
            today: day,
            manage: true,
            bookings: [],
            selected,
            board:
              query.get('tab') === 'Today'
                ? undefined
                : { start: day, end: '2027-01-06', days: 7, rooms: [room] },
          },
        });
      });
      await page.route('**/staff/reception/quotes/**', (r) =>
        r.fulfill({
          json: {
            currency: 'NGN',
            original: 3600000,
            offers: [{ room: 'a', number: '103', plan: 'DESK', total: 4000000, version: 'x' }],
          },
        }),
      );
      await page.goto('/reception');
      const desk = page.locator('main.rx'),
        button = (name: string) => desk.getByRole('button', { name, exact: true });
      await button('Today').focus();
      await page.keyboard.press('Tab');
      await expect(button('Rooms')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(button('Rooms')).toBeFocused();
      await expect(
        desk.getByText(/Vacant.*Awaiting inspection.*No current repair block/),
      ).toBeVisible();
      await button('Calendar').click();
      await expect(desk.getByText(/End dates are exclusive/)).toBeVisible();
      await expect(desk.getByText(/Blocked.*2027-01-01/)).toBeVisible();
      await desk.getByRole('button', { name: /Held.*TD-132/ }).click();
      await expect(desk.locator('#rx-drawer')).toBeFocused();
      await expect(desk.getByRole('timer')).toContainText('left');
      if (process.env.RECEPTION_SHOTS)
        await page.screenshot({
          path: process.env.RECEPTION_SHOTS + '/' + layout + info.project.name + '.png',
          fullPage: true,
        });
      await button('Preview room or date change').click();
      await expect(desk.getByRole('heading', { name: /Preview change/ })).toBeFocused();
      await button('Compare dates').click();
      await expect(desk.getByLabel('Departure 2')).toBeVisible();
      await desk.getByLabel('Guests').fill('0');
      await button('Check availability').click();
      await expect(desk.getByRole('alert')).toContainText('guests');
      await desk.getByLabel('Guests').fill('2');
      await button('Check availability').click();
      const offers = desk.getByRole('button', { name: /Difference.*4,000/ });
      await expect(offers).toHaveCount(2);
      await offers.last().click();
      await expect(desk.getByLabel('Guest consent reference')).toBeVisible();
      await expect(button('Confirm reviewed change')).toBeVisible();
      await desk.getByLabel('Departure 2').fill('2027-01-04');
      await expect(button('Confirm reviewed change')).toHaveCount(0);
      await button('Close quote').click();
      await expect(button('Preview room or date change')).toBeFocused();
      await button('Walk-in today').click();
      await expect(desk.getByLabel('Arrival 1')).toHaveValue(day);
      await button('Close quote').click();
      await page.setViewportSize({ width: 720, height: 600 });
      await desk.evaluate((el) => {
        el.style.zoom = '2';
      });
      for (const btn of await desk.locator('button:visible').all()) {
        expect((await btn.innerText()).trim()).toBeTruthy();
        expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await desk.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.context().setOffline(true);
      await expect(desk.getByText(/Offline.*hidden/)).toBeVisible();
      await expect(desk.getByText('TD-132')).toHaveCount(0);
    },
  );

test('isolates permission records and replays a protected enquiry after a lost acknowledgement', async ({
  page,
}) => {
  await fixture(page, 'front_desk');
  const booking = '22222222-2222-4222-8222-222222222222';
  await page.route('**/staff/reception/workspace*', (r) =>
    r.fulfill({
      json: {
        layout: '08',
        property: propertyId,
        operator: 'Tester',
        operatorId: 'fixture-owner',
        properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
        now: '2026-12-30T12:00:00Z',
        today: '2026-12-30',
        manage: true,
        bookings: [],
        selected: {
          id: booking,
          number: '102',
          reference: 'CASE-1',
          state: 'Confirmed',
          arrival: '2026-12-30',
          departure: '2026-12-31',
        },
      },
    }),
  );
  const attempts: string[] = [];
  await page.route('**/staff/reception/events/*', (r) => {
    const x = r.request().postDataJSON();
    if (x.kind === 'history')
      return r.fulfill({
        json: {
          channels: ['WhatsApp'],
          topics: ['Arrival'],
          message: true,
          consent: true,
          history: [
            {
              channel: 'WhatsApp',
              purpose: 'Marketing',
              status: 'Granted',
              recorded: '2026-12-30',
              evidence: 'REF1',
            },
          ],
        },
      });
    if (x.kind === 'Prepare')
      return r.fulfill({
        json: {
          issued: Date.now(),
          until: Date.now() + 60000,
          start: x.start,
          end: x.end,
          guests: 1,
          draft: true,
          offers: [{ number: '103', plan: 'DESK', total: 2500000 }],
        },
      });
    if (x.kind === 'Draft') {
      attempts.push(x.id);
      if (attempts.length === 1) return r.abort();
      return r.fulfill({ json: { ok: true } });
    }
    return r.abort();
  });
  await page.goto('/reception');
  const desk = page.locator('main.rx');
  const click = (label: string) => desk.getByRole('button', { name: label, exact: true }).click();
  await click('Communication history · CASE-1');
  await expect(desk.getByText('WhatsApp · Service · Unknown')).toBeVisible();
  await expect(desk.getByText('WhatsApp · Marketing · Granted', { exact: true })).toBeVisible();
  await click('Select topic · Arrival');
  if (process.env.RECEPTION_SHOTS)
    await desk.screenshot({
      path: process.env.RECEPTION_SHOTS + '/messages-' + test.info().project.name + '.png',
    });
  await expect(desk.getByText('Log Arrival · Sent')).toHaveCount(0);
  await click('Prepare offline access');
  await click('Cache availability');
  await expect(desk.getByText(/Snapshot .*Valid until/)).toBeVisible();
  await page.context().setOffline(true);
  await desk.getByLabel('Provisional walk-in reference').fill('Private-301');
  await desk.getByLabel('Guest record code').fill('Guest-1');
  await desk.getByLabel('Terms reference').fill('Terms-1');
  if (process.env.RECEPTION_SHOTS)
    await desk.screenshot({
      path: process.env.RECEPTION_SHOTS + '/offline-' + test.info().project.name + '.png',
    });
  await desk.getByText(/Save provisional enquiry/).click();
  await expect(desk.getByText(/protected record awaiting/)).toBeVisible();
  const record = await page.evaluate(
    async () =>
      new Promise<{ secret: boolean; encrypted: boolean }>((resolve) => {
        const db = indexedDB.open('hotelqr-reception');
        db.onsuccess = () => {
          const q = db.result.transaction('pending').objectStore('pending').getAll();
          q.onsuccess = () =>
            resolve({
              secret: JSON.stringify([q.result, localStorage]).includes('Private-301'),
              encrypted: q.result[0].body instanceof ArrayBuffer && !q.result[0].key.extractable,
            });
        };
      }),
  );
  expect(record).toEqual({ secret: false, encrypted: true });
  await page.context().setOffline(false);
  await expect.poll(() => attempts.length).toBe(1);
  await page.reload();
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[0]).toEqual(attempts[1]);
  await expect(desk.getByText(/Enquiry recorded/)).toBeVisible();
});
test('keeps the guest register scoped, masked and permission aware', async ({ page }) => {
  await fixture(page, 'front_desk');
  const booking = '22222222-2222-4222-8222-222222222222';
  await page.route('**/staff/reception/workspace*', (r) =>
    r.fulfill({
      json: {
        layout: '08',
        property: propertyId,
        operator: 'Tester',
        operatorId: 'fixture-owner',
        properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
        now: '2026-12-30T12:00:00Z',
        today: '2026-12-30',
        manage: true,
        bookings: [],
        selected: {
          id: booking,
          number: '102',
          reference: 'CASE-1',
          state: 'Confirmed',
          arrival: '2026-12-30',
          departure: '2026-12-31',
        },
      },
    }),
  );
  const rows: object[] = [];
  await page.route('**/staff/reception/register/*', (r) => {
    const x = r.request().postDataJSON();
    expect(x.booking).toBe(booking);
    if (x.op === 'add') {
      expect(x.verified).toBe(true);
      expect(x.fields.name).toBe('Example Person');
      rows.push({ id: 'A', role: 'Lead', label: 'E•••', version: 1, papers: [] });
      return r.fulfill({ json: { id: 'A' } });
    }
    return r.fulfill({
      json: {
        active: true,
        rights: ['view', 'write'],
        count: rows.length,
        expected: 1,
        rows,
        idTypes: ['Demo ID'],
        required: ['signature'],
      },
    });
  });
  await page.goto('/reception');
  const desk = page.getByRole('region', { name: 'Guest register' });
  const click = (name: string) => desk.getByRole('button', { name, exact: true }).click();
  await click('Open guest register');
  await click('Register occupant');
  for (const [label, v] of Object.entries({
    'Full name': 'Example Person',
    'Last address': 'Test Street',
    Occupation: 'Tester',
    'ID type': 'Demo ID',
    Evidence: 'QA-1',
    'Signed declaration': 'SIG-1',
  }))
    await desk.getByLabel(label).fill(v);
  await desk.getByText(/I checked the ID/).click();
  if (process.env.RECEPTION_SHOTS)
    await desk.screenshot({
      path: process.env.RECEPTION_SHOTS + '/register-' + test.info().project.name + '.png',
    });
  await click('Save occupant');
  await desk.getByText(/Lead · E•••/).click();
  await expect(desk.getByText('Inspect register details')).toHaveCount(0);
  await expect(desk.getByText(/Example Person/)).toHaveCount(0);
  await click('Close register');
  await expect(desk.getByText(/E•••/)).toHaveCount(0);
});
test('rechecks the selected arrival and limits exceptions to reviewers', async ({ page }) => {
  await fixture(page, 'front_desk');
  const booking = '22222222-2222-4222-8222-222222222222';
  await page.route('**/staff/reception/workspace*', (r) =>
    r.fulfill({
      json: {
        layout: '08',
        property: propertyId,
        operator: 'Tester',
        operatorId: 'fixture-owner',
        properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
        now: '2026-12-30T12:00:00Z',
        today: '2026-12-30',
        manage: true,
        bookings: [],
        selected: {
          id: booking,
          number: '102',
          reference: 'CASE-1',
          state: 'Confirmed',
          arrival: '2026-12-30',
          departure: '2026-12-31',
        },
      },
    }),
  );
  const submitted: string[] = [];
  await page.route('**/staff/reception/admission/*', (r) => {
    const x = r.request().postDataJSON();
    expect(x.booking).toBe(booking);
    if (x.op === 'preview')
      return r.fulfill({
        json: {
          state: 'Confirmed',
          checkin: true,
          arrival: '2026-12-30',
          departure: '2026-12-31',
          party: 2,
          source: 'Walk-in',
          plan: 'DESK',
          total: 6500000,
          deposit: 3500000,
          required: 3250000,
          credit: 0,
          currency: 'NGN',
          message: 'Check the agreed stay and select a released room.',
          options: [
            { number: '102', room: 'A', time: '14:00', token: 'r1', canAdmit: true, needs: [] },
            {
              number: '103',
              room: 'B',
              time: '14:00',
              token: 'r2',
              move: true,
              canAdmit: false,
              needs: ['move'],
            },
          ],
        },
      });
    expect(x).toMatchObject({
      op: 'admit',
      room: 'A',
      token: 'r1',
      registration: 'REG-1',
      accepted: true,
    });
    submitted.push(x.id);
    if (submitted.length === 1) return r.abort();
    return r.fulfill({ json: { message: 'Saved' } });
  });
  await page.goto('/reception');
  const desk = page.getByRole('region', { name: 'Admission checks' });
  await desk.getByText('Check admission · CASE-1').click();
  await expect(desk.getByText(/Verified NGN 35000/)).toBeVisible();
  await expect(desk.getByText('Check in to room 102')).toHaveCount(0);
  await desk.getByText(/Guest confirms dates/).click();
  await expect(desk.getByText('Check in to room 103')).toHaveCount(0);
  await expect(desk.getByText(/Approve exception/)).toHaveCount(0);
  await desk.getByLabel('Registration record code').fill('REG-1');
  await desk.getByLabel('Registered lead name for verification').fill('Test Occupant');
  if (process.env.RECEPTION_SHOTS)
    await desk.screenshot({
      path: process.env.RECEPTION_SHOTS + '/admit-' + test.info().project.name + '.png',
    });
  await desk.getByText('Check in to room 102').click();
  await desk.getByText('Retry same check-in request').click();
  await expect(desk.getByText(/Check-in recorded/)).toBeVisible();
  expect(submitted).toHaveLength(2);
  expect(submitted[0]).toBe(submitted[1]);
});
test('issues a minimal stay document and requests a controlled duplicate', async ({ page }) => {
  await fixture(page, 'front_desk');
  const booking = '22222222-2222-4222-8222-222222222222';
  await page.route('**/staff/reception/workspace*', (r) =>
    r.fulfill({
      json: {
        layout: '08',
        property: propertyId,
        operator: 'Tester',
        operatorId: 'fixture-owner',
        properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
        now: '2026-12-30T12:00:00Z',
        today: '2026-12-30',
        manage: true,
        bookings: [],
        selected: {
          id: booking,
          number: '102',
          reference: 'CASE-1',
          state: 'In house',
          arrival: '2026-12-30',
          departure: '2026-12-31',
        },
      },
    }),
  );
  let copy = 0;
  const jobs: string[] = [];
  await page.exposeFunction('recordPrint', (body: string) => jobs.push(body));
  await page.addInitScript(() => {
    window.print = () => {
      void (window.parent as unknown as { recordPrint: (s: string) => void }).recordPrint(
        document.body.innerText,
      );
    };
  });
  await page.route('**/staff/reception/stay-documents/*', (r) => {
    const x = r.request().postDataJSON();
    expect(x.booking).toBe(booking);
    if (x.op === 'list')
      return r.fulfill({
        json: { options: [{ segment: booking, revision: 1, kind: 'card', copy }] },
      });
    expect(x.copy).toBe(copy);
    if (copy) expect(x.reason).toBe('REP-01');
    return r.fulfill({
      json: {
        lines: [
          'Ternopil Dew Hotel',
          'Registration card',
          copy++ ? 'DUPLICATE' : 'ORIGINAL',
          'Room 102',
          'Reservation CASE-1',
        ],
      },
    });
  });
  await page.route('**/staff/reception/residence/*', (r) => {
    const x = r.request().postDataJSON();
    expect(x.booking).toBe(booking);
    if (x.op === 'list') return r.fulfill({ json: { edit: true, history: [], companions: [] } });
    expect(x.room).toBe('204');
    if (x.op === 'preview')
      return r.fulfill({
        json: {
          summary: '102 → 204 · NGN 10000 → 12000',
          token: 'STALE',
          approval: true,
          consent: true,
        },
      });
    expect(x.consent).toBe('ACK-1');
    expect(x.token).toBe('STALE');
    return r.fulfill({ json: { state: 'Pending' } });
  });
  await page.goto('/reception');
  let reserved = false;
  let cash = false;
  let split = false;
  await page.route('**/staff/reception/folio/*', (r) => {
    const x = r.request().postDataJSON();
    expect(x.booking).toBe(booking);
    if (x.op === 'list')
      return r.fulfill({
        json: {
          token: 'VERSION',
          currency: 'NGN',
          verified: 500000,
          applied: 500000,
          settled: 0,
          paid: 500000,
          due: 1500000,
          history: [],
          lines: [
            { label: 'Room · 2026-12-30', value: 1200000 },
            { label: 'Outlet · 012', value: 800000 },
          ],
          credit: {
            guest: 'QA-Guest',
            options: [
              {
                name: 'Acme',
                code: 'ACME',
                services: ['lodging'],
                available: 500000,
                overdue: false,
              },
            ],
            holds: reserved
              ? [
                  {
                    id: 'credit-1',
                    company: 'ACME',
                    amount: 120000,
                    service: 'lodging',
                    state: 'reserved',
                    approve: false,
                    release: true,
                  },
                ]
              : [],
          },
          payments: {
            methods: cash ? [] : ['cash', 'pos', 'transfer', 'paystack'],
            posted: [],
            pending: cash
              ? {
                  method: 'cash',
                  id: 'test',
                  reference: 'RC-01',
                  total: '20',
                  status: 'Awaiting supervisor',
                }
              : undefined,
          },
          proposals: [],
          byLine: true,
          byAmount: true,
          bill: split ? { first: 800000, second: 700000, source: 1500000, lines: [1] } : undefined,
        },
      });
    if (x.op === 'reserve') {
      expect(x).toMatchObject({
        service: 'lodging',
        company: 'ACME',
        total: '1200',
        evidence: 'AG-01',
      });
      reserved = true;
      return r.fulfill({ json: { message: 'Credit reserved for independent review.' } });
    }
    if (x.op === 'creditReview') {
      expect(x).toMatchObject({ reservation: 'credit-1', approve: false, evidence: 'VOID-01' });
      reserved = false;
      return r.fulfill({ json: { message: 'Credit released.' } });
    }
    if (x.op === 'claim') {
      expect(x).toMatchObject({ total: '20', method: 'cash', reference: 'RC-01' });
      cash = true;
      return r.fulfill({ json: { message: 'Request received' } });
    }
    expect(x.op).toBe('line');
    expect(x.lines).toEqual([1]);
    expect(x.token).toBe('VERSION');
    split = true;
    return r.fulfill({ json: { message: 'Split saved.' } });
  });
  const ledger = page.getByRole('region', { name: 'Guest folio' });
  await ledger.getByText('Guest folio · CASE-1').click();
  await ledger.getByText('Select Outlet · 012', { exact: false }).click();
  await ledger.getByText('Split selected lines').click();
  await expect(ledger.getByText('A NGN 8000.00 + B NGN 7000.00', { exact: false })).toBeVisible();
  if (process.env.RECEPTION_SHOTS)
    await ledger.screenshot({
      path: process.env.RECEPTION_SHOTS + '/folio-' + test.info().project.name + '.png',
    });
  await ledger.getByLabel('Company authority or decision reference').fill('AG-01');
  await ledger.getByLabel('Amount to reserve (NGN)').fill('1200');
  await ledger.getByText('Reserve lodging · ACME').click();
  await expect(ledger.getByText('Credit reserved for independent review.')).toBeVisible();
  await expect(ledger.getByText(/Approve ACME/)).toHaveCount(0);
  if (process.env.RECEPTION_SHOTS)
    await ledger.screenshot({
      path: process.env.RECEPTION_SHOTS + '/credit-' + test.info().project.name + '.png',
    });
  await ledger.getByLabel('Company authority or decision reference').fill('VOID-01');
  await ledger.getByText(/Release ACME/).click();
  await expect(ledger.getByText('Credit released.')).toBeVisible();
  await ledger.getByLabel('Unique receipt or payment reference').fill('RC-01');
  await ledger.getByLabel('Amount to apply (NGN)').fill('20');
  await ledger.getByText('Request cash approval').click();
  await expect(ledger.getByText(/Awaiting supervisor/)).toBeVisible();
  await expect(ledger.getByText('Approve cash collection')).toHaveCount(0);
  await ledger.getByText('Close folio').click();
  const change = page.getByRole('region', { name: 'Changes in residence' });
  await change.getByText('Change stay · CASE-1').click();
  await change.getByLabel('Destination room number').fill('204');
  await change.getByText('Preview stay change').click();
  await expect(change.getByText('Record guest acceptance and preview again.')).toBeVisible();
  await change.getByLabel('Guest acceptance reference').fill('ACK-1');
  await expect(change.getByText('102 → 204', { exact: false })).toHaveCount(0);
  await change.getByText('Preview stay change').click();
  await expect(change.getByText('Send for independent approval')).toBeVisible();
  if (process.env.RECEPTION_SHOTS)
    await change.screenshot({
      path: process.env.RECEPTION_SHOTS + '/change-' + test.info().project.name + '.png',
    });
  await change.getByText('Send for independent approval').click();
  await expect(change.getByText('Pending', { exact: true })).toBeVisible();
  await page.goto('/reception');
  const desk = page.getByRole('region', { name: 'Stay documents' });
  await expect(page.getByText('Check admission · CASE-1')).toHaveCount(0);
  await desk.getByText('Stay documents · CASE-1').click();
  await desk.getByText('Issue registration card').click();
  await expect.poll(() => jobs.length).toBe(1);
  expect(jobs[0]).toContain('ORIGINAL');
  await desk.getByText('Stay documents · CASE-1').click();
  await desk.getByLabel('Reprint approval reference').fill('REP-01');
  if (process.env.RECEPTION_SHOTS)
    await desk.screenshot({
      path: process.env.RECEPTION_SHOTS + '/document-' + test.info().project.name + '.png',
    });
  await desk.getByText('Reprint 1 · registration card').click();
  await expect.poll(() => jobs.length).toBe(2);
  expect(jobs[1]).toContain('DUPLICATE');
});
test('downloads a marked thermal checkout copy', async ({ page }) => {
  await fixture(page, 'front_desk');
  const booking = '22222222-2222-4222-8222-222222222222';
  await page.route('**/staff/reception/workspace*', (r) =>
    r.fulfill({
      json: {
        layout: '08',
        property: propertyId,
        operator: 'Tester',
        operatorId: 'fixture-owner',
        properties: [{ id: propertyId, name: 'Ternopil Dew Hotel' }],
        now: '2026-12-30T12:00:00Z',
        today: '2026-12-30',
        manage: true,
        bookings: [],
        selected: {
          id: booking,
          number: '102',
          reference: 'CASE-1',
          state: 'Departed',
          arrival: '2026-12-30',
          departure: '2026-12-31',
        },
      },
    }),
  );

  await page.route('**/staff/reception/checkout-documents/*', (r) => {
    const x = r.request().postDataJSON();
    if (x.op === 'list') return r.fulfill({ json: { options: [{ kind: 'Receipt', serial: 2 }] } });
    expect(x).toEqual({ booking, op: 'issue', kind: 'Receipt', serial: 2, paper: '58mm' });
    return r.fulfill({ json: { pdf: 'JVBERg==' } });
  });
  await page.goto('/reception');
  await page.getByText('Checkout documents · CASE-1').click();
  await page.getByText('58MM').click();
  const download = page.waitForEvent('download');
  await page.getByText('Copy 1 · Receipt PDF').click();
  expect((await download).suggestedFilename()).toMatch(/pdf$/);
});

test('turnover filters by floor, binds the inspection version and submits a safety repair', async ({
  page,
}) => {
  await fixture(page, 'front_desk');
  await page.route('**/staff/hotel-controls', (r) =>
    r.fulfill({ json: [{ id: propertyId, name: 'Ternopil Dew Hotel' }] }),
  );
  const submissions: unknown[] = [];
  const work = [
    {
      room: 'one',
      floor: 'West',
      number: '201',
      version: 4,
      state: 'Cleaned',
      age: 24,
      category: 'Deluxe',
      preparation: 'Shower chair',
      due: '2026-12-30 14:00',
      failed: true,
    },
    {
      room: 'two',
      floor: 'East',
      number: '102',
      version: 7,
      state: 'Assigned',
      age: 74,
      reassigned: true,
      overdue: true,
    },
  ];
  await page.route('**/staff/hotel-controls/' + propertyId, (r) =>
    r.request().method() === 'POST'
      ? (submissions.push(r.request().postDataJSON()),
        r.fulfill({
          json: {
            message:
              r.request().postDataJSON().kind === 'Inspect' ? 'Rework recorded' : 'Repair recorded',
          },
        }))
      : r.fulfill({
          json: {
            today: '2026-12-30',
            day: '2026-12-30',
            currency: 'NGN',
            work,
            rooms: work.map((w) => ({ id: w.room, number: w.number, occupied: false })),
            queue: [],
            evidence: [],
            staff: [],
            periods: [],
            controls: [],
            expenses: [],
            departments: [],
            bookings: [],
            outlets: [],
            choices: {
              severity: ['Minor', 'Major', 'Safety'],
              assignedEngineer: ['Engineer A · ENG01'],
              dutyManager: ['Manager B · MGR01'],
              notifyOutlet: ['Reception · DESK01'],
              inspectionCheckA: ['Pass · Linen', 'Fault · Linen'],
              outcome: ['Released', 'Rework'],
            },
            forms: {
              ReportRepair: {
                title: 'Report fault and block room',
                area: 'Reservations',
                fields:
                  'room severity fault start returnDate returnTime assignedEngineer dutyManager notifyOutlet',
                hint: 'Safety closures take effect today.',
              },
              Inspect: {
                title: 'Inspect room',
                area: 'Reservations',
                fields: 'room outcome version inspectionCheckA',
                hint: 'Confirm inspection',
              },
            },
          },
        }),
  );
  await page.goto('/management/hotel-controls');
  const jobs = page.getByRole('region', { name: 'Turnover queue' });
  await expect(jobs.getByText('Overdue · Reassigned')).toBeVisible({ timeout: 15000 });
  await jobs.getByLabel('Floor').selectOption('West');
  await expect(jobs.getByText('Delivery failed')).toBeVisible();
  await expect(jobs.getByText('Shower chair')).toBeVisible();
  await expect(jobs.getByText('Overdue · Reassigned')).toHaveCount(0);
  await page.locator('.hc-row select').last().selectOption('Inspect');
  await page.locator('select[name=room]').selectOption('one@4');
  await expect(page.locator('select[name=room]')).toHaveValue('one@4');
  if (process.env.RECEPTION_SHOTS)
    await jobs.screenshot({
      path: process.env.RECEPTION_SHOTS + '/turnover-' + test.info().project.name + '.png',
    });
  await page.locator('select[name=outcome]').selectOption('Rework');
  await page.locator('select[name=inspectionCheckA]').selectOption('Fault · Linen');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.getByPlaceholder('Search or choose a reason').click();
  await page.getByRole('option', { name: 'Others', exact: true }).click();
  await page
    .getByPlaceholder('Explain this decision without including private credentials')
    .fill('Replace stained linen');
  if (process.env.RECEPTION_SHOTS)
    await page
      .locator('form')
      .filter({ has: page.locator('select[name=inspectionCheckA]') })
      .screenshot({
        path: process.env.RECEPTION_SHOTS + '/inspection-' + test.info().project.name + '.png',
      });
  await expect(page.locator('form:has(select[name=inspectionCheckA]) :invalid')).toHaveCount(0);
  await page.getByRole('button', { name: 'Inspect room', exact: true }).click();
  await expect(page.getByText('Rework recorded', { exact: true })).toBeVisible();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    kind: 'Inspect',
    reason: 'Replace stained linen',
    fields: { room: 'one', outcome: 'Rework', version: '4', inspectionCheckA: 'Fault · Linen' },
  });
  await page.locator('.hc-row select').last().selectOption('ReportRepair');
  const values = {
    room: 'one',
    severity: 'Safety',
    assignedEngineer: 'Engineer A · ENG01',
    dutyManager: 'Manager B · MGR01',
    notifyOutlet: 'Reception · DESK01',
  };
  for (const [name, value] of Object.entries(values))
    await page.locator('select[name=' + name + ']').selectOption(value);
  const details = {
    start: '2026-12-30',
    returnDate: '2026-12-31',
    returnTime: '14:00',
    fault: 'Water leak near socket',
  };
  for (const [name, value] of Object.entries(details))
    await page.locator('input[name=' + name + ']').fill(value);
  await page.getByPlaceholder('Search or choose a reason').click();
  await page.getByRole('option', { name: 'Others', exact: true }).click();
  await page
    .getByPlaceholder('Explain this decision without including private credentials')
    .fill('Keep room closed pending verification');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  if (process.env.RECEPTION_SHOTS)
    await page
      .locator('form')
      .filter({ has: page.locator('select[name=severity]') })
      .screenshot({
        path: process.env.RECEPTION_SHOTS + '/repair-' + test.info().project.name + '.png',
      });
  const repair = page.locator('form').filter({ has: page.locator('select[name=severity]') });
  await expect(repair.locator('input[name=reason]')).toHaveValue(
    'Keep room closed pending verification',
  );
  await expect(repair.locator(':invalid')).toHaveCount(0);
  const submitRepair = repair.getByRole('button', {
    name: 'Report fault and block room',
    exact: true,
  });
  await submitRepair.click();
  await expect(page.getByText('Repair recorded', { exact: true })).toBeVisible();
  await expect(submitRepair).toBeEnabled();
  await expect.poll(() => submissions.length).toBe(2);
  expect(submissions[1]).toMatchObject({ kind: 'ReportRepair', fields: { ...values, ...details } });
});
