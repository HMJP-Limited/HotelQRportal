import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture } from '../owner-auth-e2e/administration-fixture.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';

test('QR Admin saves each dashboard design, handles failed saves and restores it after reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await adminFixture(page);
  let theme = 'slate_operations';
  let fail = true;
  const writes: string[] = [];
  await page.route('**/api/v1/staff/appearance', async (route) => {
    if (route.request().method() === 'PUT') {
      if (fail) {
        fail = false;
        return route.fulfill({ status: 503, json: { error: { message: 'Please retry.' } } });
      }
      theme = route.request().postDataJSON().theme;
      writes.push(theme);
    }
    return route.fulfill({ json: { theme } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    `${process.env.STAFF_DESIGN_OWNER_ORIGIN ?? 'http://127.0.0.1:3403'}/settings/appearance`,
  );
  const editor = page.locator('.owner-appearance');
  await expect(editor.getByRole('radio')).toHaveCount(11);
  await editor.getByRole('radio', { name: /^Command Desk/ }).check();
  expect(writes).toHaveLength(0);
  await editor.getByRole('button', { name: 'Save staff portal theme' }).click();
  await expect(editor.getByRole('alert')).toContainText('Your selection has been kept');
  await expect(editor.getByRole('radio', { name: /^Command Desk/ })).toBeChecked();
  for (const design of STAFF_PORTAL_THEMES.filter((t) => t.family !== 'Original themes')) {
    await editor.getByRole('radio', { name: new RegExp(`^${design.name}`) }).check();
    await editor.getByRole('button', { name: 'Save staff portal theme' }).click();
    await expect(editor.getByText('Staff portal theme saved.', { exact: true })).toBeVisible();
    expect(theme).toBe(design.id);
    await page.reload();
    await expect(editor.getByRole('radio', { name: new RegExp(`^${design.name}`) })).toBeChecked();
    await expect(editor.locator('.owner-theme-active')).toContainText(design.name);
  }
  expect(writes).toHaveLength(9);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    expect(
      (
        await new AxeBuilder({ page })
          .include('.owner-appearance')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
  if (process.env.STAFF_DESIGN_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/hotelqr-dashboard-admin-320.png', fullPage: true });
});
