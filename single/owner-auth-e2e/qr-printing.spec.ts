import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { studioFixture } from './studio-fixture.js';
import { QR_CARD_DESIGNS } from '../packages/contracts/src/schemas/qr-design.js';
test.setTimeout(120000);
async function menu(page: import('@playwright/test').Page) {
  const button = page.getByRole('button', { name: 'Open menu', exact: true });
  if ((await button.count()) && (await button.isVisible())) await button.click();
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  if (
    (await toggle.count()) &&
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) !== 'true'
  )
    await toggle.click();
}
test('QR Code Printing is a top-level admin menu and retains the design bookmark', async ({
  page,
}) => {
  await studioFixture(page);
  await page.goto('/');
  await menu(page);
  const nav = page.getByRole('navigation', { name: 'Hotel Super Admin navigation' });
  await expect(
    nav
      .getByRole('region', { name: 'Quick Access' })
      .getByRole('link', { name: 'QR Code Printing', exact: true }),
  ).toBeVisible();
  await nav.getByRole('link', { name: 'QR Code Printing', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/qr-designs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'QR Code Printing' })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(25);
  await expect(page.getByRole('link', { name: 'Print QR cards', exact: true })).toHaveAttribute(
    'href',
    /staff\.example\.test\/management\/qr-cards/,
  );
});
test('super admin can select and persist every QR design from the printing setup page', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/qr-designs');
  await expect(page.getByRole('heading', { level: 1, name: 'QR Code Printing' })).toBeVisible();
  for (const design of QR_CARD_DESIGNS.slice(1)) {
    await page.getByRole('radio', { name: new RegExp('\\d+\\. ' + design.name) }).check();
    await page.getByRole('button', { name: 'Use selected design' }).click();
    await expect(page.locator('.studio-success')).toContainText('Active QR design saved');
    expect(f.state.design).toBe(design.id);
  }
  await page.reload();
  await expect(page.getByRole('radio', { name: /25\. Silk Residence/ })).toBeChecked();
});
test('failed design saves retain the selection and the printing setup fits narrow screens', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/qr-designs');
  await page.getByRole('radio', { name: /3\. Midnight Brass/ }).check();
  f.failSave(true);
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.getByRole('radio', { name: /3\. Midnight Brass/ })).toBeChecked();
  await expect(page.getByText('Settings could not be saved', { exact: false })).toBeVisible();
  f.failSave(false);
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.locator('.studio-success')).toContainText('Active QR design saved');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
});
