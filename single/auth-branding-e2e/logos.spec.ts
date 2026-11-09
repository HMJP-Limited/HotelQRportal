import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const propertyId = '11111111-1111-4111-8111-111111111111';
const asset = (kind: string) => `/api/v1/brand-assets/${propertyId}/${kind}/${'a'.repeat(64)}.png`;
const themes = [
  'aura',
  'scan',
  'prompt',
  'workspace',
  'slate_access',
  'hospitality_sand',
  'graphite_security',
  'quiet_focus',
  'shift_desk',
  'sage_courtyard',
  'ivory_identity',
  'access_hub',
];
for (const theme of themes)
  test(`${theme}: managed logos throughout authentication`, async ({ page }) => {
    const primary = await readFile('config/hotel/brand-assets/primary-logo.png');
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith('/api/v1/brand-assets/'))
        return route.fulfill({ body: primary, contentType: 'image/png' });
      if (path.endsWith('/auth/branding'))
        return route.fulfill({
          json: {
            hotelName: 'Branded Test Hotel',
            revision: 3,
            authLogoWidth: 400,
            logoUrl: asset('logo'),
            logoDarkUrl: asset('logo_dark'),
            iconUrl: asset('icon'),
            faviconUrl: asset('favicon'),
          },
        });
      if (path.endsWith('/sso/status'))
        return route.fulfill({
          json: {
            enabled: false,
            issuer: null,
            label: 'Company sign-in',
            theme,
            hotelName: 'Ternopil Test Hotel',
            adminOrigin: 'http://localhost:3303',
            badgeEnabled: true,
            passkeyEnabled: true,
          },
        });
      if (path.endsWith('/setup/status'))
        return route.fulfill({
          json: {
            setupAvailable: false,
            setupConfigured: false,
            hotelName: 'Ternopil Test Hotel',
            superAdminOrigin: 'http://localhost:3303',
          },
        });
      if (path.endsWith('/mfa/enroll'))
        return route.fulfill({
          json: {
            secret: 'JBSWY3DPEHPK3PXP',
            provisioningUri: 'otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP&issuer=Test',
          },
        });
      if (path.endsWith('/mfa/confirm'))
        return route.fulfill({
          json: {
            accessToken: 'fixture-only',
            user: {
              id: 'fixture-user',
              name: 'Test Staff',
              email: 'staff@example.test',
              roles: [{ role: 'manager', propertyId }],
            },
            recoveryCodes: Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JK${'ABCDEFGHJK'[i]}2`),
          },
        });
      if (path.endsWith('/login'))
        return route.fulfill({ status: 403, json: { error: { code: 'MFA_ENROLLMENT_REQUIRED' } } });
      return route.fulfill({ json: {} });
    });
    const expected = theme === 'graphite_security' ? asset('logo_dark') : asset('logo');
    async function logo() {
      const image = page.locator('.hotel-logo img').first();
      await expect(image).toHaveAttribute('alt', 'Branded Test Hotel logo');
      await expect(image.locator('..').locator('..')).toHaveText('');
      await expect(page.getByText('Branded Test Hotel', { exact: true })).toHaveCount(0);
      await expect(image).toHaveAttribute('src', expected);
      const bounds = await image.boundingBox();
      const viewport = page.viewportSize()!;
      expect(bounds!.width).toBeGreaterThan(60);
      expect(bounds!.width).toBeLessThanOrEqual(Math.min(400, viewport.width - 160) + 1);
      if (viewport.width >= 1000) expect(bounds!.width).toBeCloseTo(400, 0);
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
        .toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', asset('favicon'));
      await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute(
        'href',
        asset('icon'),
      );
    }
    await page.goto(`/login?theme=${theme}`, { waitUntil: 'commit' });
    await page.locator(`main[data-auth-theme=${theme}]`).waitFor();
    await logo();
    if (!(await page.locator('input[name=email]').isVisible()))
      await page
        .getByRole('button', { name: /^Work email|^Use email and password$|^Email & password$/ })
        .first()
        .click();
    await page.locator('input[name=email]').fill('staff@example.test');
    if (!(await page.locator('input[name=password]').isVisible()))
      await page.locator('form:has(input[name=email]) button[type=submit]').click();
    await page.locator('input[name=password]').fill('Fixture-password-123!');
    await page.locator('form:has(input[name=password]) button[type=submit]').click();
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await logo();
    await page.locator('input[name=mfaCode]').fill('123456');
    await page.getByRole('button', { name: 'Confirm authenticator', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Save your recovery codes', exact: true }),
    ).toBeVisible();
    await logo();
    for (const path of ['/activate', '/setup', '/sso/callback?error=access_denied']) {
      await page.goto(path + (path.includes('?') ? '&' : '?') + 'theme=' + theme, {
        waitUntil: 'commit',
      });
      await page.locator(`main[data-auth-theme=${theme}]`).waitFor();
      await logo();
    }
  });
test('dark surfaces back the primary logo and recover from missing images', async ({ page }) => {
  const primary = await readFile('config/hotel/brand-assets/primary-logo.png');
  let broken = false;
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/v1/brand-assets/'))
      return broken
        ? route.fulfill({ status: 404, body: '' })
        : route.fulfill({ body: primary, contentType: 'image/png' });
    if (path.endsWith('/branding'))
      return route.fulfill({
        json: {
          hotelName: 'Test Hotel',
          revision: 1,
          logoUrl: asset('logo'),
          logoDarkUrl: null,
          iconUrl: null,
          faviconUrl: null,
        },
      });
    if (path.endsWith('/sso/status'))
      return route.fulfill({
        json: {
          enabled: false,
          issuer: null,
          label: 'Company sign-in',
          theme: 'graphite_security',
          hotelName: 'Test Hotel',
          adminOrigin: 'http://localhost:3303',
          badgeEnabled: false,
          passkeyEnabled: false,
        },
      });
    return route.fulfill({
      json: {
        setupAvailable: false,
        setupConfigured: false,
        hotelName: 'Test Hotel',
        superAdminOrigin: 'http://localhost:3303',
      },
    });
  });
  await page.goto('/login');
  await expect(page.locator('.hotel-logo')).toHaveAttribute('data-backing', 'true');
  broken = true;
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('.hotel-logo')).toHaveAttribute('data-image', 'false');
  await expect(page.locator('.hotel-logo')).toHaveText('TH');
  await expect(page.locator('input[name=email]')).toBeVisible();
});
