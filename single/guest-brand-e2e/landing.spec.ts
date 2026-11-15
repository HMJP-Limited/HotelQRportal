import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { GUEST_DESIGNS } from '../packages/contracts/dist/index.js';
const logo =
  '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="80"><rect width="420" height="80" fill="#155e45"/><text x="20" y="54" fill="white" font-size="32">Fixture Hotel</text></svg>';
async function appearance(
  page: import('@playwright/test').Page,
  settings: Record<string, unknown> = {},
) {
  await page.request.post('http://127.0.0.1:3311/fixture/appearance', { data: settings });
}
test.beforeEach(async ({ page }) => {
  await page.request.post('http://127.0.0.1:3311/fixture/menu', { data: {} });
  await appearance(page);
  await page.route('**/brand-assets/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: logo }),
  );
  await page.route('**/telemetry/**', (route) => route.fulfill({ status: 204 }));
});
test('anonymous landing follows every active design at seven screen sizes', async ({ page }) => {
  test.setTimeout(240000);
  for (const [design, palette] of Object.entries(GUEST_DESIGNS)) {
    await appearance(page, { design, colourMode: 'preset' });
    for (const width of [320, 390, 768, 1024, 1440, 1920, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      await expect(
        page.getByRole('heading', { name: 'Open your menu', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('img', { name: 'Fixture Hotel & Suites logo', exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
        ),
      ).toBe(palette.primaryColor);
      expect(
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),
        ),
      ).toBe(palette.surfaceColor);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${design} ${width}`,
      ).toBe(true);
      if (['express', 'boutique', 'resort'].includes(design) && [390, 1440].includes(width)) {
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
        await page.screenshot({
          path: `/tmp/hotelqr-landing-${design}-${width}.png`,
          scale: 'css',
        });
      }
    }
  }
});
test('hotel palette, density and local session appearance take precedence correctly', async ({
  page,
  context,
}) => {
  await appearance(page, { design: 'bistro', colourMode: 'hotel', density: 'compact' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-guest-design', 'bistro');
  await expect(page.locator('html')).toHaveAttribute('data-guest-density', 'compact');
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    ),
  ).toBe('#155e45');
  await context.addCookies([
    { name: 'sid', value: 'fixture-session', url: 'http://127.0.0.1:3310' },
    { name: 'hotelqr-design-preview', value: 'resort', url: 'http://127.0.0.1:3310' },
  ]);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-guest-design', 'resort');
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    ),
  ).toBe(GUEST_DESIGNS.resort.primaryColor);
});
test('paste-link fallback rejects foreign links and keeps help usable on small screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.getByRole('button', { name: 'I have an ordering link', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Ordering link', exact: true });
  await expect(input).toBeFocused();
  await input.fill('https://other-hotel.invalid/r/ref');
  await page.getByRole('button', { name: 'Continue to menu', exact: true }).click();
  await expect(page.locator('.guest-entry__panel').getByRole('alert')).toContainText(
    'Use an ordering link for this hotel',
  );
  await expect(page).toHaveURL('http://127.0.0.1:3310/');
  await page.getByRole('link', { name: 'Need a hand?', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Can’t find a QR card?', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.route('**/r/fixture-reference', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Reference received</h1>' }),
  );
  await input.fill('/r/fixture-reference');
  await page.getByRole('button', { name: 'Continue to menu', exact: true }).click();
  await expect(page).toHaveURL(/\/r\/fixture-reference$/);
});
test('supported photo scanner handles unreadable cards and closes image resources', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = window as typeof window & {
      BarcodeDetector?: unknown;
      __guestBitmapsClosed?: number;
    };
    state.__guestBitmapsClosed = 0;
    state.BarcodeDetector = class {
      static async getSupportedFormats() {
        return ['qr_code'];
      }
      async detect() {
        return [];
      }
    };
    window.createImageBitmap = async () =>
      ({
        close: () => {
          state.__guestBitmapsClosed = (state.__guestBitmapsClosed ?? 0) + 1;
        },
      }) as ImageBitmap;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Scan your QR card', exact: true })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({
    name: 'qr-card.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fixture-photo'),
  });
  await expect(page.locator('.guest-entry__panel').getByRole('alert')).toContainText(
    'No QR code found',
  );
  expect(
    await page.evaluate(
      () => (window as typeof window & { __guestBitmapsClosed?: number }).__guestBitmapsClosed,
    ),
  ).toBe(1);
  await page.getByRole('button', { name: 'I have an ordering link', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Ordering link', exact: true })).toBeVisible();
});

test('unsupported native barcode formats retain camera instructions and link entry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as typeof window & { BarcodeDetector?: unknown }).BarcodeDetector = class {
      static async getSupportedFormats() {
        return ['ean_13'];
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('Use your phone’s Camera app', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Scan your QR card|Choose a QR card photo/ }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'I have an ordering link', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Ordering link', exact: true })).toBeVisible();
});
