import { expect, test } from '@playwright/test';
import { fixture, outletId } from './fixtures';
import { soundFixture } from '../e2e/support/order-sound';
test('staff chime only rings for new orders in the authorized workspace', async ({ page }) => {
  await fixture(page);
  const sound = await soundFixture(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByRole('button', { name: 'Enable new order sound' }).click();
  await expect.poll(sound.notes).toBe(2);
  const firstAt = Date.now();
  await page.clock.setFixedTime(firstAt);
  await sound.emit('order.new', { id: 'other', outletId: 'another-outlet' });
  await sound.emit('order.new', { id: 'first', outletId });
  await expect.poll(sound.notes).toBe(4);
  // A new order outside the 750 ms burst window should ring. A replay must stay silent.
  await page.clock.setFixedTime(firstAt + 1000);
  await sound.emit('order.new', { id: 'first', outletId });
  await sound.emit('order.new', { id: 'second', outletId });
  await expect.poll(sound.notes).toBe(6);
  await page.getByRole('button', { name: 'Mute new order sound' }).click();
  await expect(page.getByRole('button', { name: 'Enable new order sound' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
test('delivery-only staff do not get new kitchen order sounds', async ({ page }) => {
  await fixture(page, 'runner');
  await page.goto('/runner');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enable new order sound' })).toHaveCount(0);
});
test('bar polling skips the existing queue and only rings once for a newly visible ticket', async ({
  page,
}) => {
  await fixture(page, 'bar');
  const sound = await soundFixture(page);
  const orders = [
    {
      id: 'old-ticket',
      number: '1',
      outletId,
      status: 'placed',
      placedAt: new Date(Date.now() - 3600000).toISOString(),
      items: [],
      events: [],
    },
  ];
  await page.route('**/outlet/*/kds', (r) => r.fulfill({ json: orders }));
  await page.route('**/api/v1/reports/my?**', (r) =>
    r.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route('**/api/v1/reports/inbox', (r) =>
    r.fulfill({ json: { recipients: [], items: [] } }),
  );
  await page.goto('/reports');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByRole('button', { name: 'Enable new order sound' }).click();
  await expect.poll(sound.notes).toBe(2);
  orders.push({ ...orders[0]!, id: 'new-ticket', number: '2', placedAt: new Date().toISOString() });
  const refresh = page.getByRole('button', { name: 'Refresh notifications' });
  await refresh.click();
  await expect.poll(sound.notes).toBe(4);
  await refresh.click();
  await expect(refresh).toBeEnabled();
  expect(await sound.notes()).toBe(4);
});

test('new order sound restores silently after refresh and remembers mute', async ({ page }) => {
  await fixture(page);
  const sound = await soundFixture(page);
  await page.goto('/management/dishes');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await bell.click();
  await page.getByRole('button', { name: 'Enable new order sound' }).click();
  await expect.poll(sound.notes).toBe(2);

  await page.reload();
  await bell.click();
  const mute = page.getByRole('button', { name: 'Mute new order sound' });
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('New order sound enabled', { exact: true })).toBeVisible();
  expect(await sound.notes()).toBe(0);
  await sound.emit('order.new', { id: 'after-refresh', outletId });
  await expect.poll(sound.notes).toBe(2);

  await mute.click();
  await page.reload();
  await bell.click();
  await expect(page.getByRole('button', { name: 'Enable new order sound' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(await sound.notes()).toBe(0);
});
