import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import { adminFixture, propertyId } from './administration-fixture.js';
const outletId = '22222222-2222-4222-8222-222222222222';
async function fixture(page: Page, empty = false, initialFailure = false) {
  const source = await adminFixture(page);
  let fail = initialFailure;
  source.property.outlets = [{ id: outletId, nameI18n: { en: 'Palm Court' } }] as never;
  await page.route('**/api/v1/superadmin/overview', (route) =>
    route.fulfill({
      json: {
        generatedAt: new Date().toISOString(),
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [
          source.property,
          { ...source.property, id: '66666666-6666-4666-8666-666666666666', name: 'Hotel Annex' },
        ],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.route('**/api/v1/superadmin/finance?**', async (route) => {
    if (fail)
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Financial snapshot unavailable' } },
      });
    const q = new URL(route.request().url()).searchParams,
      currency = q.get('currency') ?? 'NGN';
    const cash = currency === 'USD' ? '12345' : '123456789';
    const m = (value: string) => (empty ? '0' : value),
      n = (value: number) => (empty ? 0 : value);
    const report = {
      generatedAt: '2026-11-09T12:00:00Z',
      from: q.get('from'),
      to: q.get('to'),
      currency,
      availableCurrencies: ['NGN', 'USD'],
      scope: {
        propertyCount: q.get('propertyId') ? 1 : 2,
        outletCount: empty ? 0 : 9,
        propertyId: q.get('propertyId'),
        outletId: q.get('outletId'),
      },
      totals: {
        completedOrderValueMinor: m(currency === 'USD' ? '45678' : '135000000'),
        completedOrders: n(54),
        capturedMinor: m(cash),
        captureCount: n(48),
        refundAdjustmentsMinor: m('1000'),
        retainedCaptureMinor: m((BigInt(cash) - 1000n).toString()),
        approvedExpenseMinor: m('30000'),
        expenseCount: n(12),
        knownItemCostMinor: m('15000'),
        costedLines: n(24),
        missingCostLines: n(3),
        unverifiedCostCurrencyLines: n(5),
      },
      exceptions: {
        pendingPayments: n(4),
        pendingPaymentMinor: m('4500'),
        failedPayments: n(2),
        refundPending: n(1),
        expenseApprovals: n(3),
        expenseApprovalMinor: m('6700'),
        openCashDays: n(2),
        compensatedOrders: n(1),
      },
      daily: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-11-0${i + 1}`,
        capturedMinor: m(String((i + 1) * 10000)),
        completedOrderValueMinor: m('20000'),
        expenseMinor: m('4000'),
      })),
      paymentMethods: empty
        ? []
        : [{ method: 'card', count: 48, capturedMinor: cash, refundAdjustmentsMinor: '1000' }],
      categories: empty
        ? []
        : [
            {
              id: 'one',
              name: 'Food supplies',
              propertyName: source.property.name,
              count: 12,
              amountMinor: '30000',
            },
          ],
      outlets: empty
        ? []
        : Array.from({ length: 9 }, (_, i) => ({
            id: i === 0 ? outletId : `outlet-${i}`,
            name: i === 0 ? 'Palm Court' : `Outlet ${i + 1}`,
            propertyName: source.property.name,
            completedOrders: 6,
            completedOrderValueMinor: '15000000',
            capturedMinor: '10000',
            expenseMinor: '1000',
          })),
      unallocatedExpenseMinor: m('1000'),
      cash: {
        closeoutCount: n(3),
        varianceCount: n(2),
        varianceMinor: m('-50'),
        shortagesMinor: m('100'),
        surplusesMinor: m('50'),
      },
      budgets: {
        total: n(9),
        page: Number(q.get('budgetPage') ?? 1),
        pageCount: empty ? 1 : 2,
        pageSize: 8,
        items: empty
          ? []
          : [
              {
                id: 'budget',
                name: 'Monthly supplies',
                propertyName: source.property.name,
                outletName: null,
                categoryName: 'Food supplies',
                from: '2026-11-01',
                to: '2026-11-30',
                amountMinor: '50000',
                spentMinor: '65000',
                remainingMinor: '-15000',
              },
            ],
      },
    };
    return route.fulfill({ json: report });
  });
  return {
    fail: (v: boolean) => {
      fail = v;
    },
  };
}

test('finance covers the whole system with complete financial sections and explicit basis', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/finance');
  await expect(page.getByRole('heading', { name: 'Finance overview', exact: true })).toBeVisible();
  await expect(page.getByLabel('Financial property')).toHaveValue('');
  await expect(page.locator('.fin-snapshot')).toContainText('2 properties');
  for (const title of [
    'Financial activity',
    'Payment position',
    'Outlet financial performance',
    'Payment channels',
    'Expense categories',
    'Item-cost coverage',
    'Cash reconciliation',
    'Budget position',
    'Financial follow-up',
  ])
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.locator('.fin-kpi-money').first()).toContainText('1,350,000.00');
  await expect(page.locator('.fin-kpi-money').first()).not.toContainText('NGN NGN');
  await expect(page.getByText('Unverified cost currency', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Report basis', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Financial report basis' });
  await expect(drawer.getByText(/Legacy currency-free costs remain unverified/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
});

test('currency, property, outlet and date controls produce correctly scoped reports', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/finance');
  await page.getByLabel('Financial currency').selectOption('USD');
  await expect(page.locator('.sys-kpi').nth(1)).toContainText('123.45');
  await expect(page.locator('.sys-money').first()).toContainText('USD');
  await expect(page.locator('.sys-money').first()).not.toContainText('NGN');
  await page.getByLabel('Financial property').selectOption(propertyId);
  await expect(page.locator('.fin-snapshot')).toContainText('1 property');
  await page.getByLabel('Financial outlet', { exact: true }).selectOption(outletId);
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await page.getByLabel('Financial start date').fill('2026-11-01');
  await page.getByLabel('Financial end date').fill('2026-11-03');
  await page.getByRole('button', { name: 'Apply dates', exact: true }).click();
  await expect(page.locator('.fin-snapshot')).toContainText('1 Nov 2026 – 3 Nov 2026');
});

test('outlet and budget pagination work and budgets keep their full own period', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/finance');
  await expect(page.getByRole('cell', { name: /Outlet 9/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next financial outlets' }).click();
  await expect(page.getByRole('cell', { name: /Outlet 9/ })).toBeVisible();
  await page.getByLabel('Find a financial outlet').fill('Palm');
  await expect(page.getByRole('cell', { name: /Palm Court/ })).toBeVisible();
  await expect(page.locator('.fin-budget')).toContainText('130% used');
  await expect(page.locator('.fin-budget')).toContainText('30 Nov 2026');
  await expect(page.locator('.fin-budget')).toContainText('Over budget');
  await page.getByRole('button', { name: 'Next budgets' }).click();
  await expect(page.getByRole('button', { name: 'Next budgets' })).toBeDisabled();
});

test('summary export contains complete outlet and currency data, including outlets on other pages', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/finance');
  await expect(page.getByRole('button', { name: 'Export summary', exact: true })).toBeEnabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export summary', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('-NGN.csv');
  const path = await file.path();
  const csv = fs.readFileSync(path!, 'utf8');
  expect(csv).toContain('Outlet 9');
  expect(csv).toContain('Amount (minor units)');
  expect(csv).toContain('Recorded refund adjustments');
  expect(csv).not.toContain('USD');
});

test('empty reports are honest and failures show unavailable figures with retry', async ({
  page,
}) => {
  const source = await fixture(page, true, true);
  await page.goto('/finance');
  await expect(page.getByRole('alert')).toContainText('Financial figures are unavailable');
  await expect(page.getByRole('button', { name: 'Export summary', exact: true })).toBeDisabled();
  source.fail(false);
  await page.getByRole('button', { name: 'Retry report', exact: true }).click();
  await expect(page.locator('.sys-kpi').first()).toContainText('0.00');
  await expect(page.getByText('There are no outlets in this scope.')).toBeVisible();
  source.fail(true);
  await page.getByRole('button', { name: 'Refresh financial report', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('previous snapshot remains visible');
});

test('financial page, large amounts and report-basis drawer fit every supported screen size', async ({
  page,
}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto('/finance');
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
    await page.evaluate(() => scrollTo(0, 0));
    await expect(
      page.getByRole('heading', { name: 'Finance overview', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${width}px page overflow`,
    ).toBe(true);
    await page.screenshot({
      path: `/srv/hotelqr-provisioning/20261109-system-finance/finance-${test.info().project.name}-${width}.png`,
      fullPage: width === 1440,
    });
    await page.getByRole('button', { name: 'Report basis', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Financial report basis' });
    expect(
      await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `${width}px drawer overflow`,
    ).toBe(true);
    await drawer.getByRole('button', { name: 'Close panel' }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const results = await new AxeBuilder({ page })
    .include('.system-finance')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
});
