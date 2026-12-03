import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Chromium can report one transient network transition when a fresh secure
 * context first reaches the disposable named-domain TLS edge. Retry only the
 * navigation/readiness boundary; assertions and application requests remain
 * fail-fast.
 */
export async function gotoNamedPage(page: Page, url: string, ready?: Locator) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      if (!response || response.status() >= 500) {
        throw new Error(`Named-domain navigation returned ${response?.status() ?? 'no response'}`);
      }
      if (ready) await expect(ready).toBeVisible({ timeout: 10_000 });
      return;
    } catch (reason) {
      lastError = reason;
      if (attempt === 2) throw reason;
      await page.waitForTimeout(250);
    }
  }
  throw lastError;
}

export async function openStaffWorkspace(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
    await menu.click();
  const group = [
    'Outlet Management',
    'Destinations',
    'Dish Library',
    'Outlet Menus',
    'Restaurant setup',
    'Print QR Cards',
  ].includes(name)
    ? 'Management'
    : ['Security', 'Staff team', 'Audit', 'Privacy'].includes(name)
      ? 'Access & accountability'
      : 'Operations';
  const button = page.getByRole('button', { name: group, exact: true });
  const link = page.getByRole('link', { name, exact: true });
  if (!(await link.isVisible()) && (await button.isVisible())) await button.click();
  await link.click();
}
