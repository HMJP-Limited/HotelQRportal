import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture, propertyId } from '../staff-workspaces-e2e/fixtures.js';

const name = 'Ternopil Dew Hotel & Suite';
const asset = (kind: string) => `/api/v1/brand-assets/${propertyId}/${kind}/${'a'.repeat(64)}.png`;
async function setup(page: Page, theme: string, mode = 'all') {
  await fixture(page);
  const primary = await readFile('config/hotel/brand-assets/primary-logo.png');
  const light = await readFile('config/hotel/brand-assets/light-logo.png');
  await page.route('**/api/v1/staff/appearance', (r) => r.fulfill({ json: { theme } }));
  await page.route('**/api/v1/auth/branding', (r) =>
    r.fulfill({
      json: {
        hotelName: name,
        authLogoWidth: 400,
        revision: 4,
        logoUrl: mode === 'missing' ? null : asset('logo'),
        logoDarkUrl: ['missing', 'primary'].includes(mode) ? null : asset('logo_dark'),
        iconUrl: ['missing', 'primary'].includes(mode) ? null : asset('icon'),
        faviconUrl: null,
      },
    }),
  );
  await page.route('**/api/v1/brand-assets/**', (r) =>
    mode === 'broken' || (mode === 'dark-broken' && r.request().url().includes('/logo_dark/'))
      ? r.fulfill({ status: 404 })
      : r.fulfill({
          contentType: 'image/png',
          body: r.request().url().includes('/logo_dark/') ? light : primary,
        }),
  );
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme);
  if (page.viewportSize()!.width <= 900)
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  return page.viewportSize()!.width <= 900
    ? page.getByRole('dialog', { name: 'Staff navigation', exact: true })
    : page.locator('aside.staff-sidebar');
}
for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.name}: hotel branding and usable navigation`, async ({ page }, info) => {
    const nav = await setup(page, theme.id);
    const rail = theme.navigation === 'rail' && page.viewportSize()!.width > 900;
    const image = nav.locator(`.staff-brand__logo--${rail ? 'rail' : 'full'} img`);
    const light = ['slate_operations', 'concierge'].includes(theme.id);
    await expect(image).toHaveAttribute('src', asset(rail ? 'icon' : light ? 'logo' : 'logo_dark'));
    await expect(image).toHaveAttribute('alt', `${name} logo`);
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
    await expect(image).toBeInViewport();
    const brand = nav.locator('.staff-brand');
    await expect(brand).toHaveAccessibleName(`${name} — staff overview`);
    const box = (await brand.boundingBox())!;
    const bounds = (await image.boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(rail ? 32 : 100);
    expect(bounds.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(bounds.height).toBeLessThanOrEqual(rail ? 54 : 66);
    await expect(nav.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await nav.locator('nav').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(nav.getByRole('link', { name: 'Hotel Services', exact: true })).toBeInViewport();
    await expect(
      nav.getByRole('link', { name: 'My account security', exact: true }),
    ).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect((await nav.boundingBox())!.y).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const violations = await new AxeBuilder({ page })
      .include(page.viewportSize()!.width <= 900 ? '.staff-nav-drawer' : 'aside.staff-sidebar')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.violations).toEqual([]);
    await nav.locator('nav').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    if (['desktop', 'phone', 'landscape'].includes(info.project.name))
      await page.screenshot({ path: `/tmp/hotelqr-sidebar-${theme.id}-${info.project.name}.png` });
    await nav.getByRole('button', { name: 'Find a page', exact: true }).click();
    const search = page.getByRole('dialog', { name: 'Search pages', exact: true });
    await expect(search).toBeVisible();
    await search.getByLabel('Find a page').fill('Kitchen');
    await search.getByRole('link', { name: /Kitchen/ }).click();
    await expect(page).toHaveURL(/\/kds$/);
    await expect(search).not.toBeVisible();
    if (page.viewportSize()!.width <= 900)
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(nav.getByRole('link', { name: 'Kitchen', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await brand.click();
    await expect(page).toHaveURL(/\/$/);
  });
for (const mode of ['missing', 'broken', 'primary', 'dark-broken'])
  test(`${mode}: branding fallback stays readable without a generic HQ logo`, async ({ page }) => {
    test.skip(
      ![1440, 390].includes(page.viewportSize()!.width),
      'Desktop and mobile fallback coverage',
    );
    const nav = await setup(page, 'graphite_night', mode);
    if (['missing', 'broken'].includes(mode)) {
      await expect(nav.getByLabel(`${name} identity`, { exact: true }).first()).toBeVisible();
      await expect(nav.locator('.staff-brand__text strong')).toHaveText(name);
      await expect(nav.locator('.staff-brand__text strong')).toBeVisible();
    } else {
      await expect(nav.locator('.staff-brand__logo--full img')).toHaveAttribute(
        'src',
        asset('logo'),
      );
      await expect(nav.locator('.staff-brand__logo--full .hotel-logo')).toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)',
      );
    }
    await expect(nav.getByText('HQ', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  });
