import { expect, test, type Page } from '@playwright/test';
import { fixture, outletId } from './fixtures';
import { soundFixture } from '../e2e/support/order-sound';

// The socket only signals a change. The authenticated inbox determines which
// arrivals are visible to staff and eligible to ring.
async function scopedInbox(page: Page) {
  const sound = await soundFixture(page);
  const path = '**/api/v1/staff/mobile/inbox/incoming/*';
  const tickets = new Map<string, object>();
  await page.route(path, (route) => route.fulfill({ json: [...tickets.values()] }));
  return {
    ...sound,
    async arrive(id: string) {
      const now = new Date().toISOString();
      tickets.set(id, {
        id,
        number: id,
        outletId,
        placedAt: now,
        arrivedAt: now,
        seen: false,
        items: [],
        table: null,
        room: null,
      });
      const response = page.waitForResponse(path);
      await sound.emit('orders.incoming', {});
      await response;
    },
  };
}

test('staff chime only rings for new orders in the authorized workspace', async ({ page }) => {
  await fixture(page);
  const sound = await scopedInbox(page);
  await page.goto('/management/dishes');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByRole('button', { name: 'Enable new order sound' }).click();
  await expect.poll(sound.tones).toBe(1);
  const firstAt = Date.now();
  await page.clock.setFixedTime(firstAt);
  await sound.emit('order.new', { id: 'other', outletId: 'another-outlet' });
  await sound.emit('orders.incoming', {});
  await expect(page.getByRole('button', { name: 'Incoming orders · All clear' })).toBeVisible();
  expect(await sound.tones()).toBe(1);
  await sound.arrive('first');
  await expect.poll(sound.tones).toBe(2);
  // A new order outside the 750 ms burst window should ring. A replay must stay silent.
  await page.clock.setFixedTime(firstAt + 1000);
  await sound.arrive('first');
  await sound.arrive('second');
  await expect.poll(sound.tones).toBe(3);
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
  await expect.poll(sound.tones).toBe(1);
  orders.push({ ...orders[0]!, id: 'new-ticket', number: '2', placedAt: new Date().toISOString() });
  const refresh = page.getByRole('button', { name: 'Refresh notifications' });
  await refresh.click();
  await expect.poll(sound.tones).toBe(2);
  await refresh.click();
  await expect(refresh).toBeEnabled();
  expect(await sound.tones()).toBe(2);
});

test('new order sound restores silently after refresh and remembers mute', async ({ page }) => {
  await fixture(page);
  const sound = await scopedInbox(page);
  await page.goto('/management/dishes');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await bell.click();
  await page.getByRole('button', { name: 'Enable new order sound' }).click();
  await expect.poll(sound.tones).toBe(1);

  await page.reload();
  await bell.click();
  const mute = page.getByRole('button', { name: 'Mute new order sound' });
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('New order sound enabled', { exact: true })).toBeVisible();
  expect(await sound.tones()).toBe(0);
  await sound.arrive('after-refresh');
  await expect.poll(sound.tones).toBe(1);

  await mute.click();
  await page.reload();
  await bell.click();
  await expect(page.getByRole('button', { name: 'Enable new order sound' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(await sound.tones()).toBe(0);
});
