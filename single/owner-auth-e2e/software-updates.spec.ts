import { test, expect } from '@playwright/test';
import { adminFixture, propertyId, staffId } from './administration-fixture';

test('owner can target a mobile pilot, pause offers and review the saved policy', async ({
  page,
}) => {
  await adminFixture(page);
  const writes: Record<string, unknown>[] = [];
  const mobile = {
    devices: [
      {
        id: staffId,
        platform: 'android',
        approval: 'approved',
        version: '1.0.8',
        status: 'printing',
      },
      { id: 'blocked-phone', platform: 'android', approval: 'blocked' },
      { id: 'other-platform', platform: 'ios', approval: 'approved' },
    ],
    history: [] as unknown[],
    releases: [] as unknown[],
    failures: [],
    timeZone: 'Africa/Lagos',
  };
  await page.route('**/api/v1/superadmin/mobile/' + propertyId + '/releases', (r) => {
    if (r.request().method() === 'POST') {
      const v = r.request().postDataJSON();
      writes.push(v);
      mobile.releases = [v];
      mobile.history.unshift({ createdAt: new Date().toISOString(), after: v });
      return r.fulfill({ json: { saved: true } });
    }
    return r.fulfill({ json: mobile });
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/software/mobile');
  await page.getByLabel('Latest version').fill('1.0.9');
  await page
    .getByLabel('Approved update link')
    .fill('https://play.google.com/store/apps/details?id=com.hotelqr.staffnative');
  await page.getByLabel('Offer timing').selectOption('window');
  const save = page.getByRole('button', { name: 'Save mobile policy' });
  await save.click();
  await expect(page.getByText('Select an approved device for this pilot.')).toBeVisible();
  expect(writes).toHaveLength(0);
  await expect(page.getByRole('checkbox', { name: /blocked|other-pl/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /33333333/ }).check();
  await save.click();
  await expect(page.getByText(/Update policy saved/)).toBeVisible();
  expect(writes[0]).toMatchObject({
    platform: 'android',
    minimum: '0.0.0',
    latest: '1.0.9',
    rollout: { devices: [staffId], immediate: false, policy: { enabled: true } },
  });
  await page.getByLabel('Enable optional update offers').uncheck();
  await save.click();
  await expect(page.getByText(/Update policy saved/)).toBeVisible();
  expect(writes[1]).toMatchObject({ rollout: { policy: { enabled: false } } });
  await page.reload();
  await expect(page.getByLabel('Enable optional update offers')).not.toBeChecked();
  await page.getByRole('button', { name: 'Load policy' }).last().click();
  await expect(page.getByLabel('Enable optional update offers')).toBeChecked();
  expect(writes).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('owner can navigate all Windows update views and select an eligible pilot computer', async ({
  page,
}) => {
  await adminFixture(page);
  const versions = ['1.0.0-rc.48.27', '1.0.0-rc.48.26'];
  const standard = '8fa482ab5b4413b12cde05755724205942a796aec8c79f56a3a41abea9ce600a';
  const legacy = 'fcc1fd16950b38f4e955df106bfaf2a32020b61cf4ee3daf7eaf2074efab16d8';
  const setup = 'b2aeab628e2661ca9d221498370d4df469ecc6909c2cfb1d367d32fb2e686976';
  const downloads = 'https://updates.ternopildew.com/downloads/';
  const body = {
    devices: [
      {
        id: staffId,
        name: 'Bar till',
        version: versions[1],
        channel: 'pilot',
        status: 'idle',
        seenAt: new Date().toISOString(),
      },
    ],
    releases: [
      { version: versions[0], sha256: standard },
      { version: versions[0] + '-legacy', sha256: legacy },
      { version: versions[1], sha256: 'a'.repeat(64) },
    ].map((release) => ({
      ...release,
      channel: 'pilot',
      size: 15000000,
      notes: 'Pilot',
      expires: 1900000000,
    })),
    policy: { enabled: true, start: '02:00', end: '05:00', minutes: 30 },
    history: [],
    publisher: 'a'.repeat(64),
    timeZone: 'Africa/Lagos',
    certExpires: '2028-12-17',
  };
  await page.route('**/api/v1/superadmin/pos-updates/' + propertyId, (r) =>
    r.fulfill({ json: body }),
  );
  await page.goto('/software/updates');
  const installers = page.getByRole('region', { name: 'Windows POS installers' });
  await expect(
    installers.getByRole('link', { name: 'Download Standard', exact: true }),
  ).toHaveAttribute('href', downloads + standard + '.exe');
  await expect(
    installers.getByRole('link', { name: 'Download Legacy Auto Setup', exact: true }),
  ).toHaveAttribute('href', downloads + setup + '.exe');
  await page.getByLabel('Signed release').selectOption(versions[0]!);
  await page.getByLabel('Select eligible terminals').check();
  await expect(page.getByLabel('Select eligible terminals')).toBeChecked();
  for (const label of [
    'Release Management',
    'Update Policies',
    'Update History',
    'Certificates & Signing',
    'Software Updates',
  ]) {
    await page.locator('.sw-tabs').getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: label, exact: true }).first()).toBeVisible();
    if (label === 'Release Management') {
      await expect(
        page.getByRole('link', { name: 'Download Legacy update package · 1.0.0-rc.48.27-legacy' }),
      ).toHaveAttribute('href', downloads + legacy + '.exe');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
});

test('Force Update can escalate a waiting till only after confirmation', async ({ page }) => {
  await adminFixture(page);
  const target = '1.0.0-rc.48.95',
    version = '1.0.0-rc.48.94';
  const writes: unknown[] = [];
  await page.route('**/api/v1/superadmin/pos-updates/' + propertyId, (route) => {
    if (route.request().method() === 'POST') {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: { saved: true } });
    }
    return route.fulfill({
      json: {
        devices: [
          {
            id: staffId,
            name: 'Pool Bar',
            version,
            target,
            status: 'waiting',
            channel: 'pilot',
            seenAt: new Date().toISOString(),
          },
        ],
        releases: [target, version].map((v) => ({
          version: v,
          sha256: 'a'.repeat(64),
          size: 15000000,
          expires: 1900000000,
          channel: 'pilot',
          notes: 'Pilot',
        })),
        history: [],
        policy: { enabled: true, rapid: true, start: '02:00', end: '05:00', minutes: 30 },
        publisher: 'a'.repeat(64),
        timeZone: 'Africa/Lagos',
        certExpires: '2028-12-17',
      },
    });
  });
  await page.goto('/software/updates');
  await page.getByLabel('Signed release').selectOption(target);
  await page.getByRole('combobox', { name: 'Install', exact: true }).selectOption('force');
  await expect(page.getByText(/60-second warning/)).toBeVisible();
  await page.getByLabel('Select eligible terminals').check();
  const button = page.getByRole('button', { name: 'Force Update (1)' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await button.click();
  expect(writes).toHaveLength(0);
  page.once('dialog', (dialog) => dialog.accept());
  await button.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({
    action: 'assign',
    devices: [staffId],
    target,
    immediate: true,
    dispatch: true,
    force: true,
  });
});
