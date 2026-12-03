import { expect, test } from '@playwright/test';
import { adminFixture } from './administration-fixture.js';

test('owners can review staff timeouts and the proposed operational tools', async ({ page }) => {
  const fixture = await adminFixture(page);
  await page.goto('/access/timeouts');
  await expect(
    page.getByRole('heading', { name: 'Session & Link Timeouts', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.ops-plan__row').filter({ hasText: 'Staff invitation' }),
  ).toContainText('48 hours');
  await expect(
    page.locator('.ops-plan__row').filter({ hasText: 'Idle staff workstation' }),
  ).toContainText('No inactivity limit');
  const mobile = page.getByRole('combobox', { name: 'Access & Audit page' });
  if (await mobile.isVisible()) await mobile.selectOption('access/staff-mcp');
  else
    await page
      .getByRole('navigation', { name: 'Access and audit pages' })
      .getByRole('link', { name: 'Staff Operations MCP' })
      .click();
  await expect(page.getByRole('heading', { name: 'Proposal awaiting approval' })).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Assisted ordering' }).click();
  await expect(page.getByText('search_menu · quote_order · place_assisted_order')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Decisions for the owner' })).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  expect(fixture.writes).toHaveLength(0);
});
