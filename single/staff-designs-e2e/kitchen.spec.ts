import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
test.setTimeout(60_000);
const secondOutlet = '55555555-5555-4555-8555-555555555555';
const item = (id: string, station = 'hot') => ({
  id,
  outletMenuItemId: `menu-${id}`,
  quantity: 2,
  status: 'pending',
  menuItemSnapshot: {
    name: id === 'rice' ? 'Jollof rice' : 'Fresh juice',
    notes: id === 'rice' ? 'No added salt' : null,
    allergenTags: id === 'rice' ? ['milk'] : [],
    allergenAcknowledgements: id === 'rice' ? ['peanuts'] : [],
  },
  outletMenuItem: {
    kitchenStation: station,
    availability86s: [] as Array<{ id: string; reason: string }>,
  },
});
function initialTickets() {
  return [
    {
      id: 'new',
      number: 'K-101',
      status: 'placed',
      revision: 1,
      placedAt: new Date(Date.now() - 70 * 86400_000 - 7200_000).toISOString(),
      scheduledFor: null,
      notes: 'Guest allergy noted',
      printJob: {
        status: 'failed',
        attempts: 2,
        lastError: 'Printer disconnected',
        printedAt: null,
      },
      items: [item('rice'), item('juice', 'bar')],
    },
    {
      id: 'accepted',
      number: 'K-102',
      status: 'accepted',
      revision: 2,
      placedAt: new Date(Date.now() - 1200_000).toISOString(),
      scheduledFor: new Date(Date.now() + 3600_000).toISOString(),
      notes: null,
      printJob: null,
      items: [item('second', 'cold')],
    },
    {
      id: 'prep',
      number: 'K-103',
      status: 'preparing',
      revision: 3,
      placedAt: new Date(Date.now() - 600_000).toISOString(),
      scheduledFor: null,
      notes: 'Pack carefully',
      printJob: null,
      items: [item('last')],
    },
  ];
}
async function setup(page: Page, role = 'group_admin') {
  const f = await fixture(page, role);
  const state = {
    theme: 'command_desk',
    tickets: initialTickets(),
    failure: false,
    outletFailure: false,
    rejectFailure: false,
    chatFailure: false,
    reads: [] as string[],
    messages: [
      {
        id: 'guest-message',
        senderType: 'guest',
        senderName: 'Guest',
        body: 'Please use separate utensils.',
        createdAt: new Date().toISOString(),
      },
    ],
    outlets: [
      {
        id: outletId,
        propertyId,
        nameI18n: { en: 'Palm Court' },
        isAcceptingOrders: true,
        pausedReason: null as string | null,
        daypartOverride: null as string | null,
        daypartOverrideUntil: null as string | null,
      },
      {
        id: secondOutlet,
        propertyId,
        nameI18n: { en: 'Garden Bar with a long outlet name' },
        isAcceptingOrders: false,
        pausedReason: 'Preparing for evening service with scheduled kitchen maintenance',
        daypartOverride: null,
        daypartOverrideUntil: null,
      },
    ],
  };
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: state.theme } }),
  );
  await page.route('**/api/v1/staff/outlets', (r) =>
    r.fulfill(
      state.outletFailure
        ? { status: 503, json: { error: { message: 'Outlets unavailable' } } }
        : { json: state.outlets },
    ),
  );
  await page.route(/\/api\/v1\/staff\/outlet\/[^/]+\/kds(\?routed=1)?$/, (r) => {
    state.reads.push(r.request().url());
    return r.fulfill(
      state.failure
        ? { status: 503, json: { error: { message: 'Queue unavailable' } } }
        : { json: r.request().url().includes(secondOutlet) ? [] : state.tickets },
    );
  });
  await page.route('**/api/v1/staff/orders/**', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === 'GET')
      return r.fulfill(
        state.chatFailure
          ? { status: 503, json: { error: { message: 'Chat unavailable' } } }
          : { json: state.messages },
      );
    const body = req.postDataJSON() ?? {};
    f.writes.push({ path, method: req.method(), body });
    if (path.endsWith('/allergy-chat')) {
      state.messages.push({
        id: 'reply',
        senderType: 'kitchen',
        senderName: 'Kitchen',
        body: body.body,
        createdAt: new Date().toISOString(),
      });
      return r.fulfill({ json: state.messages.at(-1) });
    }
    if (path.endsWith('/reject') && state.rejectFailure)
      return r.fulfill({
        status: 400,
        json: { error: { message: 'Ticket changed; refresh and retry' } },
      });
    const ticket = state.tickets.find((t) => path.includes(`/orders/${t.id}/`));
    if (ticket) {
      if (path.endsWith('/accept')) ticket.status = 'accepted';
      else if (path.includes('/items/')) {
        const line = ticket.items.find((i) => path.includes(`/items/${i.id}/`));
        if (line) line.status = body.status;
      } else if (path.endsWith('/reject') || body.status === 'ready')
        state.tickets = state.tickets.filter((t) => t.id !== ticket.id);
      else if (body.status) ticket.status = body.status;
      else if (path.endsWith('/print/retry')) ticket.printJob = null;
    }
    return r.fulfill({ json: { saved: true } });
  });
  await page.route('**/api/v1/staff/outlet-menu/*/86', async (r) => {
    const body = r.request().postDataJSON() ?? {},
      path = new URL(r.request().url()).pathname;
    f.writes.push({ path, method: r.request().method(), body });
    const line = state.tickets
      .flatMap((t) => t.items)
      .find((i) => path.includes(i.outletMenuItemId));
    if (line)
      line.outletMenuItem.availability86s =
        r.request().method() === 'DELETE' ? [] : [{ id: 'hold', reason: body.reason }];
    return r.fulfill({ json: { saved: true } });
  });
  await page.route('**/api/v1/staff/outlet/*/pause', async (r) => {
    const req = r.request(),
      body = req.postDataJSON() ?? {};
    f.writes.push({ path: new URL(req.url()).pathname, method: req.method(), body });
    state.outlets[0].isAcceptingOrders = req.method() === 'DELETE';
    state.outlets[0].pausedReason = body.reason ?? null;
    return r.fulfill({ json: { saved: true } });
  });
  await page.route('**/api/v1/staff/outlet/*/daypart-override', async (r) => {
    const req = r.request(),
      body = req.postDataJSON() ?? {};
    f.writes.push({ path: new URL(req.url()).pathname, method: req.method(), body });
    state.outlets[0].daypartOverride = body.daypart ?? null;
    state.outlets[0].daypartOverrideUntil = body.expiresAt ?? null;
    return r.fulfill({ json: { saved: true } });
  });
  return { ...f, state };
}
const card = (page: Page, number: string) =>
  page.getByRole('article', { name: `Ticket ${number}`, exact: true });
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
test('stage lanes, station scope, allergy/print filters, notes and readable ages organize the queue', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  await expect(page.locator('.kitchen-metric strong')).toHaveText(['3', '1', '1', '1']);
  await expect(card(page, 'K-101')).toContainText('70d 2h');
  await expect(card(page, 'K-101')).toContainText('No added salt');
  await expect(card(page, 'K-101')).toContainText('peanuts');
  await page.getByRole('button', { name: 'Accepted', exact: false }).click();
  await expect(card(page, 'K-101')).toHaveCount(0);
  await expect(card(page, 'K-102')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('button', { name: 'Print issues', exact: false }).click();
  await expect(page.locator('.kitchen-ticket')).toHaveCount(1);
  await expect(card(page, 'K-101')).toContainText('Printer disconnected');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Station', exact: true }).selectOption('bar');
  await expect(page.locator('.kitchen-metric strong').first()).toHaveText('1');
  await expect(card(page, 'K-101')).not.toContainText('Jollof rice');
  await expect(card(page, 'K-101')).toContainText('1 of 2 lines');
  await expect(card(page, 'K-101')).toContainText('Ticket actions apply to the whole order.');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search kitchen tickets', exact: true }).fill('salt');
  await expect(page.locator('.kitchen-ticket')).toHaveCount(1);
  expect(f.writes).toHaveLength(0);
});
test('accept, item progress and whole-ticket handoff use existing endpoints and refresh stages', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  await card(page, 'K-101').getByRole('button', { name: 'Accept ticket', exact: true }).click();
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Start preparing', exact: true }),
  ).toBeVisible();
  await card(page, 'K-101').getByRole('button', { name: 'Start preparing', exact: true }).click();
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Mark ready', exact: true }),
  ).toBeVisible();
  await page.getByRole('combobox', { name: 'Station', exact: true }).selectOption('hot');
  await card(page, 'K-101').getByRole('button', { name: 'Done', exact: true }).click();
  await expect(card(page, 'K-101')).toContainText('1 of 1 visible line done');
  await card(page, 'K-101').getByRole('button', { name: 'Mark ready', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('including items at other stations');
  await dialog.getByRole('button', { name: 'Mark ticket ready', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, 'K-101')).toHaveCount(0);
  expect(f.writes.map((w) => [w.path, w.method, w.body])).toEqual([
    [`/api/v1/staff/orders/new/accept`, 'POST', {}],
    [`/api/v1/staff/orders/new/status`, 'PATCH', { status: 'preparing' }],
    [`/api/v1/staff/orders/new/items/rice/status`, 'PATCH', { status: 'done' }],
    [`/api/v1/staff/orders/new/status`, 'PATCH', { status: 'ready' }],
  ]);
});
test('reason dialogs validate rejection, preserve errors and restore focus; 86 and re-enable affect availability', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  await card(page, 'K-101').getByRole('button', { name: 'Reject', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Reject ticket', exact: true })).toBeDisabled();
  await dialog.getByLabel('Reason', { exact: true }).fill('Others');
  await page.getByRole('option', { name: 'Others', exact: true }).click();
  await page.getByLabel('Specific reason').fill('Cannot fulfil this order');
  f.state.rejectFailure = true;
  await dialog.getByRole('button', { name: 'Reject ticket', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Ticket changed');
  await page.keyboard.press('Escape');
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Reject', exact: true }),
  ).toBeFocused();
  await card(page, 'K-101').locator('.kitchen-item-options summary').first().click();
  await card(page, 'K-101').getByRole('button', { name: '86 item', exact: true }).first().click();
  await dialog.getByLabel('Reason', { exact: true }).fill('Others');
  await page.getByRole('option', { name: 'Others', exact: true }).click();
  await page.getByLabel('Specific reason').fill('Sold out for today');
  await dialog.getByRole('button', { name: 'Mark unavailable', exact: true }).click();
  await expect(card(page, 'K-101')).toContainText('Unavailable for new orders');
  await card(page, 'K-101').getByRole('button', { name: 'Re-enable item', exact: true }).click();
  await expect(card(page, 'K-101')).not.toContainText('Unavailable for new orders');
  expect(f.writes.at(-1)?.method).toBe('DELETE');
});
test('outlet controls keep pause reasons and timed menu overrides outside the preparation lanes', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  await expect(page.getByRole('button', { name: 'Pause outlet', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Outlet controls', exact: true }).click();
  await page.getByRole('button', { name: 'Pause outlet', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Reason', { exact: true }).fill('Others');
  await page.getByRole('option', { name: 'Others', exact: true }).click();
  await page.getByLabel('Specific reason').fill('Equipment maintenance');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Pause ordering', exact: true })
    .click();
  await expect(page.locator('.kitchen-outlet-state')).toContainText('Equipment maintenance');
  await page.getByRole('button', { name: 'Resume outlet', exact: true }).click();
  await expect(page.locator('.kitchen-outlet-state')).toContainText('Accepting orders');
  await page.getByRole('combobox', { name: 'Daypart override', exact: true }).selectOption('lunch');
  await page.getByRole('button', { name: 'Override 4h', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Clear override', exact: true })).toBeVisible();
  expect(f.writes.at(-1)?.body.daypart).toBe('lunch');
  expect(new Date(String(f.writes.at(-1)?.body.expiresAt)).getTime() - Date.now()).toBeGreaterThan(
    3.9 * 3600_000,
  );
  await page.getByRole('button', { name: 'Clear override', exact: true }).click();
  expect(f.writes.at(-1)?.method).toBe('DELETE');
});
test('initial and refresh failures remain honest; polling updates lanes and outlet changes reset dialogs', async ({
  page,
}) => {
  await page.clock.install();
  const f = await setup(page);
  f.state.failure = true;
  await page.goto('/kds?layout=board');
  await expect(page.getByRole('alert')).toContainText('Ticket counts are unavailable', {
    timeout: 20000,
  });
  await expect(page.locator('.kitchen-metric strong')).toHaveText(['—', '—', '—', '—']);
  await expect(page.getByText('Kitchen queue is clear', { exact: true })).toHaveCount(0);
  f.state.failure = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.kitchen-ticket')).toHaveCount(3);
  f.state.tickets[0].status = 'accepted';
  await page.clock.fastForward(16000);
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Start preparing', exact: true }),
  ).toBeVisible();
  f.state.failure = true;
  await page.getByRole('button', { name: 'Refresh kitchen tickets', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('last successful', { timeout: 20000 });
  await expect(page.locator('.kitchen-ticket')).toHaveCount(3);
  await expect(
    card(page, 'K-103').getByRole('button', { name: 'Mark ready', exact: true }),
  ).toBeDisabled();
  f.state.failure = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(
    card(page, 'K-103').getByRole('button', { name: 'Mark ready', exact: true }),
  ).toBeEnabled();
  await card(page, 'K-103').getByRole('button', { name: 'Mark ready', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Outlet', exact: true }).selectOption(secondOutlet);
  await expect(page).toHaveURL(new RegExp(`outletId=${secondOutlet}`));
  await expect(page.getByText('Kitchen queue is clear', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});
test('allergy clarification and printer recovery show real outcomes and distinguish read errors', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  const ticket = card(page, 'K-101');
  await ticket.getByRole('button', { name: 'Retry print', exact: true }).click();
  await expect(ticket.getByText('Printer disconnected', { exact: true })).toHaveCount(0);
  f.state.chatFailure = true;
  await ticket.locator('.kitchen-chat summary').click();
  await expect(ticket.getByRole('alert')).toContainText('Messages could not be refreshed', {
    timeout: 20000,
  });
  await expect(ticket.getByText('No messages yet.', { exact: true })).toHaveCount(0);
  f.state.chatFailure = false;
  await ticket.getByRole('button', { name: 'Retry messages', exact: true }).click();
  await expect(ticket).toContainText('Please use separate utensils.');
  await ticket.getByLabel('Reply to guest', { exact: true }).fill('We will use separate utensils.');
  await ticket.getByRole('button', { name: 'Send reply', exact: true }).click();
  await expect(ticket.locator('.kitchen-chat-messages')).toContainText(
    'We will use separate utensils.',
  );
  expect(f.writes.at(-1)?.body).toEqual({ body: 'We will use separate utensils.' });
});
test('bar role can prepare station items without whole-order, manager or unsupported chat actions', async ({
  page,
}) => {
  const f = await setup(page, 'bar');
  f.state.tickets = f.state.tickets
    .map((t) => ({ ...t, items: t.items.filter((i) => i.outletMenuItem.kitchenStation === 'bar') }))
    .filter((t) => t.items.length);
  f.state.tickets[0].status = 'accepted';
  await page.goto('/kds?layout=board');
  await expect(page.getByRole('button', { name: 'Outlet controls', exact: true })).toHaveCount(0);
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Start preparing', exact: true }),
  ).toHaveCount(0);
  await expect(card(page, 'K-101').locator('.kitchen-chat')).toHaveCount(0);
  await card(page, 'K-101').getByRole('button', { name: 'Done', exact: true }).click();
  await expect(card(page, 'K-101')).toContainText('1 of 1 visible line done');
  expect(f.writes.at(-1)?.path).toContain('/items/juice/status');
});
test('offline action waits visibly and synchronizes once without duplicate clicks', async ({
  page,
  context,
}) => {
  const f = await setup(page);
  await page.goto('/kds?layout=board');
  await expect(card(page, 'K-101')).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await card(page, 'K-101').getByRole('button', { name: 'Accept ticket', exact: true }).click();
  await expect(page.getByText(/1 action saved on this device/)).toBeVisible();
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Accept ticket', exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Start preparing', exact: true }),
  ).toBeVisible();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('hotelqr.kds.offline-actions.v1') ?? '[]'),
    ),
  ).toEqual([]);
});
test('busy stages paginate independently and printing includes every authorized station', async ({
  page,
}) => {
  const f = await setup(page);
  const newTicket = f.state.tickets[0];
  f.state.tickets = [
    ...Array.from({ length: 26 }, (_, i) => ({
      ...structuredClone(newTicket),
      id: `new-${i}`,
      number: `N-${i}`,
    })),
    ...f.state.tickets.slice(1),
  ];
  await page.goto('/kds?layout=board');
  await expect(card(page, 'K-103')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'New tickets', exact: true }).locator('.kitchen-ticket'),
  ).toHaveCount(12);
  await page.getByRole('button', { name: /Show 12 more new tickets/ }).click();
  await expect(
    page.getByRole('region', { name: 'New tickets', exact: true }).locator('.kitchen-ticket'),
  ).toHaveCount(24);
  await page.getByRole('searchbox', { name: 'Search kitchen tickets', exact: true }).fill('N-25');
  await expect(card(page, 'N-25')).toBeVisible();
  await page.getByRole('combobox', { name: 'Station', exact: true }).selectOption('hot');
  const documents: string[] = [];
  await page.route('**/api/v1/staff/assisted-orders/outlets/*/print/new-25?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    documents.push(params.get('document')!);
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4' });
  });
  await card(page, 'N-25').getByRole('button', { name: 'Print ticket N-25', exact: true }).click();
  await expect.poll(() => documents).toEqual(['kot']);
  await page.getByRole('combobox', { name: 'Station', exact: true }).selectOption('all');
  await card(page, 'N-25').getByRole('button', { name: 'Print ticket N-25', exact: true }).click();
  await expect.poll(() => documents).toEqual(['kot', 'kot', 'bot']);
});
test('property administrators retain service controls and monitoring without unsupported preparation actions', async ({
  page,
}) => {
  await setup(page, 'property_admin');
  await page.goto('/kds?layout=board');
  await expect(card(page, 'K-101')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Outlet controls', exact: true })).toBeVisible();
  await expect(
    card(page, 'K-103').getByRole('button', { name: 'Mark ready', exact: true }),
  ).toHaveCount(0);
  await expect(card(page, 'K-103').getByRole('button', { name: 'Done', exact: true })).toHaveCount(
    0,
  );
  await card(page, 'K-101').locator('.kitchen-item-options summary').first().click();
  await expect(
    card(page, 'K-101').getByRole('button', { name: '86 item', exact: true }).first(),
  ).toBeDisabled();
  await expect(
    card(page, 'K-101').getByRole('button', { name: 'Retry print', exact: true }),
  ).toBeEnabled();
});
for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: Kitchen theme, actions and queue fit desktop, tablet, phone and landscape`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const f = await setup(page);
    f.state.theme = theme.id;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/kds?layout=board');
    await expect(card(page, 'K-101')).toBeVisible();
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
      await fits(page);
      await page.getByRole('button', { name: 'Grid', exact: true }).click();
      await expect(card(page, 'K-103')).toBeVisible();
      await fits(page);
      await page.getByRole('button', { name: 'Board', exact: true }).click();
      await card(page, 'K-101').getByRole('button', { name: 'Reject', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Reason', { exact: true }).fill('Review preparation availability');
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      if ([1440, 320].includes(width)) {
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      }
      // Escape closes the reason list first, then the dialog.
      await page.keyboard.press('Escape');
      await expect(dialog.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Escape');
      await expect(
        card(page, 'K-101').getByRole('button', { name: 'Reject', exact: true }),
      ).toBeFocused();
      if ([1440, 390, 320].includes(width)) {
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        if (process.env.KITCHEN_SCREENSHOTS)
          await page.screenshot({
            path: `${process.env.KITCHEN_SCREENSHOTS}/${theme.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-${width}.png`,
            fullPage: width === 1440,
          });
      }
      if ([1440, 390].includes(width)) {
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      }
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });

test('register sorts, pages, filters kitchens and opens a live ticket drawer', async ({ page }) => {
  test.setTimeout(120000);
  const f = await setup(page, 'kitchen');
  const t = f.state.tickets[0]!;
  f.state.tickets.push(
    ...Array.from({ length: 11 }, (_, i) => ({
      ...structuredClone(t),
      number: 'R-' + i,
      id: 'r' + i,
    })),
  );
  await page.route('**/api/v1/staff/outlet/*/kitchens', (r) =>
    r.fulfill({ json: [{ name: 'Grill', id: 'grill', stations: ['hot'] }] }),
  );
  await page.goto('/kds');
  const rows = page.locator('.kds-list tbody tr');
  await expect(rows).toHaveCount(10);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole('columnheader', { name: 'Units' }).getByRole('button').click();
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('K-102');
  await page.getByRole('combobox', { name: 'Kitchen', exact: true }).selectOption('grill');
  await page.getByRole('searchbox', { name: 'Search kitchen tickets' }).fill('K-101');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toContainText('Fresh juice');
  await page.getByRole('button', { name: 'View details K-101' }).click();
  await expect(page.getByRole('dialog')).toContainText('No added salt');
  await expect(page.getByRole('dialog')).toContainText('Accept ticket');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('combobox', { name: 'Kitchen', exact: true }).selectOption('');
  for (const [stage, num] of [
    ['accepted', 'K-102'],
    ['preparing', 'K-103'],
    ['placed', 'K-101'],
  ]) {
    await page
      .locator('.kitchen-metric')
      .filter({
        hasText:
          stage === 'placed' ? 'New tickets' : stage === 'accepted' ? 'Accepted' : 'Preparing',
      })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp('stage=' + stage));
    await expect(rows.first()).toContainText(num);
  }
  await fits(page);
});

test('kitchen terminal bottom menu keeps the current outlet across stages', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile');
  const { state } = await setup(page, 'kitchen');
  const now = Date.now();
  await page.route('**/outlet/*/kds-printing', (r) => r.fulfill({ json: { enabled: true, now } }));
  let routingRequests = 0;
  await page.route('**/mobile/printing/*/rules', (r) => {
    routingRequests++;
    return r.fulfill({ json: [] });
  });
  let executiveDecision = 'NOT YET APPROVED';
  await page.route('**/outlet/*/kds-executive', (r) =>
    r.fulfill({
      json: [
        {
          id: 'request-123',
          outlet: 'Restaurant',
          destination: 'Pickup',
          lines: [{ qty: 1, name: 'Soup', station: 'hot' }],
          executiveDecision,
          executiveRequestedAt: '2026-12-31T09:36:57.000Z',
          executiveZone: 'Africa/Lagos',
        },
      ],
    }),
  );
  const prints: string[] = [];
  await page.route('**/print/*?*', (r) => {
    prints.push(r.request().url());
    return r.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4' });
  });
  await page.addInitScript(() => {
    Object.assign(window, {
      hotelPOS: {
        version: '1.0.0-rc.48.365',
        practice: false,
        read: (k: string) => sessionStorage.getItem(k),
        write: () => true,
        keys: () => [],
        printers: async () => ['Xprinter XP-80'],
        print: async (bytes: ArrayBuffer, ref: string) => {
          if (ref.startsWith('Kitchen-')) {
            sessionStorage.setItem(
              ref,
              new TextDecoder().decode(new Uint8Array(bytes).slice(0, 5)),
            );
          }
          return 'Submitted to Windows';
        },
        jobs: async () => [
          {
            at: Date.now() - 50000,
            state: 'check output',
            ref: 'K1',
            reason: 'Paper',
            printer: 'Kitchen',
          },
          ...Array.from({ length: 10 }, (_, i) => ({
            at: Date.now() - i * 1000,
            state: 'submitted',
            ref: 'Job-' + i,
            reason: '',
            printer: 'Kitchen',
          })),
        ],
        checkPrint: async () => [],
        onHeaderLayout: () => () => {},
        headerLayout: () => null,
        attention: async () => {},
        lock: () => {},
        onLock: () => () => {},
      },
    });
    sessionStorage.setItem(
      'hotelqr.staff.user',
      JSON.stringify({
        id: 'fixture-owner',
        name: 'Fixture Owner',
        roles: [{ propertyId: '11111111-1111-4111-8111-111111111111', role: 'kitchen' }],
      }),
    );
  });

  await page.goto('/kds?outletId=' + outletId);
  const nav = page.locator('.pos-shortcuts');
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  await expect(nav.locator('a').first()).toHaveText('New ticket');
  await page.setViewportSize({ width: 1024, height: 768 });
  const outletSelect = page.locator('.kitchen-scope > label:first-child select');
  await expect(outletSelect).toBeVisible();
  expect((await outletSelect.boundingBox())!.width).toBeLessThanOrEqual(155);
  await expect(page.locator('.kitchen-outlet-state')).toHaveText('Accepting orders');
  await fits(page);
  await expect(page.getByText(/Automatic printing on/)).toBeVisible();
  const notices = page.locator('.executive-notices');
  await expect(notices).toContainText('EXECUTIVE ORDER');
  await expect(notices).toContainText('NOT YET APPROVED');
  await expect(notices).toContainText('10:36:57');
  await expect(notices.locator('button')).toHaveCount(0);
  executiveDecision = 'DECLINED';
  await page.getByRole('button', { name: 'Refresh kitchen tickets', exact: true }).click();
  await expect(notices).toContainText('DECLINED');
  expect(prints).toEqual([]);
  for (const [label, n] of [
    ['New ticket', 'K-101'],
    ['Accepted', 'K-102'],
    ['Preparing', 'K-103'],
  ]) {
    await nav.getByRole('link', { name: label, exact: true }).click();
    await expect(page.locator('.kds-list tbody tr')).toHaveCount(1);
    await expect(page.locator('.kds-list tbody tr')).toContainText(n);
    expect(new URL(page.url()).searchParams.get('outletId')).toBe(outletId);
  }
  await nav.getByRole('link', { name: 'New ticket', exact: true }).click();
  state.tickets.push({
    ...state.tickets[1],
    id: 'fresh',
    status: 'placed',
    number: 'K-104',
    placedAt: new Date(now + 1).toISOString(),
  });
  const refresh = page.getByRole('button', { name: 'Refresh kitchen tickets', exact: true });
  await refresh.click();
  await expect(page.locator('.kds-list')).toContainText('K-104');
  expect(prints).toHaveLength(0);
  const beforePrint = routingRequests;
  Object.assign(state.tickets.at(-1)!, {
    status: 'accepted',
    acceptedAt: new Date(now + 2000).toISOString(),
  });
  await refresh.click();
  await expect(page.getByText('#K-104 submitted to Windows.')).toBeVisible();
  await refresh.click();
  await expect(page.getByText('#K-104 submitted to Windows.')).toBeVisible();
  expect(prints).toHaveLength(1);
  expect(routingRequests - beforePrint).toBe(1);
  expect(prints[0]).toContain('/print/K-104?document=kot&autoKitchen=1');
  await fits(page);
  if (process.env.KITCHEN_SCREENSHOTS)
    await page.screenshot({ path: process.env.KITCHEN_SCREENSHOTS + '/table.png' });

  await page.route('**/outlet/*/kds-daily*', (r) =>
    r.fulfill({
      json: {
        day: '2027-01-01',
        today: '2027-01-01',
        property: 'Test Hotel',
        outlet: 'Restaurant',
        zone: 'Africa/Lagos',
        issued: new Date().toISOString(),
        paper: '80mm',
        transactions: [],
        tickets: 2,
        incoming: 1,
        executive: 0,
        stages: { New: 1, Accepted: 1 },
        items: [
          {
            name: 'Goat stew',
            station: 'hot',
            units: 4,
            ready: 1,
            incoming: 2,
            executive: 0,
            removed: 0,
            archived: 0,
          },
        ],
      },
    }),
  );
  await nav.getByRole('link', { name: 'Daily report' }).click();
  await expect(page.getByRole('heading', { name: 'Kitchen daily report' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Daily kitchen items' })).toHaveCount(0);
  await page.locator('.kd-tabs button').last().click();
  await expect(page.getByRole('table', { name: 'Daily kitchen items' })).toContainText('Goat stew');
  await page.locator('.kd-tabs button').first().click();
  await expect(page.locator('.kd-metrics')).toContainText('Open units3');
  await fits(page);
  if (process.env.KITCHEN_SCREENSHOTS)
    await page.screenshot({ path: process.env.KITCHEN_SCREENSHOTS + '/daily.png' });
  for (const [label, paper] of [
    ['A4', 'a4'],
    ['POS', '80mm'],
  ]) {
    await page.getByRole('button', { name: 'Print · ' + label }).click();
    await expect
      .poll(() =>
        page.evaluate((ref) => sessionStorage.getItem(ref), 'Kitchen-2027-01-01-' + paper),
      )
      .toBe('%PDF-');
  }
  await page.getByRole('button', { name: 'Back to queue' }).click();
  await expect(page.getByRole('heading', { name: 'Kitchen display' })).toBeVisible();
  await page.route('**/outlet/*/kitchen-operations*', (r) =>
    r.fulfill({
      json: {
        today: '2027-01-01',
        zone: 'Africa/Lagos',
        team: [],
        rights: {},
        shifts: [],
        profiles: [],
        targets: [],
        rows: [],
        notes: [],
        notices: [],
      },
    }),
  );
  await page.goto('/kds?outletId=' + outletId + '&stage=prints');
  const history = page.getByRole('table', { name: 'Local print history' });
  await expect(history.locator('tbody tr')).toHaveCount(10);
  const search = page.getByRole('searchbox', { name: 'Search print history' });
  await search.fill('PAPER kitchen');
  await expect(history.locator('tbody tr')).toHaveCount(1);
  await expect(history).toContainText('K1');
  await page.locator('.ko header button').click();
  await expect(history).toContainText('check output');
  await search.fill('nonexistent');
  await expect(history).toContainText('No matching print jobs');
  await search.clear();
  await history.getByRole('button', { name: /Date and time/ }).click();
  await expect(history.locator('tbody tr').first()).toContainText('K1');
  await fits(page);
  if (process.env.KITCHEN_SCREENSHOTS)
    await page.screenshot({ path: process.env.KITCHEN_SCREENSHOTS + '/history.png' });
});

test('operations register separates collection from delivery and exposes reports and production', async ({
  page,
}) => {
  await setup(page, 'kitchen');
  let stage = 'ready';
  const now = new Date().toISOString();
  const actions: string[] = [];
  await page.route('**/outlet/*/kitchen-operations*', (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const b = req.postDataJSON();
      actions.push(b.action);
      stage = b.action === 'collect' ? 'collected' : 'delivered';
      return route.fulfill({ json: { saved: true } });
    }
    return route.fulfill({
      json: {
        today: now.slice(0, 10),
        start: now,
        end: now,
        zone: 'Africa/Lagos',
        profiles: [],
        targets: [],
        shifts: [],
        notes: [],
        rights: { claim: true, handoff: true, review: true, production: true, inventory: true },
        team: [{ id: 'runner', roles: ['runner'], name: 'Ada' }],
        stock: [
          {
            id: 'rice',
            name: 'Rice',
            sku: 'rice',
            balance: 4,
            used: 1,
            opening: 5,
            closing: 4,
            cost: 2500,
          },
        ],
        rows: [
          {
            id: 'abc',
            number: 'QA-383',
            origin: 'Pool',
            stage,
            orderedBy: 'James',
            placed: now,
            elapsed: 4,
            minutes: 20,
            level: 'On time',
            eta: now,
            split: true,
            actions: [],
            trace: [],
            items: [{ name: 'Rice', qty: 1, station: 'hot', status: 'ready' }],
          },
        ],
      },
    });
  });
  await page.goto('/kds?stage=ready');
  const register = page.getByRole('table', { name: 'Kitchen register' });
  for (const width of [1024, 390, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    await expect(register).toBeVisible();
    expect(
      await register.evaluate(
        (el) => !el.closest('.ko-grid') && el.getBoundingClientRect().right <= window.innerWidth,
      ),
    ).toBeTruthy();
  }
  await page.getByRole('button', { name: 'View QA-383' }).click();
  const panel = page.getByRole('dialog');
  await panel.locator('select').selectOption('runner');
  await panel.locator('input').fill('Table 12');
  await panel.getByText('Record collection').click();
  await expect(panel.getByText('Confirm handover delivered')).toBeVisible();
  await panel.locator('input').fill('Delivered at table 12');
  await panel.getByText('Confirm handover delivered').click();
  await expect(panel.locator('h3').first()).toContainText('delivered');
  expect(actions).toEqual(['collect', 'deliver']);
  await panel.getByText('Close', { exact: true }).click();
  await page.getByRole('button', { name: 'Reports & sign-off' }).click();
  await expect(page.getByText('Whole period handover')).toBeVisible();
  await page.getByRole('button', { name: 'Kitchen stock' }).click();
  await expect(page.locator('.ko-grid')).toContainText('Rice');
  await page.locator('.ko form select').first().selectOption('Production');
  await expect(page.getByPlaceholder('Batch', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
});

test('breakfast portions and the four detailed kitchen reports use the selected outlet', async ({
  page,
}) => {
  await setup(page, 'kitchen');
  const today = '2027-01-01',
    zone = 'Africa/Lagos',
    placed = today + 'T10:00:00Z';
  let food: object[] = [];
  await page.route('**/outlet/*/kitchen-operations*', (r) => {
    if (r.request().method() === 'POST') {
      const { note, value, scope } = r.request().postDataJSON();
      expect(scope.from).toBe(today);
      food = [{ id: 'qa', created: placed, name: 'Cook', detail: { note, value } }];
      return r.fulfill({ json: { saved: true } });
    }
    return r.fulfill({ json: { food, today, zone, rights: { production: true } } });
  });
  await page.goto('/kds?stage=placed');
  const availability = page.getByRole('button', { name: 'Breakfast availability' });
  await expect(availability).toHaveAttribute('title', 'Breakfast availability');
  await availability.click();
  await page.getByLabel('Breakfast dish').fill('Pancakes');
  await page.getByLabel('Portions available').fill('15');
  await page.getByRole('button', { name: 'Add dish' }).click();
  await expect(page.getByText(/15 portions available/)).toBeVisible();
  await page.locator('.ko-grid').getByText('Edit').click();
  await page.getByLabel('Portions available').fill('0');
  await page.getByRole('button', { name: 'Update portions' }).click();
  await expect(page.getByText('Sold out', { exact: true })).toBeVisible();
  const amounts = {
    items: 100000,
    service: 5000,
    tip: 0,
    credit: 0,
    vat: 7000,
    total: 105000,
    due: 0,
  };
  await page.route('**/outlet/*/kds-daily*', (r) =>
    r.fulfill({
      json: {
        today,
        zone,
        day: today,
        property: 'Hotel',
        outlet: 'Kitchen',
        issued: placed,
        tickets: 1,
        incoming: 1,
        executive: 0,
        items: [],
        stages: { Ready: 1 },
        transactions: [
          {
            number: 'QA-1',
            placed,
            incoming: true,
            split: true,
            origin: 'Inner Bar',
            stage: 'ready',
            lines: [{ name: 'Stew', qty: 2, ...amounts }],
            ...amounts,
          },
        ],
        breakfast: { meals: [{ meal: 'Oats', status: 'served', qty: 2 }], charges: [] },
      },
    }),
  );
  await page.goto('/kds?stage=daily');
  await expect(page.locator('.kd-outlets')).toContainText('Inner Bar');
  await expect(page.locator('.kd-outlets')).toContainText('1,050.00');
  await page.locator('.kd-tabs button').nth(1).click();
  await expect(page.locator('.kd-outlets')).toContainText('Service charge');
  await expect(page.locator('.kds-daily')).not.toContainText('Incoming split');
  for (const [name, content] of [
    ['Orders only', 'From Inner Bar'],
    ['Ticket breakdown', '2 × Stew'],
    ['Items sold only', '1,050.00'],
    ['Breakfast report', 'Oats'],
  ] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('table', { name })).toContainText(content);
    if (name === 'Items sold only') await expect(page.locator('.item-metrics dd')).toHaveCount(6);
    await fits(page);
  }
});

test('bulk kitchen review advances only the selected stage and preserves allergy review', async ({
  page,
}) => {
  const f = await setup(page, 'kitchen');
  f.state.tickets.push(
    ...['A', 'B'].map((id) => ({
      ...structuredClone(f.state.tickets[1]),
      id,
      number: id,
      status: 'placed',
    })),
  );
  await page.goto('/kds');
  const select = page.getByLabel('Select tickets on this page');
  await expect(page.getByLabel('Select ticket K-101')).toHaveAttribute('title', /Print only/);
  await select.check();
  await page.getByRole('button', { name: 'Accept (2)' }).click();
  const modal = page.getByRole('dialog', { name: 'Review selected tickets' });
  await expect(modal).toContainText('#A');
  await expect(modal).not.toContainText('K-102');
  await modal.getByText('Cancel').click();
  expect(f.writes.filter((w) => w.path.endsWith('/accept'))).toHaveLength(0);
  await page.getByRole('button', { name: 'Accept (2)' }).click();
  await modal.getByText('Confirm accept').click();
  await expect(page.getByText('Accept · 2 of 2 confirmed.')).toBeVisible();
  await select.check();
  await page.getByText('Start preparing (3)').click();
  await modal.getByText('Confirm start preparing').click();
  await expect(page.getByText('Start preparing · 3 of 3 confirmed.')).toBeVisible();
  await select.check();
  await page.getByText('Mark ready (4)').click();
  await expect(modal).toContainText('every station');
  await modal.getByText('Confirm mark ready').click();
  await expect(page.getByText('Mark ready · 4 of 4 confirmed.')).toBeVisible();
  expect(f.state.tickets.map((t) => t.number)).toEqual(['K-101']);
  expect(f.writes.filter((w) => /\/(status|accept)$/.test(w.path))).toHaveLength(9);
});

test('bulk actions skip changed tickets, surface partial failures and never replay', async ({
  page,
}) => {
  const f = await setup(page, 'kitchen');
  f.state.tickets.push(
    { ...structuredClone(f.state.tickets[1]), id: 'blocked', number: 'K-104' },
    { ...structuredClone(f.state.tickets[1]), id: 'ok', number: 'K-105' },
  );
  await page.route('**/orders/blocked/status', (r) =>
    r.fulfill({ status: 403, json: { error: { message: 'Forbidden' } } }),
  );
  await page.goto('/kds');
  await page.getByLabel('Select tickets on this page').check();
  await page.getByText('Start preparing (3)').click();
  f.state.tickets[1].revision++;
  await page.getByText('Confirm start preparing').click();
  const feedback = page.getByRole('alert').filter({ hasText: '1 of 3 confirmed' });
  await expect(feedback).toContainText('K-102 changed');
  await expect(feedback).toContainText('K-104 declined');
  expect(f.writes.filter((w) => w.path.endsWith('/status')).map((w) => w.path)).toEqual([
    '/api/v1/staff/orders/ok/status',
  ]);
});

test('bulk actions respect whole-ticket access and page boundaries', async ({ page }) => {
  const f = await setup(page, 'kitchen');
  f.state.tickets = Array.from({ length: 12 }, (_, i) => ({
    ...structuredClone(f.state.tickets[1]),
    id: 'bulk' + i,
    number: 'BK-' + i,
  }));
  await page.goto('/kds');
  await page.getByLabel('Select tickets on this page').check();
  await expect(page.getByText('Start preparing (10)')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Clear selection')).toHaveCount(0);
  await page.getByLabel('Select tickets on this page').check();
  await expect(page.getByText('Start preparing (2)')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search kitchen tickets' }).fill('BK-1');
  await expect(page.getByText('Clear selection')).toHaveCount(0);
});

test('items and routing shows three lines, then hover and tap reveal all stations', async ({
  page,
}) => {
  const f = await setup(page, 'kitchen');
  f.state.tickets[0].items.push({
    ...item('third'),
    menuItemSnapshot: { ...item('third').menuItemSnapshot, name: 'Third dish' },
  });
  f.state.tickets[1].items.push(
    ...['four', 'five', 'six'].map((id) => ({
      ...item(id),
      menuItemSnapshot: { ...item(id).menuItemSnapshot, name: id + ' meal' },
    })),
  );
  await page.goto('/kds');
  await expect(page.locator('td.kds-items').filter({ hasText: 'Third dish' })).toHaveCount(1);
  const preview = page.getByRole('button', { name: 'Show all items K-102' });
  await preview.hover();
  const box = page.getByRole('region', { name: 'All items K-102' });
  await expect(box).toContainText('six meal');
  await expect(box).toContainText('Cold');
  await preview.click();
  await page.mouse.move(5, 5);
  await expect(box).toBeVisible();
  await preview.press('Escape');
  await expect(box).toHaveCount(0);
});

test('bulk printing issues one browser PDF with selected, filtered, reprint and preparation options', async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await setup(page, 'kitchen');
  const { PDFDocument } = await import('../apps/staff/node_modules/pdf-lib/cjs/index.js');
  const doc = await PDFDocument.create();
  doc.addPage([216, 480]);
  const body = Buffer.from(await doc.save());
  f.state.tickets.push(
    ...Array.from({ length: 11 }, (_, n) => ({
      ...structuredClone(f.state.tickets[1]),
      number: 'POOL-' + n,
      id: 'pool-' + n,
    })),
  );
  const prints: URL[] = [];
  await page.route('**/print/*?*', (r) => {
    const u = new URL(r.request().url());
    prints.push(u);
    return r.fulfill({
      contentType: 'application/pdf',
      body,
      headers: { 'X-Order-Copy': u.searchParams.get('reprint') || '0' },
    });
  });
  await page.route('**/outlet/*/kds-daily*', (r) =>
    r.fulfill({
      json: {
        day: '2027-01-01',
        today: '2027-01-01',
        zone: 'Africa/Lagos',
        property: 'Test Hotel',
        outlet: 'Restaurant',
        issued: new Date().toISOString(),
        paper: '80mm',
        breakfast: null,
      },
    }),
  );
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto('/kds');
  async function output(label: string, pages: number) {
    await page.getByRole('button', { name: 'Bulk print', exact: true }).click();
    const review = page.getByRole('dialog', { name: 'Bulk print tickets' });
    await review.getByRole('button', { name: new RegExp('^' + label, 'i') }).click();
    const download = page.waitForEvent('download');
    await review.locator('footer button').last().click();
    const file = await download;
    const bytes = await (await import('node:fs/promises')).readFile(await file.path());
    const merged = await PDFDocument.load(bytes);
    if (pages) expect(merged.getPageCount()).toBe(pages);
    else expect(merged.getTitle()).toContain('KITCHEN PREPARATION LIST');
  }
  await page.getByLabel('Select ticket K-101').check();
  await output('Print selected tickets', 2);
  expect(prints.map((u) => u.searchParams.get('document'))).toEqual(['kot', 'bot']);
  await page.getByLabel('Select ticket K-101').check();
  await output('Reprint selected tickets', 2);
  expect(prints.slice(-2).every((u) => u.searchParams.get('reprint') === '1')).toBeTruthy();
  await page.getByRole('searchbox', { name: 'Search kitchen tickets' }).fill('POOL-');
  await output('Print all filtered tickets', 11);
  expect(prints.slice(4).every((u) => u.pathname.includes('/pool-'))).toBeTruthy();
  await output('Print consolidated preparation list', 0);
  expect(prints).toHaveLength(15);
  expect(f.writes.filter((w) => w.path.includes('/orders/'))).toHaveLength(0);
});
test('kitchen period selector requests the staff shift window and hotel calendar bounds', async ({
  page,
}) => {
  await setup(page, 'kitchen');
  const periods: URLSearchParams[] = [];
  const from = '2027-01-01T08:00:00Z',
    to = '2027-01-02T10:00:00Z';
  await page.route('**/outlet/*/kds-daily*', (r) => {
    const params = new URL(r.request().url()).searchParams;
    periods.push(params);
    return r.fulfill({
      json: {
        from,
        to,
        day: '2027-01-01',
        today: '2027-01-01',
        property: 'Test Hotel',
        outlet: 'Restaurant',
        zone: 'Africa/Lagos',
        issued: from,
        paper: '80mm',
        transactions: [],
        items: [],
        tickets: 0,
        stages: {},
        staffShifts: [{ id: 'a1', name: 'QA cashier', role: 'cashier', from, to }],
        shiftLabel: params.get('period'),
      },
    });
  });
  await page.goto('/kds?stage=daily');
  const picker = page.getByLabel('Report period');
  await expect(picker.locator('option').first()).toHaveText('My shift');
  const formats = page.locator('.kd-tabs button');
  await expect(formats).toHaveText([
    'Full report',
    'Without transactions',
    'Orders only',
    'Items sold only',
    'Ticket breakdown',
    'Breakfast report',
    'Kitchen production report',
  ]);
  await expect(formats.last()).toBeEnabled();
  const styles = await formats.evaluateAll((buttons) =>
    buttons.map((b) => [
      b.querySelector('svg')!.innerHTML,
      getComputedStyle(b).getPropertyValue('--tone'),
    ]),
  );
  for (const i of [0, 1]) expect(new Set(styles.map((s) => s[i])).size).toBe(7);
  await expect(page.locator('.kd-tools > .kitchen-connection:last-child')).toBeVisible();
  for (const width of [1366, 768, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await fits(page);
    if (process.env.KITCHEN_SCREENSHOTS)
      await page.screenshot({
        path: process.env.KITCHEN_SCREENSHOTS + '/report-' + width + '.png',
      });
  }

  for (const key of [
    'shift',
    'staff',
    'last_shift',
    'today',
    'week',
    'month',
    'quarter',
    'year',
    'range',
  ]) {
    await picker.selectOption(key);
    if (['shift', 'staff', 'last_shift'].includes(key))
      await expect.poll(() => periods.at(-1)?.get('period')).toBe(key);
    if (key === 'staff') expect(periods.at(-1)?.get('shiftId')).toBe('a1');
    if (key === 'week') await expect.poll(() => periods.at(-1)?.get('day')).toBe('2026-12-27');
  }
  await page.getByLabel('Report date').fill('2026-12-20');
  await page.getByLabel('Through').fill('2026-12-30');
  await expect.poll(() => periods.at(-1)?.get('through')).toBe('2026-12-30');
});

test('routed kitchen orders share the register and label search without acting on the parent bill', async ({
  page,
}) => {
  const f = await setup(page, 'kitchen');
  const t = f.state.tickets[1]!;
  Object.assign(t, {
    status: 'placed',
    split: true,
    clockState: 'Not paid',
    route: {
      destination: 'receiving',
      property: 'hotel',
      origin: 'Pool Bar',
      section: 'food',
      printState: 'pending',
    },
  });
  Object.assign(f.state.tickets[2]!, { clockState: 'Paid' });
  const actions: unknown[] = [];
  await page.route('**/pos-operations/hotel/tickets/accepted', (r) => {
    const body = r.request().postDataJSON();
    actions.push(body);
    t.status = 'accepted';
    return r.fulfill({ json: {} });
  });
  await page.goto('/kds');
  const search = page.getByRole('searchbox', { name: 'Search kitchen tickets', exact: true });
  await search.fill('paid');
  const rows = page.locator('.kds-list tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('K-103');
  for (const term of ['not paid', 'pool bar', 'split order']) {
    await search.fill(term);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('K-102');
  }
  await rows
    .first()
    .getByRole('button', { name: /Accept ticket/ })
    .click();
  await expect.poll(() => actions).toEqual([{ action: 'accept', revision: 2 }]);
  expect(f.writes).toEqual([]);
});

test('desktop kitchen uses an in-app reason for single and bulk reprints', async ({ page }) => {
  const f = await setup(page, 'kitchen');
  const t = f.state.tickets[1]!;
  Object.assign(t, {
    route: {
      property: propertyId,
      destination: outletId,
      origin: 'Pool Bar',
      section: 'food',
      printState: 'sent',
    },
  });
  const requests: any[] = [];
  await page.route('**/pos-operations/*/tickets?receiver=*', (r) =>
    r.fulfill({
      json: {
        tickets: [
          {
            ...t,
            stage: 'accepted',
            destination: outletId,
            origin: 'Pool Bar',
            receiving: 'Restaurant',
            work: true,
            section: 'food',
            print_state: 'sent',
            change: 'NEW',
            lines: [{ qty: 1, name: 'Soup', options: [], allergens: [], notes: '' }],
          },
        ],
      },
    }),
  );
  await page.route('**/pos-operations/*/tickets/accepted', (r) => {
    requests.push(r.request().postDataJSON());
    return r.fulfill({ json: {} });
  });
  await page.route('**/mobile/printing/*/templates', (r) =>
    r.fulfill({
      json: {
        version: 1,
        propertyId,
        outletId,
        revision: 1,
        design: 'signature',
        name: 'Test Hotel',
        zone: 'Africa/Lagos',
        margin: 3,
        contact: {},
        rules: [],
        automatic: { sales: true, kitchen: true, bar: false },
        documents: [
          {
            kind: 'kot',
            paper: '76mm',
            logo: false,
            contact: false,
            staff: true,
            font: 'standard',
            spacing: 'normal',
            footer: '',
            copies: 1,
          },
        ],
      },
    }),
  );
  await page.addInitScript(() => {
    Object.assign(window, {
      hotelPOS: {
        version: '1.0.0-rc.48.391',
        practice: false,
        read: (k: string) => sessionStorage.getItem(k),
        write: () => true,
        keys: () => [],
        printers: async () => ['Xprinter XP-80'],
        print: async (bytes: ArrayBuffer, ref: string) => {
          if (ref.startsWith('K-102')) {
            sessionStorage.setItem(
              ref,
              new TextDecoder().decode(new Uint8Array(bytes).slice(0, 5)),
            );
          }
          return 'Submitted to Windows';
        },
        jobs: async () => [],
        checkPrint: async () => [],
        onHeaderLayout: () => () => {},
        headerLayout: () => null,
        attention: async () => {},
        lock: () => {},
        onLock: () => () => {},
      },
    });
    sessionStorage.setItem(
      'hotelqr.staff.user',
      JSON.stringify({
        id: 'fixture-owner',
        name: 'Fixture Owner',
        roles: [{ propertyId: '11111111-1111-4111-8111-111111111111', role: 'kitchen' }],
      }),
    );
  });

  await page.addInitScript(() => {
    window.prompt = () => {
      throw Error('prompt() is not supported.');
    };
  });
  await page.goto('/kds?outletId=' + outletId + '&stage=accepted');
  const print = page.getByRole('button', { name: 'Print ticket K-102' });
  await print.click();
  const dialog = page.getByRole('dialog', { name: 'Reprint kitchen tickets' });
  const confirm = dialog.getByRole('button', { name: 'Confirm reprint' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(requests).toEqual([]);
  for (const bulk of [false, true]) {
    if (bulk) {
      await page.getByLabel('Select ticket K-102').check();
      await page.getByRole('button', { name: 'Bulk print', exact: true }).click();
      const menu = page.getByRole('dialog', { name: 'Bulk print tickets' });
      await menu.getByRole('button', { name: /^Reprint selected tickets/i }).click();
      await menu.locator('footer button').last().click();
    } else await print.click();
    await dialog.getByLabel('Reason', { exact: true }).fill('Reprint damaged slip');
    await page.getByRole('option', { name: 'Reprint damaged slip', exact: true }).click();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(requests.splice(0)).toEqual([
      { action: 'reprint', revision: 2, reason: 'Reprint damaged slip' },
      { action: 'sent', revision: 2 },
    ]);
    expect(await page.evaluate(() => sessionStorage.getItem('K-102-KOT-v2'))).toBe('%PDF-');
  }
});
test('split history groups shared bills without double counting and searches labels', async ({
  page,
}) => {
  await setup(page, 'kitchen');
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.route('**/pos-operations/*/tickets*', (r) => {
    const url = new URL(r.request().url());
    const history = url.searchParams.has('period');
    return r.fulfill({
      json: {
        enabled: true,
        outlets: [{ id: outletId, name: 'Restaurant' }],
        tickets: history
          ? [1, 2, 3].map((i) => ({
              id: String(i),
              order_id: i === 3 ? 'cancel' : 'bill',
              number: i === 3 ? 'VOID-2' : 'SALE-1',
              source: secondOutlet,
              origin: 'Garden Bar',
              destination: outletId,
              receiving: 'Restaurant',
              location: 'Table 7',
              stage: i === 3 ? 'cancelled' : 'ready',
              placedAt: '2027-01-01T09:00:00Z',
              clockState: 'Paid',
              lines: [{ qty: i, name: i === 1 ? 'Soup' : 'Yam', options: [] }],
              transaction:
                i === 3
                  ? undefined
                  : {
                      items: 500000,
                      service: 0,
                      vat: 0,
                      credit: 0,
                      tip: 0,
                      due: 0,
                      total: 500000,
                      currency: 'NGN',
                    },
            }))
          : [],
        report: {
          zone: 'Africa/Lagos',
          range:
            url.searchParams.get('period') === 'last_shift'
              ? null
              : { start: '2027-01-01T07:00:00Z', end: '2027-01-02T07:00:00Z', kind: 'current' },
        },
      },
    });
  });
  await page.goto('/split-orders?propertyId=' + propertyId);
  const root = page.locator('.split-history');
  await expect(root.locator('.sh-stats strong')).toHaveText(['1', '3', /10,000/, /0.00/], {
    timeout: 8000,
  });
  await expect(root.locator('tbody th')).toHaveText('Garden Bar');
  await root.getByLabel('Group outlets').selectOption('destination');
  await expect(root.locator('tbody th')).toHaveText('Restaurant');
  const search = root.getByRole('searchbox');
  await search.fill('soup');
  await expect(root.locator('summary')).toHaveCount(1);
  await root.locator('summary').click();
  await expect(root.getByText(/VAT ·/)).toBeVisible();
  await search.fill('paid');
  await expect(root.locator('summary')).toHaveCount(3);
  await fits(page);
  await root.getByLabel('Period').selectOption('last_shift');
  await expect(root.getByText(/No shift found/)).toBeVisible();
  await root.getByText('Ticket actions').click();
  await expect(page.getByText('Split report', { exact: true })).toBeVisible();
});
