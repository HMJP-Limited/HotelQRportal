import { test, expect } from '@playwright/test';
import { adminFixture, propertyId } from './administration-fixture';
test('Infrastructure limits purge to retired links and supports token rotation and removal', async ({
  page,
}) => {
  await adminFixture(page);
  const zone = 'b'.repeat(32),
    token = 'example-token-0123456789';
  const state = {
    revision: 0,
    configured: false,
    zone: '',
    busy: false,
    urls: Array.from(
      { length: 504 },
      (_, i) => 'https://updates.ternopildew.com/downloads/' + i + '.exe',
    ),
  };
  const calls: string[] = [];
  await page.route('**/api/v1/superadmin/cloudflare/' + propertyId, async (r) => {
    const body = r.request().postDataJSON();
    if (body) {
      calls.push(body.action);
      if (body.action === 'save') {
        expect(body.token).toBe(token);
        Object.assign(state, { configured: true, zone, verified: new Date().toISOString() });
      }
      if (body.action === 'purge') {
        expect(body.confirm).toBe('retired-auto-setup');
        Object.assign(state, {
          last: { at: new Date().toISOString(), accepted: state.urls.length, ok: true },
        });
      }
      if (body.action === 'remove') Object.assign(state, { configured: false, zone: '' });
      state.revision++;
    }
    await r.fulfill({ json: state });
  });
  await page.goto('/infrastructure/cloudflare');
  const purge = page.getByRole('button', { name: 'Purge retired URLs' });
  await expect(purge).toBeDisabled();
  await expect(
    page.getByText('Infrastructure', { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.getByLabel('User API token')).toHaveAttribute('type', 'password');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  if (process.env.CF_SHOT)
    await page.screenshot({
      path: process.env.CF_SHOT + '-' + page.viewportSize()?.width + '.png',
      fullPage: true,
    });
  await page.getByLabel('Zone ID', { exact: true }).fill(zone);
  await page.getByLabel('User API token').fill(token);
  await page.getByRole('button', { name: 'Verify and save' }).click();
  await expect(purge).toBeEnabled();
  await expect(page.getByLabel('User API token')).toHaveValue('');
  await page.getByRole('button', { name: 'Test token' }).click();
  await expect(page.getByText('The saved token is active.')).toBeVisible();
  page.once('dialog', (d) => d.dismiss());
  await purge.click();
  expect(calls).toEqual(['save', 'test']);
  page.once('dialog', (d) => d.accept());
  await purge.click();
  await expect(page.getByText(/504 of 504 URLs accepted/)).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(purge).toBeDisabled();
  expect(calls).toEqual(['save', 'test', 'purge', 'remove']);
});
test('FTP and SFTP share the backup service and old bookmarks redirect', async ({ page }) => {
  await adminFixture(page);
  await page.route('**/api/v1/superadmin/backup-settings/' + propertyId, (r) =>
    r.fulfill({
      json: {
        active: 'local',
        providers: {},
        history: [],
        revision: 1,
        schedule: { enabled: false, time: '02:00', frequency: 'daily', day: 1 },
        zone: 'UTC',
      },
    }),
  );
  await page.goto('/infrastructure/ftp');
  await expect(page.getByRole('button', { name: 'SFTP', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'FTP over TLS' }).click();
  await expect(page.getByRole('button', { name: 'FTP over TLS' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.goto('/software/backups');
  await expect(page).toHaveURL(/infrastructure\/backups/);
  await expect(page.getByText('Windows signing backups', { exact: true })).toBeVisible();
  await page.goto('/software/resources');
  await expect(page).toHaveURL(/infrastructure\/resources/);
});
