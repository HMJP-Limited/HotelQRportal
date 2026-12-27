import { test, expect } from '@playwright/test';

const credentials = { email: 'owner@example.test', password: 'Fixture-only-password1!' };
const secret = 'JBSWY3DPEHPK3PXP';
const user = {
  id: 'fixture-owner',
  email: credentials.email,
  name: 'Fixture Owner',
  roles: [{ role: 'group_admin', propertyId: 'fixture-hotel' }],
};

for (const enrollment of [true, false]) {
  test(
    enrollment
      ? 'QR enrollment, retry and recovery codes'
      : 'existing authenticator challenge and back navigation',
    async ({ page }) => {
      const submissions: Record<string, string>[] = [];
      let attempts = 0;
      await page.route('**/api/**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        let status = 200;
        let body: unknown;
        if (path.endsWith('/auth/branding')) {
          body = {
            hotelName: 'Fixture Hotel',
            revision: 0,
            logoUrl: null,
            logoDarkUrl: null,
            iconUrl: null,
            faviconUrl: null,
          };
        } else if (path.endsWith('/setup/status')) {
          body = { setupAvailable: false, setupConfigured: true, hotelName: 'Fixture Hotel' };
        } else if (path.endsWith('/mfa/enroll')) {
          expect(route.request().postDataJSON()).toEqual(credentials);
          body = {
            secret,
            provisioningUri: `otpauth://totp/HotelQR:owner?secret=${secret}&issuer=HotelQR`,
          };
        } else if (path.endsWith('/login') || path.endsWith('/mfa/confirm')) {
          const payload = route.request().postDataJSON();
          submissions.push(payload);
          expect(payload.email).toBe(credentials.email);
          expect(payload.password).toBe(credentials.password);
          if (submissions.length === 1) {
            status = 401;
            body = { error: { code: enrollment ? 'MFA_ENROLLMENT_REQUIRED' : 'MFA_REQUIRED' } };
          } else if (++attempts === 1) {
            status = 401;
            body = {
              error: {
                code: enrollment ? 'INVALID_MFA' : 'MFA_REQUIRED',
                message: 'Code is invalid',
              },
            };
          } else {
            body = {
              accessToken: 'fixture-token',
              user,
              recoveryCodes: ['fixture-code-1', 'fixture-code-2'],
            };
          }
        } else if (path.endsWith('/reports/inbox')) {
          body = { items: [], unread: 0, recipients: [] };
        } else if (path.endsWith('/superadmin/overview')) {
          body = {
            generatedAt: new Date().toISOString(),
            scope: { mode: 'single_hotel', properties: 0 },
            navigation: { staffPortalOrigin: 'https://staff.example.test' },
            metrics: {
              activeOrders: 0,
              atRiskOrders: 0,
              completedOrders24h: 0,
              revenue24h: [],
              openServiceRequests: 0,
              activeStaff: 1,
              pendingManagerActions: 0,
              openBusinessDays: 0,
              failedPrintJobs: 0,
              blockedInvoices: 0,
            },
            properties: [],
            recentOrders: [],
            recentAudit: [],
          };
        } else {
          if (path.endsWith('/auth/session/clock'))
            return route.fulfill({
              json: {
                familyId: 'owner-session',
                idleUntil: Date.now() + 900000,
                expiresAt: Date.now() + 3600000,
              },
            });
          throw new Error(`Unexpected fixture API request: ${path}`);
        }
        await route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });
      });
      await page.goto('/login');
      await page.getByLabel('Owner email').fill(credentials.email);
      await page.locator('input[name=password]').fill(credentials.password);
      await page.getByRole('button', { name: 'Continue securely' }).click();
      await expect(
        page.getByRole('heading', {
          name: enrollment ? 'Set up your authenticator' : 'Verify your identity',
        }),
      ).toBeVisible();
      await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
      if (enrollment) {
        const qr = page.getByRole('img', {
          name: 'Scan to add your HotelQR account to your authenticator',
        });
        await expect(qr).toBeVisible();
        await expect(qr).toHaveAttribute('src', /^data:image\/png;base64,/);
        expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(256);
        await expect(page.locator('code')).toBeHidden();
        await page.getByText('Can’t scan? Enter the setup key manually').click();
        await expect(page.locator('code')).toHaveText(secret);
      }
      const code = page.locator('input[name=mfaCode]');
      await code.fill('000000');
      await page
        .getByRole('button', { name: enrollment ? 'Confirm authenticator' : 'Verify and sign in' })
        .click();
      await expect(page.getByRole('alert')).toHaveText('Code is invalid');
      await expect(page.locator('input[name=email], input[name=password]')).toHaveCount(0);
      if (!enrollment) {
        await page.getByRole('button', { name: 'Back to sign in' }).click();
        await expect(page.locator('input[name=password]')).toHaveValue('');
        await expect(page.locator('input[name=mfaCode]')).toHaveCount(0);
        expect(
          await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
        ).not.toContain(credentials.password);
        return;
      }
      await code.fill('123456');
      await page.getByRole('button', { name: 'Confirm authenticator' }).click();
      await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
      await expect(page.locator('input')).toHaveCount(0);
      await expect(page.getByRole('img')).toHaveCount(0);
      expect(submissions.at(-1)).toEqual({ ...credentials, code: '123456' });
      expect(
        await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
      ).not.toContain(credentials.password);
      await page.getByRole('button', { name: 'I have stored these safely' }).click();
      await expect(page.locator('.owner-shell')).toBeVisible();
      await expect(page).toHaveURL(new URL('/', page.url()).href);
    },
  );
}
