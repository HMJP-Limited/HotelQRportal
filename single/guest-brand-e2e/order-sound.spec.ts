import { expect, test } from '@playwright/test';
import { soundFixture } from '../e2e/support/order-sound';
const orderId = '99999999-9999-4999-8999-999999999999';
test('the guest hears each new status for their order once and can mute it', async ({
  page,
  context,
}) => {
  await page.route('**/api/v1/telemetry/**', (route) => route.fulfill({ status: 204 }));
  const sound = await soundFixture(page);
  await context.addCookies([
    { name: 'sid', value: 'fixture-session', url: 'http://127.0.0.1:3310' },
  ]);
  await page.goto('/orders/' + orderId);
  await page.getByRole('button', { name: 'Enable order sounds' }).click();
  await expect.poll(sound.notes).toBe(2);
  await sound.emit('order.status', { orderId: 'another-order', status: 'ready', revision: 2 });
  await sound.emit('order.status', { orderId, status: 'preparing', revision: 2 });
  await expect.poll(sound.notes).toBe(4);
  await sound.emit('order.status', { orderId, status: 'preparing', revision: 2 });
  await sound.emit('order.status', { orderId, status: 'preparing', revision: 3 });
  await expect(page.locator('.live-tracker')).toHaveAttribute('data-revision', '3');
  expect(await sound.notes()).toBe(4);
  await page.getByRole('button', { name: 'Mute order sounds' }).click();
  await sound.emit('order.status', { orderId, status: 'ready', revision: 4 });
  await expect(page.locator('.live-tracker')).toHaveAttribute('data-revision', '4');
  expect(await sound.notes()).toBe(4);
  await page.getByRole('button', { name: 'Enable order sounds' }).click();
  await expect.poll(sound.notes).toBe(6);
  await page.route('**/guest-api/orders/' + orderId, (route) =>
    route.fulfill({
      json: { order: { id: orderId, revision: 5 }, status: 'delivered', etaSeconds: 0 },
    }),
  );
  await page.getByRole('link', { name: 'Back to menu' }).click();
  await expect(page.getByRole('link', { name: 'Order status updated · Delivered' })).toBeVisible();
  await expect.poll(sound.notes).toBe(8);
});
