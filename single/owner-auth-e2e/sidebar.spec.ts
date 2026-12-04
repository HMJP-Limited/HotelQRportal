import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture } from './administration-fixture.js';

async function fixture(page: Page) {
  const data = await adminFixture(page);
  data.property.name = 'Ternopil Dew Hotel & Suite';
  const logo = `/api/v1/brand-assets/11111111-1111-4111-8111-111111111111/logo_dark/${'a'.repeat(64)}.png`;
  await page.route('**/api/v1/auth/branding', (route) =>
    route.fulfill({
      json: {
        hotelName: data.property.name,
        revision: 7,
        authLogoWidth: 300,
        logoUrl: null,
        logoDarkUrl: logo,
        iconUrl: null,
        faviconUrl: null,
      },
    }),
  );
  await page.route(`**${logo}`, (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: readFileSync('config/hotel/brand-assets/light-logo.png'),
    }),
  );
}
async function sidebar(page: Page) {
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  if (await page.evaluate(() => window.matchMedia('(max-width: 1000px)').matches)) {
    await expect(toggle).toBeVisible();
    await toggle.click();
    const dialog = page.getByRole('dialog', { name: 'QR Admin menu' });
    await expect(dialog).toBeVisible();
    return dialog;
  }
  const aside = page.getByRole('complementary', { name: 'QR Admin sidebar' });
  await expect(aside).toBeVisible();
  return aside;
}

test('search finds real settings, supports keyboard navigation and browser history', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  const nav = await sidebar(page);
  await nav.getByRole('searchbox', { name: 'Find a page' }).fill('Okta');
  await expect(nav.getByRole('status')).toHaveText('1 page found');
  const sso = nav.getByRole('link', { name: 'Corporate SSO', exact: true });
  await expect(sso).toHaveAttribute('href', '/access/sso');
  await sso.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/access\/sso$/);
  await expect(page.getByRole('heading', { name: 'Corporate SSO', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'General Settings', exact: true })).toBeVisible();
  const back = await sidebar(page);
  await expect(back.getByRole('link', { name: 'General Settings', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await back.getByRole('searchbox').fill('no such workspace');
  await expect(back.getByRole('status')).toContainText('No matching pages');
  await page.keyboard.press('Escape');
  await expect(back.getByRole('searchbox')).toHaveValue('');
  await expect(back).toBeVisible();
});

test('group preferences survive refresh and deep links reveal the active page', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  let nav = await sidebar(page);
  await nav.getByRole('button', { name: 'Payment Settings', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'FIRS eInvoicing', exact: true })).toBeVisible();
  await page.reload();
  nav = await sidebar(page);
  await expect(nav.getByRole('button', { name: 'Payment Settings', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.goto('/access/privacy');
  nav = await sidebar(page);
  await expect(
    nav.getByRole('link', { name: 'Privacy & Data Requests', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    nav.getByRole('link', { name: 'Privacy & Data Requests', exact: true }),
  ).toBeInViewport();
});

test('fixed sidebar keeps identity and account controls available across screen sizes', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fixture(page);
  await page.goto('/settings/general');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1024, 768],
    [1000, 800],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const nav = await sidebar(page);
    await expect(nav.getByRole('img', { name: 'Ternopil Dew Hotel & Suite logo' })).toBeVisible();
    await expect(nav.getByText('QR ADMIN', { exact: true })).toHaveCount(0);
    await expect(nav.getByText('Owner workspace', { exact: true })).toHaveCount(0);
    await expect(nav.getByText('Workspace', { exact: true })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Sign out', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const frame = await nav.boundingBox();
    expect(frame?.y).toBe(0);
    expect(Math.abs(frame!.height - height)).toBeLessThanOrEqual(1);
    for (const name of ['Settings', 'Payment Settings', 'Access & Audit']) {
      const group = nav.getByRole('button', { name, exact: true });
      if ((await group.getAttribute('aria-expanded')) === 'false') await group.click();
    }
    const accountBefore = await nav.locator('.owner-sidebar__account-row').boundingBox();
    await nav
      .getByRole('link', { name: 'Privacy & Data Requests', exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      nav.getByRole('link', { name: 'Privacy & Data Requests', exact: true }),
    ).toBeInViewport();
    expect((await nav.locator('.owner-sidebar__account-row').boundingBox())?.y).toBe(
      accountBefore?.y,
    );
    const dialog = page.getByRole('dialog', { name: 'QR Admin menu' });
    if (width <= 1000) {
      await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
      await nav.getByRole('button', { name: 'Close menu', exact: true }).click();
      await expect(dialog).not.toBeVisible();
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
      await page.keyboard.press('Control+k');
      await expect(dialog.getByRole('searchbox')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      expect(await page.locator('body').evaluate((body) => body.style.overflow)).not.toBe('hidden');
    } else {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      expect((await nav.boundingBox())?.y).toBe(0);
      await page.keyboard.press('Control+k');
      await expect(nav.getByRole('searchbox')).toBeFocused();
      await page.evaluate(() => window.scrollTo(0, 0));
    }
  }
});

test('sidebar is accessible, traps mobile focus and handles backdrop dismissal', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  const nav = await sidebar(page);
  await nav.getByRole('button', { name: 'Access & Audit', exact: true }).click();
  const violations = (
    await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  ).violations;
  expect(violations).toEqual([]);
  await page.screenshot({
    path: `/tmp/hotelqr-sidebar-${test.info().project.name}.png`,
    fullPage: false,
  });
  if (test.info().project.name === 'mobile') {
    const close = nav.getByRole('button', { name: 'Close menu', exact: true });
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(nav.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    const bounds = await nav.boundingBox();
    await page.mouse.click(bounds!.width + 5, 80);
    await expect(nav).not.toBeVisible();
  }
});

test('navigation respects an unsaved form and account sign-out clears the session', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/general');
  const nav = await sidebar(page);
  await page.evaluate(() => {
    window.addEventListener('hotelqr:before-admin-navigation', (event) => event.preventDefault(), {
      once: true,
    });
  });
  await nav.getByRole('link', { name: 'Currency Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/general$/);
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Currency Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/currencies$/);
  const account = await sidebar(page);
  await account.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => sessionStorage.getItem('hotelqr.owner.access'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('hotelqr.owner.user'))).toBeNull();
});

test('desktop collapse survives navigation and reload, with independent mobile navigation', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/settings/general');
  const hide = page.getByRole('button', { name: 'Collapse sidebar' });
  const show = page.getByRole('button', { name: 'Expand sidebar' });
  const nav = page.locator('#owner-desktop-sidebar');
  const main = page.getByRole('main');
  const originalWidth = (await nav.boundingBox())!.width;
  await hide.focus();
  await page.keyboard.press('Enter');
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await expect(nav).toBeHidden();
  await expect(main).toHaveCSS('margin-inline-start', '0px');
  await page.getByRole('link', { name: 'Command overview', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(show).toBeVisible();
  await expect(nav).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(show).toBeHidden();
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await menu.click();
  const drawer = page.getByRole('dialog', { name: 'QR Admin menu' });
  await expect(drawer.getByRole('searchbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(show).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(nav.getByRole('searchbox')).toBeFocused();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(main).toHaveCSS('margin-inline-start', originalWidth + 'px');
  await hide.click();
  await show.click();
  await page.reload();
  await expect(nav).toBeVisible();
});
