import { test, expect } from '@playwright/test';
import { fixture, propertyId } from './fixtures.js';
for (const mode of ['portal', 'terminal']) {
  test('Supervisor duty checks and split review · ' + mode, async ({ page }, info) => {
    test.skip(mode === 'terminal' && info.project.name === 'mobile');
    await fixture(page, 'supervisor');
    if (mode === 'terminal')
      await page.addInitScript(() => {
        Object.assign(window, {
          hotelPOS: {
            version: '1.0.0-rc.48.365',
            practice: false,
            read: (k: string) => sessionStorage.getItem(k),
            write: () => true,
            keys: () => [],
            printers: async () => [],
            jobs: async () => [
              { state: 'check output', ref: 'K1', reason: 'Paper', printer: 'Kitchen' },
            ],
            checkPrint: async () => [],
            onHeaderLayout: () => () => {},
            headerLayout: () => null,
            attention: async () => {},
            lock: () => {},
            onLock: () => () => {},
          },
        });
        sessionStorage.setItem(
          'hotelqr.staff.user',
          JSON.stringify({
            id: 'fixture-owner',
            name: 'Fixture Owner',
            roles: [{ propertyId: '11111111-1111-4111-8111-111111111111', role: 'supervisor' }],
          }),
        );
      });
    await page.route('**/staff/sku/properties', (r) => r.fulfill({ json: [] }));
    const now = new Date().toISOString(),
      messages: Record<string, unknown>[] = [];
    await page.route('**/api/v1/staff/hotel-operations/**', (r) => {
      const path = new URL(r.request().url()).pathname;
      if (r.request().method() === 'POST') {
        messages.push(r.request().postDataJSON());
        return r.fulfill({ json: { id: 'review' } });
      }
      if (path.endsWith('/review-matches'))
        return r.fulfill({
          json: {
            items: ['Water'],
            matches: [{ number: 'T2', items: 'Water', kind: 'Exact', placedAt: now }],
          },
        });
      if (path.endsWith('/rounds'))
        return r.fulfill({
          json: {
            now,
            stock: [
              {
                shift: 's',
                site: 'Bar',
                outlet: 'bar',
                staff: 'Operator',
                phase: 'closing',
                recorded: now,
                counter: 'a',
                version: 'c'.repeat(64),
                lines: [{ name: 'Water', expected: 3, quantity: 3 }],
              },
            ],
            log: [],
            checks: ['Safety'],
            shifts: [{ id: 's', startsAt: now, endsAt: now }],
            responders: [{ id: 'm', name: 'Manager', senior: true }],
          },
        });
      if (path.endsWith('/split-review'))
        return r.fulfill({
          json: {
            orders: [
              {
                number: 'T1',
                origin: 'Bar',
                orderedBy: 'Ada',
                placed: now,
                due: 0,
                total: 1000000,
                currency: 'NGN',
                parts: ['Bar', 'Kitchen'].map((outlet, i) => ({
                  outlet,
                  staff: i ? 'Peace' : 'Ada',
                  amount: i ? 400000 : 600000,
                  due: 0,
                  items: [{ qty: 1, name: 'Meal' }],
                })),
              },
            ],
          },
        });
      return r.fulfill({
        json: {
          label: 'Operating shift',
          hotel: { name: 'Test Hotel', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
          now,
          today: now.slice(0, 10),
          day: now.slice(0, 10),
          start: now,
          end: now,
          rights: [],
          queue: [],
          limits: [],
          people: [],
          duty: {
            supervisor: true,
            keeper: false,
            blind: false,
            areas: ['Preparation'],
            scores: [],
            rows: [
              {
                area: 'Preparation',
                ref: 'T1',
                site: 'Bar',
                detail: 'Kitchen',
                action: 'Escalate',
                urgent: true,
              },
            ],
          },
        },
      });
    });
    await page.goto('/hotel-operations?propertyId=' + propertyId);
    const button = (name: string) => page.locator('.ho').getByRole('button', { name, exact: true });
    await button('Inspect split').click();
    const section = page.locator('.sv');
    for (const s of ['10,000', '6,000', '4,000', 'Peace', 'Ada'])
      await expect(section).toContainText(s);
    await button('Report issue').click();
    await expect(section.locator('input[name=order]')).toHaveValue('T1');
    await section.getByRole('button', { name: /T2/ }).click();
    await expect(section.locator('input[name=related]')).toHaveValue('T2');
    await button('Shift checks').click();
    const fill = async () => {
      await section.locator('[name=check]').selectOption('Safety');
      await section.getByLabel('Outcome').selectOption('Fail');
      await section.locator('textarea').fill('Door blocked');
    };
    await fill();
    await button('Open linked case').click();
    expect(messages).toHaveLength(0);
    await section.locator('[name=owner]').selectOption('m');
    await section.locator('[name=due]').fill('2032-01-01T10:00');
    await button('Open linked case').click();
    await expect(section).toContainText('Case opened');
    expect(messages[0]).toMatchObject({
      kind: 'round',
      result: 'Fail',
      owner: 'm',
      check: 'Safety',
    });
    if (mode === 'terminal') {
      await expect(page.locator('.sv-health')).toContainText('Kitchen');
      await button('Close').click();
      await section.locator('[name=check]').selectOption('Safety');
      await section.getByLabel('Outcome').selectOption('Pass');
      await section.locator('textarea').fill('Door checked');
      await button('Record check').click();
      await expect(section).toContainText('check printer output');
      expect(messages).toHaveLength(1);
    }
    await button('Stock witness').click();
    await section.locator('select').first().selectOption('c'.repeat(64));
    await section.getByLabel('Observed Water').fill('3');
    await section.locator('textarea').fill('Physically checked');
    await button('Certify physical count').click();
    await expect(section).toContainText('Evidence recorded');
    expect(messages[1]).toMatchObject({ kind: 'witness', observed: [3] });
    await page.context().setOffline(true);
    await expect(page.locator('.sv-health')).toContainText(/Stale or offline/, { timeout: 10000 });
    await page.context().setOffline(false);
    await expect(page.locator('.sv-health')).toContainText('Dashboard synced', { timeout: 10000 });
  });
}
