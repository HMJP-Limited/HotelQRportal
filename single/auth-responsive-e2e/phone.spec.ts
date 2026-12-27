import { expect, test } from '@playwright/test';
import { layout, staffFixture } from './helpers.js';

for (const [theme, phone] of [
  ['prompt', '0801 234 5678'],
  ['quiet_focus', '+234 801 234 5678'],
]) {
  test(`${theme}: phone entry advances locally and keeps verification separate`, async ({
    page,
  }) => {
    await staffFixture(page, theme);
    const submitted: string[] = [];
    await page.route('**/api/v1/auth/login', (route) => {
      submitted.push(route.request().postDataJSON().email);
      return route.fulfill({ status: 401, json: { error: { code: 'MFA_REQUIRED' } } });
    });
    await page.goto('/login');
    const input = page.locator('input[name=email]');
    await input.fill(phone);
    await input.press('Enter');
    const password = page.locator('input[name=password]');
    await expect(password).toBeFocused();
    await expect(page.locator('.auth-account-summary')).toHaveText(phone);
    expect(submitted).toEqual([]);
    await layout(page, theme + ' phone sign-in');
    await password.fill('Example-password1!');
    await password.press('Enter');
    await expect(page.locator('input[name=mfaCode]')).toBeVisible();
    await expect(page.locator('input[name=email],input[name=password]')).toHaveCount(0);
    expect(submitted).toEqual([phone]);
  });
}
