import { test, expect } from '@playwright/test';
import { adminFixture, propertyId, staffId } from './administration-fixture.js';
import christmas from '../apps/api/assets/greetings/christmas.json';
test('owner greetings calendar, review, permissions and draft only', async ({ page }, info) => {
  await adminFixture(page);
  const calls: string[] = [];
  const data = {
    mode: 'preview',
    sender: 'staff@example.test',
    reviewer: 'review@example.test',
    tracking: false,
    zone: 'Africa/Lagos',
    today: '2026-12-28',
    calendar: [
      {
        'New Year': '2026-01-01',
        Christmas: '2026-12-25',
        Easter: '2026-04-05',
        'Workers’ Day': '2026-05-01',
        'Democracy Day': '2026-06-12',
        'Independence Day': '2026-10-01',
      },
      {
        'New Year': '2027-01-01',
        Christmas: '2027-12-25',
        Easter: '2027-03-28',
        'Workers’ Day': '2027-05-01',
        'Democracy Day': '2027-06-12',
        'Independence Day': '2027-10-01',
      },
    ],
    personal: ['Birthday', 'Work anniversary'],
    confirm: ['Ramadan', 'Eid al-Fitr', 'Eid al-Adha', 'Eid-el-Maulud'],
    other: ['Staff recognition', 'Custom'],
    christmas,
    staff: [
      {
        id: staffId,
        name: 'Ada Example',
        status: 'active',
        email: 'ada@example.test',
        prefs: {
          preferred: 'Ada',
          birthday: '01-04',
          start: '2024-09-12',
          birthdayOptIn: true,
          anniversaryOptIn: false,
          optOut: false,
          revision: 1,
        },
        upcoming: [{ kind: 'Birthday', date: '2027-01-04' }],
      },
    ],
    campaigns: [] as unknown[],
    results: [],
  };
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/greetings/' + propertyId),
    async (route) => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({ json: data });
      const path = new URL(req.url()).pathname.replace(/\/$/, '').split('/').pop()!;
      calls.push(path);
      if (path === 'preview') return route.fulfill({ json: { html: '<p>Preview for Ada</p>' } });
      if (path === 'campaigns')
        data.campaigns.push({
          id: 'sample',
          content: req.postDataJSON(),
          status: 'draft',
          audience: [{ id: staffId, status: 'active' }],
        });
      return route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto('/notifications/greetings');
  const g = page.locator('.gd');
  await expect(g.getByText(/Ada Example · Birthday/)).toBeVisible();
  const fit = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  await fit();
  await page.screenshot({ path: '/tmp/td-calendar-' + info.project.name + '.png', fullPage: true });
  await g.getByRole('button', { name: 'Eid al-Fitr' }).click();
  await expect(g.getByText(/verified the local/)).toBeVisible();
  await g.getByLabel('Occasion').selectOption('Christmas');
  await expect(g.getByLabel('Subject')).toHaveValue(christmas.subject);
  await g.getByText('Preview email').click();
  await expect(g.frameLocator('iframe').getByText('Preview for Ada')).toBeVisible();
  await fit();
  await g.getByText('Save new draft').click();
  await expect(g.getByText('Send test')).toBeDisabled();
  await g.getByRole('button', { name: 'Staff', exact: true }).click();
  await g.getByText('Ada Example').click();
  await expect(g.getByLabel('Birthday permission')).toBeChecked();
  await fit();
  await page.screenshot({ path: '/tmp/td-profile-' + info.project.name + '.png', fullPage: true });
  await g.getByText('Save preferences').click();
  await expect(g.getByText(/Select an employee/)).toBeVisible();
  expect(calls).toEqual(['preview', 'campaigns', staffId]);
});
