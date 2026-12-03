import { expect, test } from '@playwright/test';

test('confirmation actions stay distinct and usable across guest designs', async ({
  context,
  page,
}) => {
  test.setTimeout(120000);
  const url = 'http://127.0.0.1:3310';
  const id = '99999999-9999-4999-8999-999999999999';
  await context.addCookies([{ name: 'sid', value: 'fixture-session', url }]);
  for (const design of [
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
  ]) {
    await context.addCookies([{ name: 'hotelqr-design-preview', value: design, url }]);
    await page.goto('/orders/' + id);
    await expect(page.locator('html')).toHaveAttribute('data-guest-design', design);
    const receipt = page.getByRole('link', { name: 'View receipt' });
    const menu = page.getByRole('link', { name: 'Back to menu' });
    await expect(receipt).toHaveAttribute('href', '/orders/' + id + '/receipt');
    await expect(menu).toHaveAttribute('href', '/menu');
    const fill = await receipt.evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(menu).not.toHaveCSS('background-color', fill);
    await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCSS(
      'border-top-style',
      'dashed',
    );
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const fits = await page.locator('.confirm-action:visible').evaluateAll((buttons) =>
        buttons.every((button) => {
          const box = button.getBoundingClientRect();
          return box.height >= 44 && box.left >= 0 && box.right <= innerWidth + 1;
        }),
      );
      expect(fits, design + ' at ' + width).toBe(true);
    }
  }
});
