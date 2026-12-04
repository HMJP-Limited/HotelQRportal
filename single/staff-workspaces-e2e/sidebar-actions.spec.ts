import { expect, test } from '@playwright/test';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import { fixture } from './fixtures.js';

for (const design of STAFF_PORTAL_THEMES) {
  test(`${design.name} keeps the service action aligned and navigation reversible`, async ({
    page,
  }, info) => {
    await fixture(page);
    await page.route('**/api/v1/staff/appearance', (route) =>
      route.fulfill({ json: { theme: design.id } }),
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', design.id);
    const service = page.getByRole('link', { name: 'Open service board' });
    await expect(service).toBeVisible();
    const geometry = await service.evaluate((link) => {
      const label = link.querySelector('span')!.getBoundingClientRect();
      const arrow = link.querySelector('svg')!.getBoundingClientRect();
      const bounds = link.getBoundingClientRect();
      return {
        labelInside: label.left > bounds.left && label.right < bounds.right,
        arrowInside: arrow.left > bounds.left && arrow.right < bounds.right,
        aligned: Math.abs(arrow.top + arrow.height / 2 - label.top - label.height / 2) <= 1,
        height: bounds.height,
      };
    });
    expect(geometry).toMatchObject({ labelInside: true, arrowInside: true, aligned: true });
    expect(geometry.height).toBeGreaterThanOrEqual(44);

    const close = page.getByRole('button', { name: 'Collapse sidebar' });
    const open = page.getByRole('button', { name: 'Expand sidebar' });
    const sidebar = page.locator('.staff-sidebar');
    if (info.project.name === 'mobile') {
      await expect(close).toBeHidden();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Staff navigation' });
      await expect(drawer).toBeVisible();
      await drawer.getByRole('link', { name: 'Kitchen', exact: true }).click();
      await expect(page).toHaveURL(/\/kds/);
      await expect(drawer).toBeHidden();
      return;
    }
    await expect(sidebar).toBeVisible();
    const width = (await sidebar.boundingBox())!.width;
    await expect(close).toHaveAttribute('aria-expanded', 'true');
    await close.focus();
    await page.keyboard.press('Enter');
    await expect(open).toBeFocused();
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect(sidebar).toBeHidden();
    await expect(page.locator('.staff-content')).toHaveCSS('margin-inline-start', '0px');
    await expect(page.locator('.staff-topbar')).toHaveCSS('inset-inline-start', '0px');
    await service.click();
    await expect(page).toHaveURL(/\/manager/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(open).toBeVisible();
    await expect(sidebar).toBeHidden();
    await open.click();
    await expect(sidebar).toHaveCSS('width', width + 'px');
    await expect(page.locator('.staff-content')).toHaveCSS('margin-inline-start', width + 'px');
    await expect(close).toHaveAttribute('aria-expanded', 'true');
  });
}

test('a collapsed desktop sidebar still opens as a drawer on a smaller screen', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  for (const size of [
    { width: 1024, height: 768 },
    { width: 360, height: 780 },
  ]) {
    await page.setViewportSize(size);
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeHidden();
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await menu.click();
    const drawer = page.getByRole('dialog', { name: 'Staff navigation' });
    await expect(drawer.getByRole('link', { name: 'Kitchen', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(page.locator('.staff-sidebar')).toBeHidden();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.locator('.staff-sidebar')).toBeVisible();
});
