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
