import { expect, type Page } from '@playwright/test';

export async function checkActionLayout(page: Page, docked: boolean) {
  const slot = page.locator('.guest-action-slot');
  if (!docked) {
    await expect(slot).toBeHidden();
    return;
  }
  await expect(slot).toBeVisible();
  expect(
    await page.locator('.guest-action-scroll').evaluate((scroll) => {
      const bottom = scroll.nextElementSibling!.getBoundingClientRect();
      return (
        scroll.getBoundingClientRect().bottom <= bottom.top + 1 && bottom.bottom <= innerHeight + 1
      );
    }),
  ).toBe(true);
  const submit = slot.locator('button[type="submit"]');
  if (await submit.count()) {
    expect(
      await submit.evaluate((el: HTMLButtonElement) => el.form?.matches('.commerce-form')),
    ).toBe(true);
  }
  const toggle = slot.getByRole('button', { expanded: true });
  await toggle.click();
  await expect(slot.locator('.guest-action-controls')).toBeHidden();
  await slot.getByRole('button', { expanded: false }).click();
  await expect(slot.locator('.guest-action-controls')).toBeVisible();
}
