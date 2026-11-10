import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import type {
  Expense,
  Budget,
  Recurring,
  BusinessDay,
} from '../apps/staff/src/features/finance/types.js';
test.setTimeout(60000);
const id = (n: number) => `${String(n).padStart(8, '0')}-3333-4333-8333-333333333333`,
  secondOutlet = id(9),
  categoryId = id(1),
  supplierId = id(2);
async function setup(page: Page, role = 'group_admin') {
  await fixture(page, role);
  const writes: Array<{ path: string; method: string; body: any }> = [],
    reads: string[] = [];
  const category = { id: categoryId, code: 'OPS', name: 'Operating supplies', isActive: true },
    supplier = {
      id: supplierId,
      name: 'Market supplier',
      status: 'active',
      email: 'supplier@example.test',
    };
  const outlets = [
    {
      id: outletId,
      propertyId,
      nameI18n: { en: 'Palm Court', fr: 'Cour des Palmiers' },
      type: 'restaurant',
      status: 'active',
      isAcceptingOrders: true,
      leadTimeMinutes: 20,
      minOrderAmount: 29,
      maxOrderAmount: 2000000,
      _count: { outletMenuItems: 4, tables: 2 },
      daypartConfig: [{ daypart: 'breakfast', start: '07:00', end: '11:30' }],
    },
    {
      id: secondOutlet,
      propertyId,
      nameI18n: { en: 'Rooms' },
      type: 'in_room_dining',
      status: 'active',
      isAcceptingOrders: false,
      leadTimeMinutes: 30,
      minOrderAmount: null,
      maxOrderAmount: null,
      _count: { outletMenuItems: 3, tables: 0 },
      daypartConfig: [],
    },
  ];
  const state = {
    theme: 'command_desk',
    fail: '',
    failNext: false,
    closed: false,
    noCategories: false,
    closeAlreadyClosed: false,
    outlets,
    rooms: [
      {
        id: id(30),
        number: '101',
        floor: '1',
        wing: 'East',
        section: 'East wing',
        directions: 'Use the east lift',
        mapUrl: 'https://maps.example.test/101',
      },
      {
        id: id(31),
        number: '102',
        floor: '1',
        wing: 'West',
        section: 'West wing',
        directions: '',
        mapUrl: '',
      },
    ],
    tables: [
      {
        id: id(40),
        label: 'T1',
        section: 'Terrace',
        seats: 4,
        directions: 'Outside the lobby',
        mapUrl: '',
      },
    ],
    expenses: [
      {
        id: id(10),
        categoryId,
        createdBy: 'other-staff',
        incurredOn: '2026-11-02',
        amountMinor: 29,
        currency: 'GBP',
        status: 'draft',
        remarks: 'Kitchen supplies',
        category,
        supplier,
        paymentMethod: 'bank',
        outletId,
        outlet: outlets[0],
        reference: 'INV-101',
      },
      {
        id: id(11),
        categoryId,
        createdBy: 'other-staff',
        incurredOn: '2026-11-03',
        amountMinor: 1234,
        currency: 'GBP',
        status: 'submitted',
        remarks: 'Reviewed supplies',
        category,
        paymentMethod: 'cash',
        outletId,
        outlet: outlets[0],
      },
      {
        id: id(12),
        categoryId,
        createdBy: 'fixture-owner',
        incurredOn: '2026-11-04',
        amountMinor: 3500,
        currency: 'GBP',
        status: 'submitted',
        remarks: 'Own purchase',
        category,
        paymentMethod: 'card',
      },
      {
        id: id(13),
        categoryId,
        createdBy: 'other-staff',
        incurredOn: '2026-11-05',
        amountMinor: 9999,
        currency: 'GBP',
        status: 'approved',
        remarks: 'Approved repairs',
        category,
        paymentMethod: 'bank',
      },
    ] as Expense[],
    budgets: [
      {
        id: id(20),
        name: 'Monthly operations',
        amountMinor: 20000,
        currency: 'GBP',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        outletId: null,
        categoryId: null,
      },
    ] as Budget[],
    recurring: [
      {
        id: id(21),
        name: 'Internet subscription',
        amountMinor: 1234,
        currency: 'GBP',
        frequency: 'monthly',
        interval: 1,
        nextDueOn: '2026-11-15',
        startsOn: '2026-11-01',
        isActive: true,
        categoryId,
      },
    ] as Recurring[],
    days: [
      {
        id: id(22),
        outletId,
        businessDate: '2026-11-10',
        status: 'open',
        openingFloatMinor: 10000,
        currency: 'GBP',
        opener: { name: 'Shift manager' },
      },
    ] as BusinessDay[],
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (req.method() !== 'GET') {
      const body = req.postDataJSON() ?? {};
      writes.push({ path, method: req.method(), body });
      if (state.failNext) {
        state.failNext = false;
        return route.fulfill({
          status: 409,
          json: { error: { message: 'Changed elsewhere. Review the current record and retry.' } },
        });
      }
      if (path.endsWith('/outlets')) state.outlets.push({ ...outlets[0], ...body, id: id(90) });
      else if (path.includes('/outlets/'))
        Object.assign(outlets.find((o) => path.endsWith(o.id)) ?? {}, body);
      else if (path.endsWith('/rooms') && req.method() === 'POST')
        state.rooms.push({ ...body, id: id(91), mapUrl: body.mapUrl ?? '' });
      else if (path.includes('/rooms/')) {
        if (req.method() === 'DELETE')
          state.rooms = state.rooms.filter((r) => !path.endsWith(r.id));
        else Object.assign(state.rooms.find((r) => path.endsWith(r.id)) ?? {}, body);
      } else if (path.endsWith('/tables') && req.method() === 'POST')
        state.tables.push({ ...body, id: id(92), mapUrl: body.mapUrl ?? '' });
      else if (path.includes('/tables/')) {
        if (req.method() === 'DELETE')
          state.tables = state.tables.filter((r) => !path.endsWith(r.id));
        else Object.assign(state.tables.find((r) => path.endsWith(r.id)) ?? {}, body);
      } else if (path.endsWith('/expenses'))
        state.expenses.push({
          ...state.expenses[0],
          ...body,
          id: id(93),
          category,
          createdBy: 'fixture-owner',
        });
      else if (path.includes('/expenses/')) {
        const item = state.expenses.find((e) => path.includes(e.id));
        if (item) {
          if (path.endsWith('/submit')) item.status = 'submitted';
          else if (path.endsWith('/decision'))
            item.status =
              body.decision === 'approve'
                ? 'approved'
                : body.decision === 'reject'
                  ? 'rejected'
                  : 'voided';
          else Object.assign(item, body);
        }
      }
      if (path.endsWith('/close') && state.closeAlreadyClosed) {
        state.days[0].status = 'closed';
        return route.fulfill({
          json: { businessDayId: id(22), currency: 'GBP', expectedClosingCashMinor: 12345 },
        });
      }
      if (path.endsWith('/close')) {
        state.closed = true;
        state.days[0].status = 'closed';
        Object.assign(state.days[0], {
          expectedClosingCashMinor: 12345,
          countedClosingCashMinor: body.countedClosingCashMinor,
          varianceMinor: body.countedClosingCashMinor - 12345,
        });
      }
      return route.fulfill({ json: { ...body, id: id(94) } });
    }
    reads.push(url.pathname + url.search);
    if (path.endsWith('/auth/branding'))
      return route.fulfill({
        json: {
          hotelName: 'HotelQR',
          authLogoWidth: 156,
          revision: 1,
          logoUrl: null,
          logoDarkUrl: null,
          iconUrl: null,
          faviconUrl: null,
        },
      });
    if (state.fail && path.endsWith(state.fail))
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Temporarily unavailable' } },
      });
    if (path.endsWith('/staff/appearance')) return route.fulfill({ json: { theme: state.theme } });
    if (path.endsWith('/admin/properties'))
      return route.fulfill({
        json: [
          {
            id: propertyId,
            name: 'Ternopil Test Hotel',
            baseCurrency: 'GBP',
            timeZone: 'Africa/Lagos',
            locale: 'en-GB',
          },
        ],
      });
    if (path.endsWith('/admin/outlets') || path.endsWith('/staff/outlets'))
      return route.fulfill({ json: state.outlets });
    if (path.endsWith('/rooms')) return route.fulfill({ json: state.rooms });
    if (path.endsWith('/tables'))
      return route.fulfill({
        json: url.searchParams.get('outletId') === secondOutlet ? [] : state.tables,
      });
    if (path.includes('/finance/')) {
      let data: any = [];
      if (path.endsWith('/expense-categories')) data = state.noCategories ? [] : [category];
      else if (path.endsWith('/suppliers')) data = [supplier];
      else if (path.endsWith('/expenses'))
        data = state.expenses.filter(
          (e) =>
            !url.searchParams.get('outletId') || e.outletId === url.searchParams.get('outletId'),
        );
      else if (path.endsWith('/budgets')) data = state.budgets;
      else if (path.endsWith('/recurring-expenses')) data = state.recurring;
      else if (path.endsWith('/business-days'))
        data = url.searchParams.get('outletId') === secondOutlet ? [] : state.days;
      else if (path.endsWith('/close-preview'))
        data = {
          businessDayId: id(22),
          currency: 'GBP',
          openingFloatMinor: 10000,
          cashSalesMinor: 3000,
          movementNetMinor: -655,
          expectedClosingCashMinor: 12345,
          cashOrders: [{ id: id(25), number: 'CASH-1', totalMinor: 3000 }],
          movements: [
            { id: id(26), type: 'paid_out', signedAmountMinor: -655, reason: 'Ice purchase' },
          ],
        };
      else if (path.endsWith('/report'))
        data = {
          currency: 'GBP',
          revenueMinor: url.searchParams.has('outletId') ? 10001 : 2732558,
          costOfGoodsMinor: 900000,
          grossProfitMinor: 1832558,
          operatingExpenseMinor: 9999,
          operatingContributionMinor: 1822559,
          missingCostLines: 2,
          expenseCount: 1,
          byCategory: [{ categoryId, name: category.name, amountMinor: 9999, count: 1 }],
          daily: [{ date: '2026-11-05', amountMinor: 9999 }],
          budgets: [
            { ...state.budgets[0], spentMinor: 9999, remainingMinor: 10001, utilization: 0.49995 },
          ],
        };
      return route.fulfill({ json: data });
    }
    return route.fallback();
  });
  return { state, writes, reads };
}
const view = (page: Page, label: string) => page.getByRole('tab', { name: label, exact: true });
async function ready(page: Page, path = '/finance') {
  await page.goto(path);
  await expect(page.locator('.ops-summary').first()).toBeVisible({ timeout: 30000 });
}
async function navigateWithin(page: Page, path: string) {
  if (new URL(page.url()).pathname !== path) {
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
      await menu.click();
    const nav = page.getByRole('navigation', { name: 'Staff navigation' }),
      group = nav.getByRole('button', { name: 'Management', exact: true });
    if (
      path.startsWith('/management/') &&
      (await group.count()) &&
      (await group.getAttribute('aria-expanded')) === 'false'
    )
      await group.click();
    await nav
      .getByRole('link', {
        name:
          path === '/finance'
            ? 'Finance'
            : path.endsWith('/outlets')
              ? 'Outlet Management'
              : 'Destinations',
        exact: true,
      })
      .click();
  }
  await expect(page).toHaveURL(new RegExp(path + '$'));
  await expect(page.locator('.ops-summary').first()).toBeVisible({ timeout: 30000 });
}
async function confirm(page: Page) {
  await page
    .getByRole('dialog')
    .getByRole('checkbox', { name: 'I have reviewed the details and confirm this action.' })
    .check();
}
async function fits(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
async function axe(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
}

test('finance reports use all-property scope, accurate cents and independent cash scope', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page);
  await expect(page.locator('.ops-summary')).toContainText('£27,325.58');
  await expect(page.getByText(/2 order lines have no recorded cost/)).toBeVisible();
  await page.getByLabel('Reporting scope').selectOption(outletId);
  await expect(page.locator('.ops-summary')).toContainText('£100.01');
  expect(f.reads.some((r) => r.includes('/report?') && r.includes('outletId=' + outletId))).toBe(
    true,
  );
  await view(page, 'Cash & closeout').click();
  await expect(page.getByText('Opening float £100.00', { exact: true })).toBeVisible();
  await page.getByLabel('Cash outlet').selectOption(secondOutlet);
  await expect(page.getByText('No open business day', { exact: true })).toBeVisible();
  expect(await page.getByLabel('Reporting scope').inputValue()).toBe(outletId);
  expect(f.writes).toHaveLength(0);
});

