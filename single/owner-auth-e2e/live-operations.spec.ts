import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { adminFixture, propertyId } from './administration-fixture.js';
const outletId = '22222222-2222-4222-8222-222222222222';
async function fixture(page: Page, empty = false, initialFailure = false) {
  const source = await adminFixture(page);
  let fail = initialFailure,
    mutationFail = false,
    paused = false,
    reason = '',
    reads = 0,
    delay = 0;
  const changes: Array<{ method: string; body: unknown }> = [];
  const now = new Date('2026-11-09T12:00:00Z');
  const order = (i: number, older = false) => ({
    id: `order-${i}`,
    number: `HQ-${String(i + 1).padStart(3, '0')}`,
    outletId,
    status: i === 0 ? 'ready' : 'preparing',
    placedAt: new Date(now.getTime() - (older ? 3 * 86400000 : (20 + i) * 60000)).toISOString(),
    releaseAt: null,
    scheduledFor: null,
    acceptedAt: '2026-11-09T11:42:00Z',
    readyAt: i === 0 ? '2026-11-09T11:57:00Z' : null,
    outAt: null,
    totalMinor: 234567,
    currency: 'NGN',
    paymentMethod: 'card',
    room: { number: '204' },
    table: null,
    outlet: { id: outletId, nameI18n: { en: 'Palm Court' }, leadTimeMinutes: 15 },
    items: [
      {
        id: 'item',
        quantity: 2,
        status: 'ready',
        unitPriceMinor: 117283,
        linePriceMinor: 234567,
        name: 'Grilled chicken',
        notes: 'No pepper, please',
      },
    ],
    itemCount: 1,
    notes: 'Please knock on arrival',
    ageSeconds: 1200 + i * 60,
    targetSeconds: 900,
    sla: 'breached',
  });
  await page.route('**/api/v1/superadmin/operations?**', async (route) => {
    reads++;
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (fail)
      return route.fulfill({ status: 503, json: { error: { message: 'Live board unavailable' } } });
    const url = new URL(route.request().url());
    const window = url.searchParams.get('window') ?? 'current',
      status = url.searchParams.get('status') ?? 'all',
      search = url.searchParams.get('search') ?? '',
      selectedOutlet = url.searchParams.get('outletId');
    let orders = empty
      ? []
      : Array.from({ length: window === 'older' ? 3 : 23 }, (_, i) => order(i, window === 'older'));
    if (status !== 'all') orders = orders.filter((o) => o.status === status);
    if (search)
      orders = orders.filter((o) =>
        `${o.number} ${o.room.number}`.toLowerCase().includes(search.toLowerCase()),
      );
    if (selectedOutlet && selectedOutlet !== outletId) orders = [];
    const pageCount = Math.max(1, Math.ceil(orders.length / 20)),
      currentPage = Math.min(Number(url.searchParams.get('page') ?? 1), pageCount);
    return route.fulfill({
      json: {
        generatedAt: now.toISOString(),
        propertyId,
        propertyName: source.property.name,
        summary: {
          current: empty ? 0 : 23,
          older: empty ? 0 : 3,
          ready: empty ? 0 : 1,
          attention: empty ? 0 : 23,
          breached: empty ? 0 : 23,
          pendingApprovals: 2,
          openRequests: 4,
        },
        outlets: [
          {
            id: outletId,
            nameI18n: { en: 'Palm Court' },
            type: 'restaurant',
            status: 'active',
            accepting: !paused,
            pausedReason: reason || null,
            leadTimeMinutes: 15,
            current: empty ? 0 : 23,
            older: empty ? 0 : 3,
          },
          {
            id: '55555555-5555-4555-8555-555555555555',
            nameI18n: { en: 'Pool Bar' },
            type: 'pool_bar',
            status: 'active',
            accepting: true,
            pausedReason: null,
            leadTimeMinutes: 10,
            current: 0,
            older: 0,
          },
        ],
        orders: orders.slice((currentPage - 1) * 20, currentPage * 20),
        total: orders.length,
        page: currentPage,
        pageSize: 20,
        pageCount,
        filters: Object.fromEntries(url.searchParams),
      },
    });
  });
  await page.route(`**/api/v1/staff/outlet/${outletId}/pause`, async (route) => {
    if (mutationFail)
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Outlet update unavailable' } },
      });
    const method = route.request().method(),
      body = method === 'POST' ? route.request().postDataJSON() : null;
    changes.push({ method, body });
    paused = method === 'POST';
    reason = paused ? body.reason : '';
    return route.fulfill({ json: { outletId, paused } });
  });
  return {
    changes,
    fail: (v: boolean) => {
      fail = v;
    },
    mutationFail: (v: boolean) => {
      mutationFail = v;
    },
    delay: (v: number) => {
      delay = v;
    },
    reads: () => reads,
  };
}

