import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import type {
  LiveOrder,
  ManagerAction,
  StaffShift,
} from '../apps/staff/src/features/manager/types.js';
test.setTimeout(60000);
test.use({ timezoneId: 'America/New_York' });
const secondOutlet = '55555555-5555-4555-8555-555555555555',
  otherProperty = '99999999-9999-4999-8999-999999999999',
  foreignOutlet = '88888888-8888-4888-8888-888888888888',
  orderId = '33333333-3333-4333-8333-333333333333',
  staffId = '66666666-6666-4666-8666-666666666666',
  otherStaff = '77777777-7777-4777-8777-777777777777';
async function setup(page: Page, role = 'manager') {
  const f = await fixture(page, role),
    writes: Array<{ path: string; method: string; body: any; key?: string }> = [],
    reads: string[] = [];
  const state = {
    theme: 'command_desk',
    boardFailure: false,
    actionsFailure: false,
    metaFailure: false,
    reportFailure: false,
    shiftFailure: false,
    directoryFailure: false,
    analyticsFailure: false,
    outletsFailure: false,
    nextFailure: false,
    scheduleFailure: false,
    nextStatus: 'pending',
    orders: [
      {
        id: orderId,
        number: 'M-101',
        outletId,
        status: 'placed',
        placedAt: new Date(Date.now() - 70 * 86400_000 - 7200_000).toISOString(),
        totalMinor: 2732558,
        currency: 'GBP',
        paymentMethod: 'cash',
        ageSeconds: 70 * 86400 + 7200,
        sla: 'breached',
        outlet: { nameI18n: { en: 'Palm Court' } },
        items: [{ id: 'rice', quantity: 2, menuItemSnapshot: { name: 'Jollof rice' } }],
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        number: 'M-102',
        outletId: secondOutlet,
        status: 'preparing',
        placedAt: new Date(Date.now() - 900000).toISOString(),
        totalMinor: 1299,
        currency: 'USD',
        paymentMethod: 'card',
        ageSeconds: 900,
        sla: 'at_risk',
        outlet: { nameI18n: { en: 'Garden Bar' } },
        items: [{ id: 'juice', quantity: 1, menuItemSnapshot: { name: 'Fresh juice' } }],
      },
      {
        id: '22222222-4444-4444-8444-444444444444',
        number: 'M-103',
        outletId,
        status: 'ready',
        placedAt: new Date().toISOString(),
        totalMinor: 50025,
        currency: 'NGN',
        paymentMethod: 'room_charge',
        ageSeconds: 60,
        sla: 'on_track',
        outlet: { nameI18n: { en: 'Palm Court' } },
        items: [{ id: 'bread', quantity: 1, menuItemSnapshot: { name: 'Breakfast' } }],
      },
    ] as LiveOrder[],
    actions: [
      {
        id: 'pending-other',
        action: 'refund',
        amountMinor: 12345,
        reason: 'Guest requested a refund',
        status: 'pending',
        requestedBy: 'other-manager',
        requestedAt: new Date().toISOString(),
        executionError: null,
        order: { number: 'M-101', status: 'placed', currency: 'GBP', outletId },
      },
      {
        id: 'pending-self',
        action: 'void',
        amountMinor: 56789,
        reason: 'Duplicate order',
        status: 'pending',
        requestedBy: 'fixture-owner',
        requestedAt: new Date().toISOString(),
        executionError: null,
        order: { number: 'M-102', status: 'preparing', currency: 'USD', outletId: secondOutlet },
      },
      {
        id: 'failed-previous',
        action: 'comp',
        amountMinor: 45000,
        reason: 'Service recovery',
        status: 'failed',
        requestedBy: 'other-manager',
        requestedAt: new Date().toISOString(),
        executionError: 'Payment provider unavailable',
        order: { number: 'M-099', status: 'delivered', currency: 'USD', outletId },
      },
    ] as ManagerAction[],
    shifts: [
      {
        id: 'shift-1',
        userId: staffId,
        outletId,
        role: 'runner',
        section: 'East wing',
        floor: '2',
        startsAt: '2026-11-12T14:00:00.000Z',
        endsAt: '2026-11-12T22:00:00.000Z',
        status: 'scheduled',
        notes: 'Evening handoff briefing',
        user: { id: staffId, name: 'Alex Runner', email: 'alex@example.test' },
        outlet: { id: outletId, nameI18n: { en: 'Palm Court' } },
      },
    ] as StaffShift[],
  };
  const outlets = [
    { id: outletId, propertyId, nameI18n: { en: 'Palm Court' } },
    {
      id: secondOutlet,
      propertyId,
      nameI18n: { en: 'Garden Bar with a long service outlet name' },
    },
    { id: foreignOutlet, propertyId: otherProperty, nameI18n: { en: 'Another property outlet' } },
  ];
  const staff = [
    {
      id: staffId,
      name: 'Alex Runner',
      email: 'alex@example.test',
      roleAssignments: [
        { role: 'runner', outletId },
        { role: 'bar', outletId: secondOutlet },
      ],
    },
    {
      id: otherStaff,
      name: 'Morgan Manager',
      email: 'morgan@example.test',
      roleAssignments: [{ role: 'manager', outletId: null }],
    },
  ];
  const analytics = {
    currency: 'USD',
    timeZone: 'Africa/Lagos',
    from: '2026-11-01',
    to: '2026-11-10',
    totalOrders: 8,
    completedOrders: 5,
    cancelledOrders: 2,
    grossRevenueMinor: 24690,
    refundMinor: 12345,
    netRevenueMinor: 12345,
    averageOrderMinor: 4938,
    cartStarts: 10,
    placedCarts: 8,
    abandonedCarts: 2,
    conversionRate: 0.8,
    averageRating: 4.8,
    ratingCount: 5,
    recommendationOpportunities: 4,
    recommendationAttachments: 2,
    recommendationAttachmentRate: 0.5,
    reservationHandoffs: 3,
    reservationHandoffSources: [
      { source: 'guest_qr', count: 2 },
      { source: 'native_app', count: 1 },
    ],
    daily: [
      { date: '2026-11-09', orders: 3, revenueMinor: 12345 },
      { date: '2026-11-10', orders: 2, revenueMinor: 12345 },
    ],
    peakHours: [{ hour: '18:00', orderCount: 5 }],
    outlets: [{ outletId, name: 'Palm Court', orders: 8, revenueMinor: 24690 }],
    paymentMethods: [
      { method: 'card', orderCount: 5 },
      { method: 'cash', orderCount: 3 },
    ],
    items: [
      {
        outletMenuItemId: 'rice',
        name: 'Jollof rice',
        quantity: 10,
        revenueMinor: 24690,
        orderCount: 8,
      },
    ],
  };
  const report = {
    date: '2026-11-10',
    timeZone: 'Africa/Lagos',
    totalOrders: 8,
    completedOrders: 5,
    voidedOrders: 2,
    compedOrders: 1,
    grossRevenueMinor: 24690,
    refundMinor: 12345,
    netRevenueMinor: 12345,
    averageOrderMinor: 4938,
    voidRate: 0.25,
    deliveryTimeP50Seconds: 450,
    deliveryTimeP95Seconds: 900,
    topItems: [{ outletMenuItemId: 'rice', name: 'Jollof rice', quantity: 10 }],
    peakHours: [{ hour: '18:00', orderCount: 5 }],
  };
  const failure = {
    status: 503,
    json: { error: { message: 'Requested data is temporarily unavailable' } },
  };
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: state.theme } }),
  );
  await page.route('**/api/v1/staff/outlets', (r) =>
    r.fulfill(state.outletsFailure ? failure : { json: outlets }),
  );
  await page.route('**/api/v1/staff/property/*/live', (r) => {
    reads.push(r.request().url());
    const p = new URL(r.request().url()).pathname.split('/').at(-2);
    return r.fulfill(
      state.boardFailure
        ? failure
        : {
            json: {
              propertyId: p,
              totalInFlight: state.orders.length,
              activeOrders: p === propertyId ? state.orders : [],
            },
          },
    );
  });
  await page.route('**/api/v1/staff/property/*/manager-actions', (r) => {
    reads.push(r.request().url());
    return r.fulfill(state.actionsFailure ? failure : { json: state.actions });
  });
  await page.route('**/api/v1/staff/property/*/analytics?*', (r) => {
    reads.push(r.request().url());
    const url = new URL(r.request().url()),
      meta = url.searchParams.get('from') === url.searchParams.get('to');
    return r.fulfill(
      (meta ? state.metaFailure : state.analyticsFailure)
        ? failure
        : {
            json: {
              ...analytics,
              from: url.searchParams.get('from'),
              to: url.searchParams.get('to'),
            },
          },
    );
  });
  await page.route('**/api/v1/staff/outlet/*/shift-report?*', (r) => {
    reads.push(r.request().url());
    return r.fulfill(
      state.reportFailure
        ? failure
        : { json: { ...report, date: new URL(r.request().url()).searchParams.get('date') } },
    );
  });
  await page.route('**/api/v1/staff/property/*/staff-directory', (r) => {
    reads.push(r.request().url());
    return r.fulfill(state.directoryFailure ? failure : { json: staff });
  });
  await page.route('**/api/v1/staff/property/*/shifts?*', (r) => {
    reads.push(r.request().url());
    return r.fulfill(
      state.shiftFailure ? failure : { json: { timeZone: 'Africa/Lagos', shifts: state.shifts } },
    );
  });
  await page.route('**/api/v1/staff/orders/*/manager-action', async (r) => {
    const req = r.request(),
      body = req.postDataJSON(),
      headers = await req.allHeaders();
    writes.push({
      path: new URL(req.url()).pathname,
      method: req.method(),
      body,
      key: headers['idempotency-key'],
    });
    if (state.nextFailure) {
      state.nextFailure = false;
      return r.abort('failed');
    }
    const result: ManagerAction = {
      id: `created-${writes.length}`,
      action: body.action,
      reason: body.reason,
      amountMinor: body.amountMinor ?? 2732558,
      status: state.nextStatus,
      requestedBy: 'fixture-owner',
      requestedAt: new Date().toISOString(),
      executionError: state.nextStatus === 'failed' ? 'Execution failed' : null,
      order: { number: 'M-101', status: 'placed', currency: 'GBP', outletId },
    };
    state.actions.unshift(result);
    return r.fulfill({ json: result });
  });
  await page.route('**/api/v1/staff/manager-actions/*/*', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname,
      body = req.postDataJSON();
    writes.push({ path, method: req.method(), body });
    const action = state.actions.find((a) => path.includes(`/${a.id}/`))!;
    action.status = path.endsWith('/approve') ? 'completed' : 'rejected';
    return r.fulfill({ json: action });
  });
  await page.route('**/api/v1/staff/property/*/shifts', async (r) => {
    const req = r.request(),
      body = req.postDataJSON();
    writes.push({ path: new URL(req.url()).pathname, method: req.method(), body });
    if (state.scheduleFailure)
      return r.fulfill({
        status: 409,
        json: { error: { message: 'Staff member already has an overlapping shift' } },
      });
    const person = staff.find((s) => s.id === body.userId)!;
    const shift = {
      ...body,
      id: 'shift-created',
      status: 'scheduled',
      user: { id: person.id, name: person.name, email: person.email },
      outlet: outlets.find((o) => o.id === body.outletId) ?? null,
    };
    state.shifts.push(shift);
    return r.fulfill({ json: shift });
  });
  await page.route('**/api/v1/staff/shifts/*', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname,
      body = req.postDataJSON() ?? {};
    writes.push({ path, method: req.method(), body });
    const shift = state.shifts.find((s) => path.endsWith('/' + s.id))!;
    if (req.method() === 'DELETE') shift.status = 'cancelled';
    else Object.assign(shift, body);
    return r.fulfill({ json: shift });
  });
  return { ...f, state, writes, reads, analytics, report, staff };
}
const panel = (p: Page, id: string) => p.locator(`#manager-panel-${id}`);
const tab = (p: Page, name: string) => p.getByRole('tab', { name: new RegExp('^' + name) });
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
async function adjustment(page: Page, number = 'M-101') {
  await page.getByRole('button', { name: `Review order ${number}`, exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Request adjustment', exact: true })
    .click();
  return page.getByRole('dialog');
}
async function reviewForm(
  drawer: ReturnType<Page['getByRole']>,
  reason = 'Guest requested a correction',
) {
  await drawer.getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
  await drawer.getByRole('checkbox', { name: /I checked the order/ }).check();
}
test('live management scope, filtering and sorting match the selected outlet or property', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/manager');
  await expect(page.locator('.manager-summary-card strong')).toHaveText(['3', '2', '2', '1']);
  await expect(panel(page, 'live')).toContainText('70d 2h');
  await page
    .getByRole('combobox', { name: 'Live board scope', exact: true })
    .selectOption('outlet');
  await expect(page.locator('.manager-summary-card strong').first()).toHaveText('2');
  await page
    .getByRole('searchbox', { name: 'Search service orders', exact: true })
    .fill('Breakfast');
  await expect(page.getByRole('button', { name: 'Review order M-103', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review order M-101', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Working outlet', exact: true })
    .selectOption(secondOutlet);
  await expect(page).toHaveURL(new RegExp(`outletId=${secondOutlet}`));
  await expect(page.locator('.manager-summary-card strong').first()).toHaveText('1');
  expect(f.writes).toHaveLength(0);
});
test('financial request retries keep one idempotency key and preserve exact cents and review consent', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/manager');
  const drawer = await adjustment(page);
  await drawer
    .getByRole('combobox', { name: 'Adjustment type', exact: true })
    .selectOption('refund');
  await drawer.getByRole('textbox', { name: /^Amount/ }).fill('0.29');
  await reviewForm(drawer);
  f.state.nextFailure = true;
  await drawer.getByRole('button', { name: 'Submit adjustment', exact: true }).click();
  await expect(drawer.getByRole('alert')).toBeVisible();
  await drawer.getByRole('button', { name: 'Submit adjustment', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'independent administrator approval' }),
  ).toBeVisible();
  expect(f.writes).toHaveLength(2);
  expect(f.writes[0].key).toBeTruthy();
  expect(f.writes[1].key).toBe(f.writes[0].key);
  expect(f.writes[1].body).toEqual({
    action: 'refund',
    reason: 'Guest requested a correction',
    amountMinor: 29,
  });
});
test('completed-order entry retains partial adjustments and room charges require full reversals', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/manager');
  await page.getByRole('button', { name: 'New adjustment', exact: true }).click();
  let drawer = page.getByRole('dialog');
  await drawer
    .getByRole('textbox', { name: 'Order ID', exact: true })
    .fill('abcdefab-abcd-4abc-8abc-abcdefabcdef');
  await drawer.getByRole('textbox', { name: /^Amount/ }).fill('12.34');
  await drawer.getByRole('textbox', { name: 'Original order currency', exact: true }).fill('USD');
  await reviewForm(drawer);
  await drawer.getByRole('button', { name: 'Submit adjustment', exact: true }).click();
  expect(f.writes.at(-1)?.body.amountMinor).toBe(1234);
  drawer = await adjustment(page, 'M-103');
  await expect(drawer.getByRole('textbox', { name: /^Amount/ })).toBeDisabled();
  await reviewForm(drawer, 'Full room-charge reversal required');
  await drawer.getByRole('button', { name: 'Submit adjustment', exact: true }).click();
  expect(f.writes.at(-1)?.body.amountMinor).toBeUndefined();
});
test('administrator reviews require reasons and independent approval; own requests cannot be approved', async ({
  page,
}) => {
  const f = await setup(page, 'group_admin');
  await page.goto('/manager');
  await tab(page, 'Approvals & adjustments').click();
  const own = page.getByRole('article', { name: 'Adjustment pending-self', exact: true });
  await expect(own.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  const other = page.getByRole('article', { name: 'Adjustment pending-other', exact: true });
  await other.getByRole('button', { name: 'Approve', exact: true }).click();
  let drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('button', { name: 'Approve request', exact: true })).toBeDisabled();
  await drawer
    .getByRole('textbox', { name: 'Review reason', exact: true })
    .fill('Checked original receipt and adjustment');
  await drawer
    .getByRole('checkbox', { name: 'I reviewed this request and its amount.', exact: true })
    .check();
  await drawer.getByRole('button', { name: 'Approve request', exact: true }).click();
  await own.getByRole('button', { name: 'Reject', exact: true }).click();
  drawer = page.getByRole('dialog');
  await drawer
    .getByRole('textbox', { name: 'Review reason', exact: true })
    .fill('Duplicate request was not required');
  await drawer
    .getByRole('checkbox', { name: 'I reviewed this request and its amount.', exact: true })
    .check();
  await drawer.getByRole('button', { name: 'Reject request', exact: true }).click();
  expect(f.writes.map((w) => w.path)).toEqual([
    '/api/v1/staff/manager-actions/pending-other/approve',
    '/api/v1/staff/manager-actions/pending-self/reject',
  ]);
});
test('failed action outcomes remain visible instead of being reported as completed', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.nextStatus = 'failed';
  await page.goto('/manager');
  const drawer = await adjustment(page);
  await reviewForm(drawer);
  await drawer.getByRole('button', { name: 'Submit adjustment', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('Request status: failed');
  await expect(page.getByText('Adjustment completed.', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await tab(page, 'Approvals & adjustments').click();
  await page
    .getByRole('combobox', { name: 'Adjustment status', exact: true })
    .selectOption('failed');
  await expect(panel(page, 'adjustments')).toContainText('Payment provider unavailable');
});
test('staff coverage supports scoped creation, editing, completion and confirmed cancellation in the correct time zones', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/manager');
  await tab(page, 'Staff schedule').click();
  await page.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  let drawer = page.getByRole('dialog');
  await expect(drawer).toContainText('America/New_York');
  await expect(
    drawer.getByRole('combobox', { name: 'Shift outlet', exact: true }).locator('option'),
  ).toHaveCount(1);
  await drawer.getByRole('combobox', { name: 'Role', exact: true }).selectOption('bar');
  await expect(drawer.getByRole('combobox', { name: 'Shift outlet', exact: true })).toHaveValue(
    secondOutlet,
  );
  await drawer.getByRole('combobox', { name: 'Role', exact: true }).selectOption('runner');
  await drawer.getByLabel('Starts (device time)', { exact: true }).fill('2026-11-12T09:00');
  await drawer.getByLabel('Ends (device time)', { exact: true }).fill('2026-11-12T10:00');
  await drawer.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  expect(f.writes.at(-1)?.body.startsAt).toBe('2026-11-12T14:00:00.000Z');
  expect(f.writes.at(-1)?.body.endsAt).toBe('2026-11-12T15:00:00.000Z');
  let row = page.getByRole('article', { name: 'Shift shift-created', exact: true });
  await row.getByRole('button', { name: 'Edit shift', exact: true }).click();
  drawer = page.getByRole('dialog');
  await expect(drawer.getByLabel('Starts (device time)', { exact: true })).toHaveValue(
    '2026-11-12T09:00',
  );
  await drawer
    .getByRole('combobox', { name: 'Shift status', exact: true })
    .selectOption('completed');
  await drawer.getByRole('button', { name: 'Save shift', exact: true }).click();
  expect(f.writes.at(-1)?.method).toBe('PUT');
  await expect(row.getByRole('button', { name: 'Cancel shift', exact: true })).toHaveCount(0);
  row = page.getByRole('article', { name: 'Shift shift-1', exact: true });
  await row.getByRole('button', { name: 'Cancel shift', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep shift', exact: true }).click();
  expect(f.writes).toHaveLength(2);
  await row.getByRole('button', { name: 'Cancel shift', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm cancellation', exact: true })
    .click();
  expect(f.writes.at(-1)?.method).toBe('DELETE');
  await expect(row).toContainText('cancelled');
});
test('date ranges and shift duration are validated before requests are sent', async ({ page }) => {
  const f = await setup(page);
  await page.goto('/manager');
  await tab(page, 'Staff schedule').click();
  await expect(page.getByRole('button', { name: 'Schedule shift', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Starts (device time)', { exact: true }).fill('2026-11-12T10:00');
  await drawer.getByLabel('Ends (device time)', { exact: true }).fill('2026-11-12T09:00');
  await expect(drawer.getByRole('alert')).toContainText('15 minutes and 24 hours');
  await expect(drawer.getByRole('button', { name: 'Schedule shift', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByLabel('Schedule from', { exact: true }).fill('2026-12-20');
  const count = f.reads.filter((r) => r.includes('/shifts?')).length;
  await page.getByLabel('Schedule to', { exact: true }).fill('2026-01-01');
  await expect(panel(page, 'schedule').getByRole('alert')).toContainText('366 days');
  expect(f.reads.filter((r) => r.includes('/shifts?'))).toHaveLength(count);
  expect(f.writes).toHaveLength(0);
});
test('shift reports and analytics retain cents, all management metrics, charts and property currency', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/manager');
  await tab(page, 'Shift report').click();
  await expect(panel(page, 'report')).toContainText('123.45');
  await expect(panel(page, 'report')).not.toContainText('₦');
  await expect(panel(page, 'report')).toContainText('Jollof rice');
  await expect(panel(page, 'report')).toContainText('Complimentary');
  await tab(page, 'Performance').click();
  await expect(panel(page, 'performance')).toContainText('123.45');
  await expect(panel(page, 'performance')).toContainText('Guest QR');
  await expect(panel(page, 'performance')).toContainText('Native app');
  await expect(panel(page, 'performance')).toContainText('80.0%');
  await expect(panel(page, 'performance').locator('.manager-trend li')).toHaveCount(2);
  await expect(
    page.getByRole('combobox', { name: 'Performance outlet', exact: true }).locator('option'),
  ).toHaveCount(3);
});
test('initial failures never become zero activity and independent report failures preserve the live workflow', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.boardFailure = true;
  await page.goto('/manager');
  await expect(panel(page, 'live').getByRole('alert')).toContainText('Data is unavailable', {
    timeout: 25000,
  });
  await expect(page.locator('.manager-summary-card strong').first()).toHaveText('—');
  await expect(page.getByText('No orders currently in flight', { exact: true })).toHaveCount(0);
  f.state.boardFailure = false;
  await panel(page, 'live').getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review order M-101', exact: true })).toBeVisible();
  f.state.reportFailure = true;
  await tab(page, 'Shift report').click();
  await expect(panel(page, 'report').getByRole('alert')).toBeVisible({ timeout: 25000 });
  await expect(panel(page, 'report').locator('.manager-stat-grid')).toHaveCount(0);
  await tab(page, 'Live service').click();
  await expect(page.getByRole('button', { name: 'Review order M-101', exact: true })).toBeVisible();
});
test('live and approval changes invalidate earlier review confirmations during polling', async ({
  page,
}) => {
  await page.clock.install();
  const f = await setup(page, 'group_admin');
  await page.goto('/manager');
  let drawer = await adjustment(page);
  await reviewForm(drawer);
  f.state.orders[0].totalMinor = 10000;
  await page.clock.fastForward(16000);
  await expect(drawer.getByRole('checkbox', { name: /I checked the order/ })).not.toBeChecked();
  await expect(
    drawer.getByRole('button', { name: 'Submit adjustment', exact: true }),
  ).toBeDisabled();
  f.state.orders = f.state.orders.filter((o) => o.id !== orderId);
  await page.clock.fastForward(16000);
  await expect(drawer.getByRole('status')).toContainText('order left the live board');
  await page.keyboard.press('Escape');
  await tab(page, 'Approvals & adjustments').click();
  await page
    .getByRole('article', { name: 'Adjustment pending-other', exact: true })
    .getByRole('button', { name: 'Approve', exact: true })
    .click();
  drawer = page.getByRole('dialog');
  await drawer
    .getByRole('textbox', { name: 'Review reason', exact: true })
    .fill('Reviewed original record');
  await drawer
    .getByRole('checkbox', { name: 'I reviewed this request and its amount.', exact: true })
    .check();
  f.state.actions[0].amountMinor = 98765;
  await page.clock.fastForward(16000);
  await expect(
    drawer.getByRole('checkbox', { name: 'I reviewed this request and its amount.', exact: true }),
  ).not.toBeChecked();
  expect(f.writes).toHaveLength(0);
});
test('offline and failed refresh states pause writes while keeping the last snapshot readable', async ({
  page,
  context,
}) => {
  const f = await setup(page);
  await page.goto('/manager');
  await expect(page.getByRole('button', { name: 'New adjustment', exact: true })).toBeEnabled();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByRole('button', { name: 'New adjustment', exact: true })).toBeDisabled();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  f.state.boardFailure = true;
  await page.getByRole('button', { name: 'Refresh manager workspace', exact: true }).click();
  await expect(panel(page, 'live').getByRole('alert')).toContainText('last successful snapshot', {
    timeout: 25000,
  });
  await page.getByRole('button', { name: 'Review order M-101', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Request adjustment', exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
test('long queues paginate and historical request limits are explicit', async ({ page }) => {
  const f = await setup(page);
  const order = f.state.orders[0],
    action = f.state.actions[0];
  f.state.orders = Array.from({ length: 27 }, (_, i) => ({
    ...order,
    id: `id-${i}`,
    number: `L-${i}`,
  }));
  f.state.actions = Array.from({ length: 200 }, (_, i) => ({ ...action, id: `action-${i}` }));
  await page.goto('/manager');
  await expect(panel(page, 'live').locator('tbody tr')).toHaveCount(12);
  await page.getByRole('button', { name: /Show 12 more orders/ }).click();
  await expect(panel(page, 'live').locator('tbody tr')).toHaveCount(24);
  await page.getByRole('searchbox', { name: 'Search service orders', exact: true }).fill('L-26');
  await expect(page.getByRole('button', { name: 'Review order L-26', exact: true })).toBeVisible();
  await tab(page, 'Approvals & adjustments').click();
  await expect(panel(page, 'adjustments')).toContainText('most recent 200 requests');
  await expect(panel(page, 'adjustments').getByRole('article')).toHaveCount(12);
});
test('shift conflicts preserve entered details and can be retried without losing scope', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.scheduleFailure = true;
  await page.goto('/manager');
  await tab(page, 'Staff schedule').click();
  await page.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Starts (device time)', { exact: true }).fill('2026-11-12T09:00');
  await drawer.getByLabel('Ends (device time)', { exact: true }).fill('2026-11-12T10:00');
  await drawer.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('overlapping shift');
  await expect(drawer.getByLabel('Starts (device time)', { exact: true })).toHaveValue(
    '2026-11-12T09:00',
  );
  f.state.scheduleFailure = false;
  await drawer.getByRole('button', { name: 'Schedule shift', exact: true }).click();
  await expect(drawer).toHaveCount(0);
});
test('restricted roles do not query property-wide management data', async ({ page }) => {
  const f = await setup(page, 'kitchen');
  await page.goto('/manager');
  await expect(page.getByText('Management assignment required', { exact: true })).toBeVisible();
  expect(f.reads).toHaveLength(0);
  expect(f.writes).toHaveLength(0);
});
for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: Manager views, order controls and scheduling fit desktop, tablet, phone and landscape`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    const f = await setup(page, 'group_admin');
    f.state.theme = theme.id;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/manager');
    await expect(page.getByRole('button', { name: 'Review order M-101', exact: true })).toBeVisible(
      { timeout: 30000 },
    );
    await expect(page.locator('html')).toHaveAttribute('data-staff-theme', theme.id);
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1024, 900],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      for (const label of [
        'Live service',
        'Approvals & adjustments',
        'Staff schedule',
        'Shift report',
        'Performance',
      ]) {
        await tab(page, label).click();
        await fits(page);
        if (label === 'Performance')
          await expect(panel(page, 'performance').locator('.manager-trend')).toBeVisible();
      }
      await tab(page, 'Live service').click();
      const drawer = await adjustment(page);
      await reviewForm(drawer);
      expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      if ([1440, 320].includes(width))
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'Review order M-101', exact: true }),
      ).toBeFocused();
      if ([1440, 390, 320].includes(width)) {
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        if (process.env.MANAGER_SCREENSHOTS)
          await page.screenshot({
            path: `${process.env.MANAGER_SCREENSHOTS}/${theme.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-${width}.png`,
            fullPage: width === 1440,
          });
      }
      if ([1440, 390].includes(width))
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      if (width === 320) {
        await tab(page, 'Staff schedule').click();
        await page.getByRole('button', { name: 'Schedule shift', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
        await page.keyboard.press('Escape');
        await tab(page, 'Live service').click();
      }
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
