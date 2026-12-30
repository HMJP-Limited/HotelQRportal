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