test('expense creation retains failed input, exact minor amounts and cash-day validation', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page);
  await page.getByRole('button', { name: 'Record expense', exact: true }).first().click();
  const d = page.getByRole('dialog');
  await d.getByRole('combobox', { name: 'Category', exact: true }).selectOption(categoryId);
  await d.getByLabel('Amount (GBP)').fill('0.29');
  await d.getByLabel('Remarks').fill('New supplies');
  await d.getByLabel('Payment method').selectOption('cash');
  await expect(d.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  await d.getByLabel('Outlet scope').selectOption(outletId);
  await expect(d.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Save draft' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Amount (GBP)')).toHaveValue('0.29');
  await expect(d.getByLabel('Remarks')).toHaveValue('New supplies');
  await d.getByRole('button', { name: 'Save draft' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    amountMinor: 29,
    currency: 'GBP',
    outletId,
    businessDayId: id(22),
    remarks: 'New supplies',
  });
});

test('expense workflow requires reason and review; own approvals are disabled', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Expenses & approvals').click();
  const own = page.getByRole('row').filter({ hasText: 'Own purchase' });
  await expect(own.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  const row = page.getByRole('row').filter({ hasText: 'Reviewed supplies' });
  await row.getByRole('button', { name: 'Approve', exact: true }).click();
  const d = page.getByRole('dialog');
  await expect(d.getByRole('button', { name: 'approve expense', exact: true })).toBeDisabled();
  await d.getByLabel('Decision reason').fill('Invoice reviewed');
  await confirm(page);
  await expect(d.getByRole('button', { name: 'approve expense', exact: true })).toBeEnabled();
  await d.getByLabel('Decision reason').fill('Invoice checked with delivery');
  await expect(d.getByRole('button', { name: 'approve expense', exact: true })).toBeDisabled();
  await confirm(page);
  await d.getByRole('button', { name: 'approve expense', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toEqual({
    decision: 'approve',
    reason: 'Invoice checked with delivery',
  });
  await row.getByRole('button', { name: 'Void', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Decision reason').fill('Duplicate entry');
  await confirm(page);
  await page.getByRole('button', { name: 'void expense', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.state.expenses.find((e) => e.id === id(11))?.status).toBe('voided');
});

test('closeout previews expected cash and variance and requires reconfirmation after count changes', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Cash & closeout').click();
  await page.getByRole('button', { name: 'Review & close' }).click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('£123.45');
  await d.getByLabel('Counted closing cash (GBP)').fill('120.00');
  await expect(d).toContainText('-£3.45');
  await confirm(page);
  await d.getByLabel('Counted closing cash (GBP)').fill('123.45');
  await expect(d.getByRole('button', { name: 'Close business day', exact: true })).toBeDisabled();
  await confirm(page);
  await d.getByRole('button', { name: 'Close business day', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.countedClosingCashMinor).toBe(12345);
  await page.getByRole('button', { name: 'View cash summary' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ice purchase');
  await expect(page.getByRole('dialog')).toContainText('CASH-1');
});

test('cash opening and movement retain explicit outlet, direction and cents', async ({ page }) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Cash & closeout').click();
  await page.getByRole('button', { name: 'Record movement', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Cash movement').selectOption('adjustment');
  await d.getByLabel('Adjustment direction').selectOption('out');
  await d.getByLabel('Amount (GBP)').fill('0.29');
  await d.getByLabel('Reason').fill('Float correction');
  await d.getByRole('button', { name: 'Record movement', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    type: 'adjustment',
    direction: 'out',
    amountMinor: 29,
  });
  await page.getByLabel('Cash outlet').selectOption(secondOutlet);
  await page.getByRole('button', { name: 'Open business day', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Opening float (GBP)').fill('0.00');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Open business day', exact: true })
    .click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    outletId: secondOutlet,
    openingFloatMinor: 0,
    currency: 'GBP',
  });
});

test('budgets and recurring schedules preserve all management workflows and validate dates', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Budgets & recurring').click();
  await expect(page.getByText(/Selected-period spending £99.99/)).toBeVisible();
  await page.getByRole('button', { name: 'Create budget' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Budget name').fill('New budget');
  await d.getByLabel('Amount (GBP)').fill('0.29');
  await d.getByLabel('Period start').fill('2026-11-30');
  await d.getByLabel('Period end').fill('2026-11-01');
  await d.getByRole('button', { name: 'Save budget' }).click();
  await expect(d.getByRole('alert')).toContainText('end date');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Period end').fill('2026-12-01');
  await d.getByRole('button', { name: 'Save budget' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.amountMinor).toBe(29);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await confirm(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm change' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toEqual({ isActive: false });
  await page.getByRole('button', { name: 'Generate due drafts' }).click();
  await confirm(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Generate due drafts' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.path).toContain('/recurring-expenses/generate/');
});

test('categories and suppliers use editors rather than browser prompts', async ({ page }) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Categories & suppliers').click();
  await page.getByRole('button', { name: 'Add category' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Code', { exact: true }).fill('TRAVEL');
  await d.getByLabel('Category name').fill('Travel');
  await d.getByRole('button', { name: 'Save category' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({ code: 'TRAVEL', name: 'Travel' });
  await page.getByRole('button', { name: 'Add supplier' }).click();
  await d.getByLabel('Supplier name').fill('Supplier Two');
  await d.getByLabel('Email', { exact: true }).fill('two@example.test');
  await d.getByRole('button', { name: 'Save supplier' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({ name: 'Supplier Two', email: 'two@example.test' });
});

test('manager role retains financial operations but cannot manage approval or setup', async ({
  page,
}) => {
  await setup(page, 'manager');
  await ready(page);
  await expect(view(page, 'Categories & suppliers')).toHaveCount(0);
  await view(page, 'Expenses & approvals').click();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit', exact: true }).first()).toBeVisible();
  await view(page, 'Budgets & recurring').click();
  await expect(page.getByRole('button', { name: 'Create budget' })).toHaveCount(0);
  await view(page, 'Cash & closeout').click();
  await expect(page.getByRole('button', { name: 'Review & close' })).toBeVisible();
});

test('finance errors and offline state never become zero balances or replayed writes', async ({
  page,
  context,
}) => {
  const f = await setup(page);
  f.state.fail = '/report';
  await ready(page);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Financial report could not be loaded' }),
  ).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.ops-summary')).toContainText('—');
  await context.setOffline(true);
  await expect(
    page.getByRole('button', { name: 'Record expense', exact: true }).first(),
  ).toBeDisabled();
  await context.setOffline(false);
  expect(f.writes).toHaveLength(0);
});

test('invalid financial date ranges do not fetch a misleading report', async ({ page }) => {
  const f = await setup(page);
  await ready(page);
  const before = f.reads.filter((r) => r.includes('/report?')).length;
  await page.getByLabel('From', { exact: true }).fill('2030-01-01');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Choose a valid date range' }),
  ).toBeVisible();
  await expect(page.locator('.ops-summary')).toContainText('—');
  expect(f.reads.filter((r) => r.includes('/report?')).length).toBe(before);
});

test('outlet directory filters, cards, scope handoffs and edits preserve translations and order limits', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page, '/management/outlets');
  await page
    .getByRole('combobox', { name: 'Outlet type', exact: true })
    .selectOption('in_room_dining');
  await expect(page.locator('.ops-card')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Outlet type', exact: true }).selectOption('all');
  await page
    .locator('.ops-card')
    .filter({ hasText: 'Palm Court' })
    .getByRole('button', { name: 'Edit outlet' })
    .click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Minimum order (GBP)').fill('100');
  await d.getByLabel('Maximum order (GBP)').fill('50');
  await d.getByRole('button', { name: 'Save outlet' }).click();
  await expect(d.getByRole('alert')).toContainText('Maximum order');
  expect(f.writes).toHaveLength(0);
  await d.getByLabel('Minimum order (GBP)').fill('0.29');
  await d.getByLabel('Maximum order (GBP)').fill('50');
  await d.getByRole('button', { name: 'Save outlet' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    nameI18n: { en: 'Palm Court', fr: 'Cour des Palmiers' },
    minOrderAmount: 29,
    maxOrderAmount: 5000,
    daypartConfig: [{ daypart: 'breakfast', start: '07:00', end: '11:30' }],
  });
  await page
    .locator('.ops-card')
    .filter({ hasText: 'Rooms' })
    .getByRole('link', { name: 'Destinations', exact: true })
    .click();
  await expect(page.getByLabel('Outlet', { exact: true })).toHaveValue(secondOutlet);
  await expect(page.getByRole('button', { name: 'Rooms', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('outlet failed saves retain data, unsaved close is reviewable and offline saves are blocked', async ({
  page,
  context,
}) => {
  const f = await setup(page);
  await ready(page, '/management/outlets');
  await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Outlet name').fill('New service bar');
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Save outlet' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await expect(d.getByLabel('Outlet name')).toHaveValue('New service bar');
  await context.setOffline(true);
  await expect(d.getByRole('button', { name: 'Save outlet' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(d.getByText('Discard your unsaved changes?')).toBeVisible();
  await d.getByRole('button', { name: 'Discard changes' }).click();
  await expect(d).toHaveCount(0);
  await context.setOffline(false);
  expect(f.writes).toHaveLength(1);
});

test('room and table editors retain directions, seats and deletion conflict recovery', async ({
  page,
}) => {
  const f = await setup(page);
  await ready(page, '/management/destinations');
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await page.getByLabel('Delivery guidance').selectOption('missing');
  await expect(page.locator('.ops-card')).toHaveCount(1);
  await page.getByLabel('Delivery guidance').selectOption('all');
  await page
    .locator('.ops-card')
    .filter({ hasText: 'Room 101' })
    .getByRole('button', { name: 'Edit destination' })
    .click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Delivery instructions').fill('Please use east service lift');
  await d.getByRole('button', { name: 'Save room' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({
    number: '101',
    floor: '1',
    wing: 'East',
    section: 'East wing',
    directions: 'Please use east service lift',
  });
  await page
    .locator('.ops-card')
    .filter({ hasText: 'Room 102' })
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  f.state.failNext = true;
  await d.getByRole('button', { name: 'Confirm remove' }).click();
  await expect(d.getByRole('alert')).toContainText('Changed elsewhere');
  await d.getByRole('button', { name: 'Confirm remove' }).click();
  await expect(d).toHaveCount(0);
  expect(f.state.rooms).toHaveLength(1);
  await page.getByRole('button', { name: 'Tables', exact: true }).click();
  await page.getByRole('button', { name: 'Add table', exact: true }).click();
  await d.getByLabel('Table label').fill('T2');
  await d.getByLabel('Seats', { exact: true }).fill('6');
  await d.getByRole('button', { name: 'Save table' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body).toMatchObject({ label: 'T2', seats: 6, outletId });
});

test('property rooms remain manageable without outlets or when table reads fail', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.outlets = [];
  await ready(page, '/management/destinations');
  await expect(page.getByRole('heading', { name: 'Room 101', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add room', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Tables', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Select an outlet for tables' })).toBeVisible();
  f.state.outlets.push({
    id: outletId,
    propertyId,
    nameI18n: { en: 'Restaurant' },
    type: 'restaurant',
    status: 'active',
    isAcceptingOrders: true,
    leadTimeMinutes: 20,
    minOrderAmount: null,
    maxOrderAmount: null,
    _count: { outletMenuItems: 0, tables: 0 },
    daypartConfig: [],
  });
  f.state.fail = '/tables';
  await page.reload();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Tables could not be loaded' }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Room 101', exact: true })).toBeVisible();
});

test('expense search spans every page and setup edits retain property-wide scope under an outlet report', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.expenses = Array.from({ length: 26 }, (_, i) => ({
    ...f.state.expenses[0],
    id: id(100 + i),
    remarks: `Purchase ${i + 1}`,
  }));
  f.state.recurring[0].outletId = null;
  await ready(page);
  await view(page, 'Expenses & approvals').click();
  await expect(page.locator('#ops-panel-expenses .ops-pagination')).toContainText('1–12 of 26');
  await page
    .locator('#ops-panel-expenses')
    .getByRole('button', { name: 'Next', exact: true })
    .click();
  await expect(page.locator('#ops-panel-expenses .ops-pagination')).toContainText('13–24 of 26');
  await page.getByLabel('Search expenses').fill('Purchase 26');
  await expect(page.getByRole('row').filter({ hasText: 'Purchase 26' })).toBeVisible();
  await page.getByLabel('Reporting scope').selectOption(outletId);
  await view(page, 'Budgets & recurring').click();
  await page.getByRole('button', { name: 'Edit budget', exact: true }).click();
  const d = page.getByRole('dialog');
  await expect(
    d.getByRole('combobox', { name: 'Expense / budget scope', exact: true }),
  ).toHaveValue('');
  await d.getByRole('button', { name: 'Save budget' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.outletId).toBeNull();
  await page.getByRole('button', { name: 'Edit schedule', exact: true }).click();
  await expect(
    d.getByRole('combobox', { name: 'Expense / budget scope', exact: true }),
  ).toHaveValue('');
  await d.getByRole('button', { name: 'Save schedule' }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.outletId).toBeNull();
});
test('unavailable close previews block closeout and retry preserves counted cash', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.fail = '/close-preview';
  await ready(page);
  await view(page, 'Cash & closeout').click();
  await page.getByRole('button', { name: 'Review & close' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Counted closing cash (GBP)').fill('123.45');
  await expect(d.getByRole('alert')).toContainText('Closing preview could not be loaded', {
    timeout: 20000,
  });
  await confirm(page);
  await expect(d.getByRole('button', { name: 'Close business day', exact: true })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  f.state.fail = '';
  await d.getByRole('button', { name: 'Retry closing preview' }).click();
  await expect(d).toContainText('£123.45');
  await expect(d.getByLabel('Counted closing cash (GBP)')).toHaveValue('123.45');
  await expect(d.getByRole('button', { name: 'Close business day', exact: true })).toBeDisabled();
  await confirm(page);
  await d.getByRole('button', { name: 'Close business day', exact: true }).click();
  await expect(d).toHaveCount(0);
  expect(f.writes.at(-1)?.body.countedClosingCashMinor).toBe(12345);
});

test('an unconfigured finance workspace explains category setup and prevents incomplete expense entry', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.noCategories = true;
  await ready(page);
  await expect(page.getByText(/No active expense categories/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Record expense', exact: true }).first(),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Set up categories' }).click();
  await expect(view(page, 'Categories & suppliers')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Add category' })).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});

test('cash controls stop when another staff member closes the selected day', async ({ page }) => {
  const f = await setup(page);
  await ready(page);
  await view(page, 'Cash & closeout').click();
  await page.getByRole('button', { name: 'Review & close' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Counted closing cash (GBP)').fill('123.45');
  await confirm(page);
  f.state.days[0].status = 'closed';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(d.getByRole('alert')).toContainText('open business day changed', { timeout: 15000 });
  await expect(d.getByRole('button', { name: 'Close business day', exact: true })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await axe(page);
});
test('a concurrent already-closed response never confirms that a new cash count was applied', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.closeAlreadyClosed = true;
  await ready(page);
  await view(page, 'Cash & closeout').click();
  await page.getByRole('button', { name: 'Review & close' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Counted closing cash (GBP)').fill('123.45');
  await confirm(page);
  await d.getByRole('button', { name: 'Close business day', exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(
    page.locator('.ops-feedback.is-warning').filter({ hasText: 'was already closed' }),
  ).toContainText('Your counted cash was not applied');
  await expect(page.getByText(/Saved successfully/)).toHaveCount(0);
});

for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: finance, outlets and destinations fit all screen sizes and active theme`, async ({
    page,
  }) => {
    test.setTimeout(240000);
    const f = await setup(page);
    f.state.theme = theme.id;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await ready(page);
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
      await navigateWithin(page, '/finance');
      await expect(view(page, 'Financial overview')).toBeVisible({ timeout: 30000 });
      for (const name of [
        'Financial overview',
        'Expenses & approvals',
        'Cash & closeout',
        'Budgets & recurring',
        'Categories & suppliers',
      ]) {
        await view(page, name).click();
        if (name === 'Budgets & recurring')
          await expect(
            page.getByText('Monthly operations · £200.00', { exact: true }),
          ).toBeVisible();
        if (name === 'Cash & closeout')
          await expect(page.getByRole('button', { name: 'Review & close' })).toBeVisible();
        await fits(page);
        if (
          [1440, 320].includes(width) &&
          ['command_desk', 'slate_operations', 'graphite_night'].includes(theme.id)
        )
          await axe(page);
      }
      await page.getByRole('button', { name: 'Record expense', exact: true }).first().click();
      await expect(page.getByRole('dialog').getByLabel('Amount (GBP)')).toBeVisible();
      expect(
        await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      if (width === 320) await axe(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      for (const path of ['/management/outlets', '/management/destinations']) {
        await navigateWithin(page, path);
        await fits(page);
        if ([1440, 320].includes(width)) await axe(page);
        if (path.endsWith('/outlets'))
          await page.getByRole('button', { name: 'Add outlet', exact: true }).click();
        else await page.getByRole('button', { name: 'Add table', exact: true }).click();
        expect(
          await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        ).toBe(true);
        if (width === 320) await axe(page);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
      if (process.env.FINANCE_LOCATIONS_SCREENSHOTS && [1440, 390].includes(width)) {
        for (const [route, label] of [
          ['/finance', 'finance'],
          ['/management/outlets', 'outlets'],
          ['/management/destinations', 'destinations'],
        ]) {
          await navigateWithin(page, route);
          await page.evaluate(() => {
            document.activeElement instanceof HTMLElement && document.activeElement.blur();
            scrollTo(0, 0);
          });
          await page.screenshot({
            path: `${process.env.FINANCE_LOCATIONS_SCREENSHOTS}/${theme.id}-${test.info().project.use.browserName ?? 'chromium'}-${label}-${width}.png`,
            fullPage: true,
          });
        }
      }
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
