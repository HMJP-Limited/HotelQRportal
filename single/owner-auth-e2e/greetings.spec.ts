import { greetingTasks } from '../packages/contracts/src/greeting-access.js';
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
    rights: greetingTasks,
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
test('guest audience, consent, delivery filters and manual card exports', async ({
  page,
}, info) => {
  await adminFixture(page);
  const guest = {
    id: staffId,
    name: 'Pat Example',
    status: 'loyalty',
    email: 'pat@example.test',
    memberCode: 'DEMO',
    evidence: 'Reception slip 9',
    grantedAt: '2026-12-09',
  };
  const data = {
    mode: 'preview',
    sender: 'staff@example.test',
    rights: greetingTasks,
    tracking: false,
    zone: 'Africa/Lagos',
    today: '2026-12-01',
    calendar: [{ Christmas: '2026-12-25', Easter: '2027-03-28' }],
    personal: ['Birthday'],
    confirm: [],
    other: ['Custom'],
    christmas,
    staff: [],
    contacts: [] as (typeof guest)[],
    guestLinksReady: true,
    campaigns: [],
    results: [
      { id: 'alpha', status: 'delivered', test: true, createdAt: '2026-12-15', campaignId: 'd1' },
      {
        id: 'beta',
        status: 'deferred',
        test: false,
        createdAt: '2026-12-16',
        campaignId: 'd1',
        recipient: 'p***@example.test',
        userId: staffId,
      },
    ],
  };
  const requests: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/greetings/' + propertyId),
    async (route) => {
      const req = route.request();
      if (req.url().endsWith('/card')) {
        const logo = process.env.TEST_CARD_LOGO
          ? 'data:image/png;base64,' +
            (await import('node:fs')).readFileSync(process.env.TEST_CARD_LOGO).toString('base64')
          : 'data:image/svg+xml,' +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="365" height="110"><text x="182" y="75" fill="white" text-anchor="middle" font-size="62">Hotel</text></svg>',
            );
        return route.fulfill({
          json: { logo, name: 'Ternopil Dew Hotel & Suite', website: 'www.ternopildew.com' },
        });
      }
      if (req.method() === 'GET') return route.fulfill({ json: data });
      requests.push(req.url().split('/').pop()!);
      if (req.url().endsWith('/contacts')) {
        expect(req.postDataJSON().permission).toBe(true);
        data.contacts = [guest];
      }
      return route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto('/notifications/greetings');
  const g = page.locator('.gd');
  await g.getByRole('button', { name: 'Guests', exact: true }).click();
  await g.getByLabel('Guest name').fill(guest.name);
  await g.getByLabel('Email address').fill(guest.email);
  await g.getByLabel('Loyalty member code').fill(guest.memberCode);
  await g.getByLabel('Permission source').fill(guest.evidence);
  await g.getByText('Record permission').click();
  expect(requests).toEqual([]);
  await g.getByLabel(/This guest agreed/).check();
  await g.getByText('Record permission').click();
  await expect(g.getByText(/Pat Example/)).toBeVisible();
  await g.getByText('Compose', { exact: true }).click();
  page.on('dialog', (d) => d.accept());
  await g.getByLabel('Audience').selectOption('loyalty');
  await expect(g.getByLabel('Subject')).toHaveValue(/Merry Christmas from/);
  await expect(g.getByLabel(/Pat Example/)).toBeChecked();
  await expect(g.getByText('Include invited staff')).toHaveCount(0);
  await g.getByText('Delivery', { exact: true }).click();
  await g.getByLabel('Message type').selectOption('recipients');
  await expect(g.getByText('Export CSV (1)')).toBeEnabled();
  await expect(g.getByText('delivered · 1')).toHaveCount(0);
  await g.getByText('Share cards').click();
  await expect(g.getByAltText('Hotel greeting card')).toBeVisible();
  await g.getByLabel('Colour').selectOption('Midnight');
  await g.getByLabel('Card occasion').selectOption('Easter');
  await expect(g.getByLabel('Headline')).toHaveValue('Happy Easter');
  await expect(g.getByAltText('Hotel greeting card')).toBeVisible();
  await g.getByLabel('Colour').selectOption('Evergreen');
  await g.getByLabel('Card occasion').selectOption('Christmas');
  await expect(g.getByAltText('Hotel greeting card')).toBeVisible();
  const download = page.waitForEvent('download');
  await g.getByText('Download PNG').click();
  const saved = await download;
  await saved.saveAs('/tmp/td-card-' + info.project.name + '.png');
  const jpeg = page.waitForEvent('download');
  await g.getByText(/WhatsApp JPEG/).click();
  const photo = await jpeg;
  expect(photo.suggestedFilename()).toMatch(/\.jpg$/);
  await photo.saveAs('/tmp/td-card-' + info.project.name + '.jpg');
  await page.screenshot({ path: '/tmp/td-share-' + info.project.name + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  expect(requests).toEqual(['contacts']);
});