test('service board uses the owner API and separates older work with working filters and pagination', async ({
  page,
}) => {
  const badRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/manager/')) badRequests.push(r.url());
  });
  await fixture(page);
  await page.goto('/operations');
  await expect(page.getByRole('heading', { name: 'Live operations', exact: true })).toBeVisible();
  await expect(page.locator('.ops-kpi').first()).toContainText('23');
  await expect(page.locator('.ops-order-list > li')).toHaveCount(20);
  await page.getByRole('button', { name: 'Next orders page' }).click();
  await expect(page.locator('.ops-pagination')).toContainText('21–23 of 23');
  await page.getByLabel('Filter status').selectOption('ready');
  await expect(page.locator('.ops-order-list > li')).toHaveCount(1);
  await page.getByLabel('Search orders or destinations').fill('no matching order');
  await expect(page.getByRole('heading', { name: 'No orders match these filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).first().click();
  await page.getByRole('button', { name: 'Review older orders' }).click();
  await expect(page.getByRole('button', { name: 'Older · over 24h' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.ops-order-list > li')).toHaveCount(3);
  await page.getByLabel('Filter outlet').selectOption('55555555-5555-4555-8555-555555555555');
  await expect(page.getByRole('heading', { name: 'No orders match these filters' })).toBeVisible();
  expect(badRequests).toEqual([]);
});

test('order drawer shows real item names, notes, amounts and timeline with accessible dismissal', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/operations');
  await page.getByRole('button', { name: 'View order HQ-001', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Order #HQ-001' });
  await expect(drawer.getByText('2 × Grilled chicken')).toBeVisible();
  await expect(drawer.getByText('No pepper, please')).toBeVisible();
  await expect(drawer.getByText('Please knock on arrival')).toBeVisible();
  await expect(drawer.getByText('NGN 2,345.67').first()).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Service timeline' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Open manager workspace' })).toHaveAttribute(
    'href',
    'https://staff.example.test/manager',
  );
  const result = await new AxeBuilder({ page })
    .include('.admin-dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'View order HQ-001', exact: true })).toBeFocused();
});

test('pause and resume require confirmation, preserve reasons and recover from failures', async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto('/operations');
  await page.getByRole('button', { name: 'Pause Palm Court', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Pause Palm Court', exact: true });
  await expect(dialog.getByRole('button', { name: 'Pause new orders' })).toBeDisabled();
  expect(source.changes).toHaveLength(0);
  await dialog.getByLabel('Reason for pausing').fill('Kitchen capacity review');
  source.mutationFail(true);
  await dialog.getByRole('button', { name: 'Pause new orders' }).click();
  await expect(dialog.getByRole('alert')).toContainText('The availability change failed');
  await expect(dialog.getByLabel('Reason for pausing')).toHaveValue('Kitchen capacity review');
  source.mutationFail(false);
  await dialog.getByRole('button', { name: 'Pause new orders' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume Palm Court', exact: true })).toBeVisible();
  expect(source.changes[0]).toEqual({
    method: 'POST',
    body: { reason: 'Kitchen capacity review' },
  });
  await page.getByRole('button', { name: 'Resume Palm Court', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Resume Palm Court', exact: true });
  expect(source.changes).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Resume ordering', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause Palm Court', exact: true })).toBeVisible();
  expect(source.changes[1]).toEqual({ method: 'DELETE', body: null });
});

test('initial failure never shows zero counts and retry restores the service board', async ({
  page,
}) => {
  const source = await fixture(page, false, true);
  await page.goto('/operations');
  await expect(page.getByRole('alert')).toContainText('Live operations could not load');
  await expect(page.locator('.ops-kpi').first()).toContainText('—');
  await expect(page.getByRole('heading', { name: 'The service board is clear' })).toHaveCount(0);
  source.fail(false);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.ops-order-list > li')).toHaveCount(20);
  source.fail(true);
  await page.getByRole('button', { name: 'Refresh operations', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Showing the last successful snapshot');
  await expect(page.locator('.ops-kpi').first()).toContainText('23');
  await expect(page.getByRole('button', { name: 'Pause Palm Court', exact: true })).toBeDisabled();
});

test('empty service and auto refresh controls remain explicit', async ({ page }) => {
  await fixture(page, true);
  await page.goto('/operations');
  await expect(page.getByRole('heading', { name: 'The service board is clear' })).toBeVisible();
  await expect(page.locator('.ops-kpi').first()).toContainText('0');
  await page.getByRole('button', { name: 'Auto refresh on', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Auto refresh off', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByText(/Updates paused · snapshot/)).toBeVisible();
});

test('board, outlet controls and drawer fit phone, tablet, landscape and desktop screens', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/operations');
  for (const [width, height] of [
    [1920, 1080],
    [1440, 1000],
    [1366, 900],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('heading', { name: 'Live operations', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px page overflow`,
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`operations-${test.info().project.name}-${width}.png`),
      fullPage: width === 1440,
    });
    await page.getByRole('button', { name: 'View order HQ-001', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Order #HQ-001' });
    expect(
      await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `${width}px drawer overflow`,
    ).toBe(true);
    await drawer.getByRole('button', { name: 'Close panel' }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const result = await new AxeBuilder({ page })
    .include('.live-operations')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
    [],
  );
});

test('manager workspace action keeps its icon and label aligned at desktop and mobile widths', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/operations');
  const link = page.locator('.ops-top-actions').getByRole('link', { name: 'Manager workspace' });
  await expect(link).toHaveAttribute('href', 'https://staff.example.test/manager');
  for (const width of [1440, 1001, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(link).toBeVisible();
    const fits = await link.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node.firstChild!);
      const label = range.getBoundingClientRect();
      const icon = node.querySelector('svg')!.getBoundingClientRect();
      const button = node.getBoundingClientRect();
      return (
        button.height >= 40 &&
        label.left > button.left &&
        icon.right < button.right &&
        Math.abs(label.top + label.height / 2 - icon.top - icon.height / 2) <= 1 &&
        button.right <= document.documentElement.clientWidth
      );
    });
    expect(fits, `button geometry at ${width}px`).toBe(true);
  }
});
