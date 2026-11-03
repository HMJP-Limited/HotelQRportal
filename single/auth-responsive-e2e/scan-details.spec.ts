import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layout, staffFixture } from './helpers.js';

test('Scan masks the PIN and clears it after a separate MFA challenge', async ({ page }, info) => {
  await staffFixture(page, 'scan');
  await page.goto('/login');
  await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'scan');
  const cameraCopy = await page.locator('.scan-capture-copy').boundingBox();
  const cameraButton = await page
    .getByRole('button', { name: 'Scan staff badge', exact: true })
    .boundingBox();
  expect(cameraCopy && cameraButton && cameraCopy.y + cameraCopy.height <= cameraButton.y).toBe(
    true,
  );
  await page.getByLabel('Badge code').fill('hqr_badge_v1_fixture');
  const pin = page.getByLabel('Six-digit staff PIN');
  await pin.fill('123456');
  await expect(pin).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show staff PIN' }).click();
  await expect(pin).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide staff PIN' }).click();
  await page.getByRole('button', { name: 'Start shift' }).click();
  await expect(page.locator('main')).toHaveAttribute('data-screen', 'verify');
  await expect(page.getByRole('navigation', { name: 'Sign-in method' })).toHaveCount(0);
  await expect(page.locator('input[name=pin]')).toHaveCount(0);
  await layout(page, 'Scan separate MFA');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByLabel('Badge code')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveValue('');
  await expect(page.getByLabel('Six-digit staff PIN')).toHaveAttribute('type', 'password');
  if (info.project.name === 'desktop') {
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({ path: '/tmp/scan-redesign-desktop.png', fullPage: true });
  }
  if (info.project.name === 'phone')
    await page.screenshot({ path: '/tmp/scan-redesign-phone.png', fullPage: true });
});

for (const failure of ['unsupported', 'permission', 'missing_api'])
  test(`Scan camera ${failure} keeps manual and USB entry available`, async ({ page }) => {
    await staffFixture(page, 'scan');
    await page.addInitScript((failure) => {
      Object.defineProperty(window, 'BarcodeDetector', {
        configurable: true,
        value:
          failure === 'unsupported'
            ? undefined
            : class {
                async detect() {
                  return [];
                }
              },
      });
      if (failure === 'missing_api')
        Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
      if (failure === 'permission')
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          configurable: true,
          value: async () => {
            throw new DOMException('Denied', 'NotAllowedError');
          },
        });
    }, failure);
    await page.goto('/login');
    await page.getByRole('button', { name: 'Scan staff badge', exact: true }).click();
    await expect(page.locator('.staff-auth-notice')).toContainText('USB scanner');
    await expect(page.locator('.staff-badge-capture')).not.toHaveClass(/is-scanning/);
    await page.getByLabel('Badge code').fill('manual-fixture');
    await page.getByLabel('Six-digit staff PIN').fill('123456');
    await layout(page, `Scan ${failure} fallback`);
  });

test('Scan camera capture releases the stream before PIN verification', async ({ page }) => {
  await staffFixture(page, 'scan');
  await page.goto('/login');
  // Install camera mocks after WebKit has initialized its media interfaces.
  await page.evaluate(() => {
    const state = window as typeof window & { __scanStopped?: boolean };
    Object.defineProperty(window, 'BarcodeDetector', {
      configurable: true,
      value: class {
        async detect() {
          return [{ rawValue: 'hqr_badge_v1_fixture_camera' }];
        }
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [
            {
              stop: () => {
                state.__scanStopped = true;
              },
            },
          ],
        }),
      },
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'srcObject', {
      configurable: true,
      get() {
        return null;
      },
      set() {},
    });
    HTMLVideoElement.prototype.play = async () => {};
  });
  await page.getByRole('button', { name: 'Scan staff badge', exact: true }).click();
  await expect(page.getByLabel('Badge code')).toHaveValue('hqr_badge_v1_fixture_camera');
  await expect(page.locator('.staff-auth-notice')).toHaveText(
    'Badge captured. Enter your six-digit PIN.',
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as typeof window & { __scanStopped?: boolean }).__scanStopped),
    )
    .toBe(true);
  await expect(page.locator('.staff-badge-capture')).not.toHaveClass(/is-scanning/);
});

test('Scan applies its palette to invitation, invalid link, setup and SSO pages', async ({
  page,
}, info) => {
  await staffFixture(page, 'scan');
  for (const path of [
    '/activate#token=fixture',
    '/activate',
    '/setup',
    '/sso/callback?error=access_denied',
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toHaveAttribute('data-auth-theme', 'scan');
    await expect(page.locator('h1')).toBeVisible();
    await layout(page, `Scan ${path}`);
    if (info.project.name === 'desktop')
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
  }
});

test('Scan cancels pending camera access when the sign-in method changes', async ({ page }) => {
  await staffFixture(page, 'scan');
  await page.goto('/login');
  // Install camera mocks after WebKit has initialized its media interfaces.
  await page.evaluate(() => {
    const state = window as typeof window & {
      __scanRequested?: boolean;
      __scanStopped?: boolean;
      __resolveCamera?: () => void;
    };
    Object.defineProperty(window, 'BarcodeDetector', {
      configurable: true,
      value: class {
        async detect() {
          return [];
        }
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          new Promise((resolve) => {
            state.__scanRequested = true;
            state.__resolveCamera = () =>
              resolve({
                getTracks: () => [
                  {
                    stop: () => {
                      state.__scanStopped = true;
                    },
                  },
                ],
              });
          }),
      },
    });
  });
  await page.getByRole('button', { name: 'Scan staff badge', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as typeof window & { __scanRequested?: boolean }).__scanRequested,
      ),
    )
    .toBe(true);
  await page.getByRole('button', { name: 'Email & password', exact: true }).click();
  await expect(page.locator('input[name=password]')).toBeVisible();
  await page.evaluate(() =>
    (window as typeof window & { __resolveCamera?: () => void }).__resolveCamera?.(),
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as typeof window & { __scanStopped?: boolean }).__scanStopped),
    )
    .toBe(true);
  await expect(page.locator('video')).toHaveCount(0);
});
