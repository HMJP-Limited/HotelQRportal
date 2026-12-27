import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { StaffAuthThemeSchema } from '../packages/contracts/src/schemas/staff-auth-theme.js';
import { layout, staffFixture } from './helpers.js';

const themes = StaffAuthThemeSchema.options;
const widths = [
  360, 480, 481, 799, 800, 801, 849, 850, 851, 899, 900, 901, 999, 1000, 1001, 1049, 1050, 1051,
  1099, 1100, 1101, 1599, 1600, 1601, 1920,
];

async function controls(page: Page) {
  const issues = await page.locator('main').evaluate((main) => {
    const result: string[] = [];
    for (const control of main.querySelectorAll<HTMLElement>(
      'button, input:not([type=hidden]):not([type=checkbox]), select, .staff-auth-sso, .staff-activation__primary',
    )) {
      if (!control.getClientRects().length) continue;
      const box = control.getBoundingClientRect();
      if (box.width < 24 || box.height < 24)
        result.push(
          `${control.tagName} ${control.getAttribute('aria-label') ?? control.textContent?.trim()}: target ${box.width}×${box.height}`,
        );
    }
    for (const button of main.querySelectorAll('button')) {
      const children = Array.from(button.children).filter((n) =>
        ['svg', 'SPAN'].includes(n.tagName),
      );
      for (let i = 0; i < children.length; i++)
        for (let j = i + 1; j < children.length; j++) {
          const a = children[i].getBoundingClientRect(),
            b = children[j].getBoundingClientRect();
          if (
            a.width &&
            b.width &&
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
          )
            result.push(`${button.textContent?.trim()}: icon or label overlaps another element`);
        }
    }
    return result;
  });
  expect(issues).toEqual([]);
}

for (const theme of themes) {
  test(`${theme}: intermediate widths preserve the complete sign-in layout`, async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'Intermediate width sweep runs on desktop.');
    test.setTimeout(120_000);
    await staffFixture(page, theme);
    await page.goto('/login');
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await layout(page, `${theme} at ${width}px`);
      await controls(page);
    }
  });

  test(`${theme}: reset, expired links and account errors remain accessible`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await staffFixture(page, theme);
    await page.route('**/api/v1/auth/credentials/inspect', (route) =>
      route.fulfill({
        json: {
          hotelName: 'The Grand Riverside Hotel and Conference Centre',
          name: 'Alexandra Morgan',
          email: 'alexandra.morgan@riverside-hotel.example.test',
          purpose: 'reset',
        },
      }),
    );
    await page.goto('/activate#token=reset-fixture');
    await expect(page.getByRole('heading', { name: 'Choose a new password.' })).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    await layout(page, `${theme} reset`);
    await controls(page);
    expect(await page.locator('main').evaluate((n) => getComputedStyle(n).colorScheme)).toBe(
      theme === 'graphite_security' ? 'dark' : 'light',
    );
    expect(
      await page.evaluate(() =>
        Array.from(document.fonts).some(
          (face) => face.family.includes('Inter Variable') && face.status === 'loaded',
        ),
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.getByLabel('New password', { exact: true }).fill('Fixture-password-123!');
    await page.getByLabel('Confirm password').fill('Other-fixture-password-123!');
    await page.getByRole('button', { name: 'Set password', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Passwords do not match.');
    await layout(page, `${theme} reset validation`);
    await page.getByLabel('Confirm password').fill('Fixture-password-123!');
    await page.getByRole('button', { name: 'Set password', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Password updated.' })).toBeVisible();
    await layout(page, `${theme} reset complete`);
    await page.route('**/api/v1/auth/credentials/inspect', (route) =>
      route.fulfill({
        status: 410,
        json: {
          error: {
            message: 'This secure link has expired. Ask your administrator for a new link.',
          },
        },
      }),
    );
    await page.goto('/activate#token=expired-fixture');
    await expect(page.getByRole('heading', { name: 'Ask for a new secure link.' })).toBeVisible();
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    await layout(page, `${theme} expired link`);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.goto('/sso/callback?error=access_denied');
    await expect(page.getByRole('alert')).toBeVisible();
    await layout(page, `${theme} company error`);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: `/tmp/auth-audit-${theme}-${info.project.name}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });

  test(`${theme}: languages, touch targets and enlarged text preserve sign-in`, async ({
    page,
  }, info) => {
    await staffFixture(page, theme);
    await page.goto('/login');
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    const language = page.locator('main select');
    for (const locale of ['fr', 'ar', 'pcm', 'en']) {
      await language.selectOption(locale);
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await layout(page, `${theme} language ${locale}`);
      await controls(page);
      if (locale === 'ar')
        await page.screenshot({
          path: `/tmp/auth-ar-${theme}-${info.project.name}.png`,
          fullPage: true,
        });
    }
    if (info.project.name === 'desktop') {
      // Browser zoom reduces the CSS viewport; 640×480 represents 200% on 1280×960.
      await page.setViewportSize({ width: 640, height: 480 });
      await layout(page, `${theme} enlarged at 200%`);
      await controls(page);
    }
  });
}

for (const theme of themes) {
  test(`${theme}: recovery surfaces remain accessible`, async ({ page }) => {
    test.skip(
      test.info().project.name !== 'desktop',
      'Core recovery flow is covered at all six sizes.',
    );
    await staffFixture(page, theme);
    await page.goto('/login');
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', theme);
    if (theme === 'access_hub') await page.getByRole('button', { name: /^Email or phone/ }).click();
    if (theme === 'scan')
      await page.getByRole('button', { name: 'Email & password', exact: true }).click();
    if (theme === 'shift_desk')
      await page.getByRole('button', { name: 'Use email and password', exact: true }).click();
    await page.locator('input[name=email]').fill('owner@example.test');
    if (theme === 'prompt' || theme === 'quiet_focus')
      await page.locator('input[name=email]').press('Enter');
    await page.locator('input[name=password]').fill('Fixture-only-password1!');
    await page.locator('input[name=password]').press('Enter');
    await page.locator('input[name=mfaCode]').fill('000000');
    await page.getByRole('button', { name: 'Confirm authenticator', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.locator('input[name=mfaCode]').fill('123456');
    await page.getByRole('button', { name: 'Confirm authenticator', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Save your recovery codes', exact: true }),
    ).toBeVisible();
    await layout(page, `${theme} recovery accessibility`);
    await controls(page);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
  });
}
