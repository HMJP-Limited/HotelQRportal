import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';

async function fixture(page: Page) {
  const source = await adminFixture(page);
  let fail = false,
    delay = 0,
    reads = 0;
  const activity = [
    {
      id: 'one',
      action: 'admin.brand.updated',
      actorType: 'staff',
      propertyId,
      createdAt: '2026-11-09T10:00:00Z',
    },
    {
      id: 'two',
      action: 'staff.invitation.created',
      actorType: 'staff',
      propertyId,
      createdAt: '2026-11-09T09:40:00Z',
    },
    {
      id: 'foreign',
      action: 'foreign.secret.event',
      actorType: 'staff',
      propertyId: 'another-property',
      createdAt: '2026-11-09T09:30:00Z',
    },
  ];
  await page.route('**/api/v1/auth/branding', (route) =>
    route.fulfill({
      json: {
        hotelName: source.property.name,
        revision: 0,
        authLogoWidth: 156,
        logoUrl: null,
        logoDarkUrl: null,
        iconUrl: null,
        faviconUrl: null,
      },
    }),
  );
  await page.route('**/api/v1/superadmin/overview', async (route) => {
    reads++;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (fail)
      return route.fulfill({ status: 503, json: { error: { message: 'Service unavailable' } } });
    return route.fulfill({
      json: {
        generatedAt: new Date().toISOString(),
        scope: { mode: 'single_hotel', properties: 1 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [source.property],
        recentOrders: [],
        recentAudit: activity,
      },
    });
  });
  return {
    source,
    activity,
    fail: (value: boolean) => {
      fail = value;
    },
    delay: (value: number) => {
      delay = value;
    },
    reads: () => reads,
  };
}

test('header keeps page context and controls available from phones to desktops', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  await expect(page.getByRole('heading', { name: 'General Settings', exact: true })).toBeVisible();
  const header = page.locator('.owner-header');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(header.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Settings');
    await expect(header.locator('[aria-current="page"]')).toHaveText('General Settings');
    await expect(
      header.getByRole('button', { name: 'Account menu for Super Admin' }),
    ).toBeVisible();
    await expect(
      header.getByRole('button', { name: 'Recent activity', exact: true }),
    ).toBeVisible();
    await expect(header.getByRole('button', { name: 'Refresh page' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const drawerButton = header.getByRole('button', { name: 'Menu', exact: true });
    if (width <= 1000) await expect(drawerButton).toBeVisible();
    else await expect(drawerButton).toBeHidden();
    expect(
      await page
        .getByRole('heading', { level: 1 })
        .evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
    ).toBeLessThanOrEqual(36);
  }
  await page.evaluate(() => {
    const filler = document.createElement('div');
    filler.style.height = '1200px';
    document.querySelector('main')!.append(filler);
    window.scrollTo(0, 600);
  });
  expect(Math.abs((await header.boundingBox())!.y)).toBeLessThanOrEqual(1);
});

test('account dropdown supports dismissal, small screens, account links and sign-out', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  const trigger = page.getByRole('button', { name: 'Account menu for Super Admin' });
  for (const [width, height] of [
    [1440, 900],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Super Admin', exact: true });
    await expect(panel).toContainText('owner@example.test');
    await expect(panel.getByRole('link', { name: 'My account & security' })).toBeFocused();
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  await trigger.click();
  await page
    .getByRole('dialog', { name: 'Super Admin', exact: true })
    .getByRole('link', { name: 'My account & security' })
    .click();
  await expect(page).toHaveURL(/\/access\/security$/);
  await trigger.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(page.getByRole('dialog', { name: 'Super Admin', exact: true })).toBeHidden();
  await trigger.click();
  await page
    .getByRole('dialog', { name: 'Super Admin', exact: true })
    .getByRole('button', { name: 'Sign out', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => sessionStorage.getItem('hotelqr.owner.access'))).toBeNull();
});

test('recent activity uses recorded events for the selected property and links to audit', async ({
  page,
}) => {
  const data = await fixture(page);
  await page.goto('/settings/general');
  const trigger = page.getByRole('button', { name: 'Recent activity', exact: true });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Recent activity', exact: true });
  await expect(panel).toContainText('admin · brand · updated');
  await expect(panel).toContainText('staff · invitation · created');
  await expect(panel).not.toContainText('foreign');
  await panel.getByRole('link', { name: 'View audit history' }).click();
  await expect(page).toHaveURL(/\/access\/audit$/);
  await expect(panel).toBeHidden();
  data.activity.length = 0;
  await page.reload();
  await trigger.click();
  await expect(panel).toContainText('No recorded activity');
  await panel.getByRole('button', { name: 'Close recent activity' }).click();
  await expect(trigger).toBeFocused();
});

test('refresh has pending, failure and retry feedback and respects unsaved forms', async ({
  page,
}) => {
  const data = await fixture(page);
  await page.goto('/settings/general');
  await expect(page.getByRole('heading', { name: 'General Settings', exact: true })).toBeVisible();
  const header = page.locator('.owner-header');
  await page.evaluate(() =>
    window.addEventListener('hotelqr:before-admin-navigation', (event) => event.preventDefault(), {
      once: true,
    }),
  );
  const before = data.reads();
  await header.getByRole('button', { name: 'Refresh page' }).click();
  await expect(header.getByRole('button', { name: 'Refresh page' })).toBeEnabled();
  expect(data.reads()).toBe(before);
  data.delay(200);
  await header.getByRole('button', { name: 'Refresh page' }).click();
  await expect(header.getByRole('button', { name: 'Refreshing page' })).toBeDisabled();
  await expect(header.getByRole('button', { name: 'Refresh page' })).toBeEnabled();
  data.fail(true);
  await header.getByRole('button', { name: 'Refresh page' }).click();
  await expect(header.getByRole('alert')).toContainText('Could not refresh', { timeout: 15000 });
  await expect(page.getByLabel('Property name', { exact: true })).toHaveValue(
    data.source.property.name,
  );
  data.fail(false);
  await header.getByRole('button', { name: 'Refresh page' }).click();
  await expect(header.getByRole('alert')).toBeHidden();
  await expect(header.getByRole('status')).toContainText('Updated');
});

test('header controls and open panels meet accessibility checks', async ({ page }) => {
  await fixture(page);
  await page.goto('/settings/general');
  for (const name of ['Account menu for Super Admin', 'Recent activity']) {
    await page.getByRole('button', { name, exact: true }).click();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: `/tmp/hotelqr-header-${name.startsWith('Account') ? 'account' : 'activity'}-${test.info().project.name}.png`,
    });
    await page.keyboard.press('Escape');
  }
});
