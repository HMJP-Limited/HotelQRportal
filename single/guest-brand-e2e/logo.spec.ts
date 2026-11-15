import { test, expect } from '@playwright/test';
const designs = [
  'express',
  'boutique',
  'bistro',
  'gallery',
  'garden',
  'spotlight',
  'concierge',
  'market',
  'mosaic',
  'resort',
];
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="80"><rect width="420" height="80" fill="#155e45"/><text x="20" y="54" fill="white" font-size="32">Fixture Hotel</text></svg>';
test.beforeEach(async ({ page }) => {
  await page.request.post('http://127.0.0.1:3311/fixture/menu', { data: {} });
  await page.request.post('http://127.0.0.1:3311/fixture/appearance', { data: {} });
  await page.route('**/api/v1/telemetry/**', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/brand-assets/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: svg }),
  );
});
test('scan landing page has the public hotel identity before a QR scan', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const logo = page.getByRole('img', { name: 'Fixture Hotel & Suites logo', exact: true });
    await expect(logo).toBeVisible();
    await expect(logo).toHaveJSProperty('naturalWidth', 420);
    await expect(page).toHaveTitle('Fixture Hotel & Suites');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  const response = await page.request.get('/brand-manifest');
  expect((await response.json()).name).toBe('Fixture Hotel & Suites');
});
test('all ten menu designs preserve the full hotel logo on phones, tablets and desktops', async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await context.addCookies([
    { name: 'sid', value: 'fixture-session', url: 'http://127.0.0.1:3310' },
  ]);
  for (const design of designs) {
    await context.addCookies([
      { name: 'hotelqr-design-preview', value: design, url: 'http://127.0.0.1:3310' },
    ]);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/menu');
      await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
      const logo = page.getByRole('img', { name: 'Fixture Hotel & Suites logo', exact: true });
      await expect(logo).toBeVisible();
      await expect(logo).toHaveJSProperty('naturalWidth', 420);
      expect(await logo.evaluate((el) => getComputedStyle(el).objectFit)).toBe('contain');
      expect(await logo.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(80);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${design} ${width}`,
      ).toBe(true);
    }
  }
});
test('failed primary logo falls back to a backed dark logo, then hotel identity', async ({
  page,
}) => {
  await page.route('**/api/v1/brand-assets/**/logo/**', (route) => route.abort());
  await page.goto('/');
  const logo = page.getByRole('img', { name: 'Fixture Hotel & Suites logo', exact: true });
  await expect(logo).toHaveAttribute('src', /\/logo_dark\//);
  await expect(logo).toHaveJSProperty('naturalWidth', 420);
  await expect(page.locator('.guest-hotel-logo')).toHaveAttribute('data-backing', 'dark');
  await page.route('**/api/v1/brand-assets/**', (route) => route.abort());
  await page.reload();
  await expect(page.locator('.guest-hotel-logo__fallback')).toHaveText('FHFixture Hotel & Suites');
  await expect(page.locator('.guest-hotel-logo img')).toHaveCount(0);
});

test('a session for another property keeps its own identity', async ({ page, context }) => {
  await context.addCookies([{ name: 'sid', value: 'foreign', url: 'http://127.0.0.1:3310' }]);
  await page.goto('/menu');
  const logo = page.getByRole('img', { name: 'Other Hotel logo', exact: true });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', /44444444-4444-4444-8444-444444444444/);
  await expect(
    page.getByRole('img', { name: 'Fixture Hotel & Suites logo', exact: true }),
  ).toHaveCount(0);
});
