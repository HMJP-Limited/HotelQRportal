import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import { STAFF_PORTAL_THEMES } from '../packages/contracts/src/schemas/staff-appearance.js';
import type { RunnerTicket, ServiceRequest } from '../apps/staff/src/features/runner/types.js';
test.setTimeout(60000);
const secondOutlet = '55555555-5555-4555-8555-555555555555',
  userId = 'fixture-owner';
function tickets(): RunnerTicket[] {
  const base: RunnerTicket = {
    id: 'available',
    number: 'D-201',
    status: 'ready',
    readyAt: new Date(Date.now() - 28 * 3600_000).toISOString(),
    claimedByStaff: null,
    routeRank: 2,
    recommendedRunnerId: userId,
    recommendedForCurrentRunner: true,
    notes: 'Keep upright during delivery',
    room: {
      number: '204',
      floor: '2',
      wing: 'East wing',
      section: 'Guest rooms',
      directions: 'Turn right after the lift. Use the guest corridor.',
      mapUrl: 'https://maps.example.test/hotel',
    },
    table: null,
    deliveryProof: null,
    items: [
      {
        id: 'rice',
        quantity: 2,
        outletMenuItemId: 'menu-rice',
        status: 'done',
        menuItemSnapshot: {
          name: 'Jollof rice',
          allergenTags: ['milk'],
          allergenAcknowledgements: ['peanuts'],
          notes: 'No added salt',
        },
      },
      {
        id: 'juice',
        quantity: 1,
        outletMenuItemId: 'menu-juice',
        status: 'done',
        menuItemSnapshot: { name: 'Fresh juice', allergenTags: [] },
      },
    ],
  };
  return [
    base,
    {
      ...structuredClone(base),
      id: 'mine',
      number: 'D-202',
      claimedByStaff: userId,
      routeRank: 1,
      readyAt: new Date(Date.now() - 1200_000).toISOString(),
      room: { ...base.room!, number: '206' },
    },
    {
      ...structuredClone(base),
      id: 'transit',
      number: 'D-203',
      status: 'out_for_delivery',
      claimedByStaff: userId,
      routeRank: 3,
      readyAt: new Date(Date.now() - 600_000).toISOString(),
      room: null,
      table: { label: '12', section: 'Terrace', directions: 'Near the garden doors', mapUrl: null },
    },
    {
      ...structuredClone(base),
      id: 'other',
      number: 'D-204',
      claimedByStaff: 'other-runner',
      recommendedForCurrentRunner: false,
      routeRank: 4,
      room: { ...base.room!, number: '208', mapUrl: 'javascript:alert(1)' },
    },
    {
      ...structuredClone(base),
      id: 'partial',
      number: 'D-205',
      status: 'partial_void',
      claimedByStaff: userId,
      routeRank: 5,
      items: [{ ...base.items[0], status: 'missing' }],
      deliveryExceptions: [
        {
          orderItemId: 'rice',
          type: 'missing',
          status: 'completed',
          reason: 'Not available at handoff',
          substituteSnapshot: null,
        },
      ],
    },
    {
      ...structuredClone(base),
      id: 'pickup',
      number: 'D-206',
      readyAt: null,
      routeRank: 6,
      room: null,
      table: null,
      recommendedRunnerId: undefined,
      recommendedForCurrentRunner: undefined,
    },
  ];
}
async function setup(page: Page, role = 'runner') {
  const f = await fixture(page, role),
    state = {
      theme: 'command_desk',
      tickets: tickets(),
      failure: false,
      requestsFailure: false,
      replacementFailure: false,
      replacements: [
        { id: 'menu-rice', name: 'Jollof rice', allergenTags: ['milk'] },
        { id: 'replacement', name: 'Fresh bread', allergenTags: ['gluten'] },
      ],
      conflict: false,
      uploadFailure: false,
      reads: [] as string[],
      puts: [] as Array<{ headers: Record<string, string>; size: number }>,
      requests: [
        {
          id: 'open-request',
          type: 'towels',
          status: 'open',
          locationLabel: 'Room 204',
          assignedSection: 'East wing',
          assignedStaffId: null,
          details: 'Two extra towels please',
          quantity: 2,
          requestedFor: null,
          createdAt: new Date(Date.now() - 600_000).toISOString(),
        },
        {
          id: 'my-request',
          type: 'bill',
          status: 'claimed',
          locationLabel: 'Table 12',
          assignedSection: 'Terrace',
          assignedStaffId: userId,
          details: 'Bring the printed bill',
          quantity: null,
          requestedFor: null,
          createdAt: new Date(Date.now() - 300_000).toISOString(),
        },
        {
          id: 'other-request',
          type: 'concierge',
          status: 'claimed',
          locationLabel: 'Room 208',
          assignedSection: 'East wing',
          assignedStaffId: 'other-runner',
          details: 'Taxi booking',
          quantity: null,
          requestedFor: new Date(Date.now() + 3600_000).toISOString(),
          createdAt: new Date().toISOString(),
        },
      ] as ServiceRequest[],
    };
  await page.route('**/api/v1/staff/appearance', (r) =>
    r.fulfill({ json: { theme: state.theme } }),
  );
  await page.route('**/api/v1/staff/outlets', (r) =>
    r.fulfill({
      json: [
        { id: outletId, propertyId, nameI18n: { en: 'Palm Court' } },
        {
          id: secondOutlet,
          propertyId,
          nameI18n: { en: 'Garden Bar with a long service outlet name' },
        },
      ],
    }),
  );
  await page.route('**/api/v1/staff/outlet/*/ready-queue', (r) => {
    state.reads.push(r.request().url());
    return r.fulfill(
      state.failure
        ? { status: 503, json: { error: { message: 'Delivery queue unavailable' } } }
        : { json: r.request().url().includes(secondOutlet) ? [] : state.tickets },
    );
  });
  await page.route('**/api/v1/staff/service-requests?*', (r) =>
    r.fulfill(
      state.requestsFailure
        ? { status: 503, json: { error: { message: 'Requests unavailable' } } }
        : {
            json: r.request().url().includes(secondOutlet)
              ? []
              : state.requests.filter((r) => r.status !== 'completed'),
          },
    ),
  );
  await page.route('**/api/v1/staff/outlet/*/replacement-items', (r) => {
    state.reads.push(r.request().url());
    return r.fulfill(
      state.replacementFailure
        ? { status: 503, json: { error: { message: 'Replacements unavailable' } } }
        : {
            json: state.replacements,
          },
    );
  });
  await page.route('**/api/v1/staff/orders/**', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname,
      body = req.postDataJSON() ?? {};
    f.writes.push({ path, method: req.method(), body });
    const ticket = state.tickets.find((t) => path.includes(`/orders/${t.id}/`));
    if (!ticket) return r.fulfill({ status: 404, json: { error: { message: 'Not found' } } });
    if (path.endsWith('/claim')) {
      if (state.conflict) {
        ticket.claimedByStaff = 'other-runner';
        return r.fulfill({
          status: 409,
          json: { error: { message: 'Order is not available to claim' } },
        });
      }
      ticket.claimedByStaff = userId;
    }
    if (path.endsWith('/out')) ticket.status = 'out_for_delivery';
    if (path.endsWith('/delivered'))
      state.tickets = state.tickets.filter((t) => t.id !== ticket.id);
    if (path.endsWith('/delivery-exception')) {
      const item = ticket.items.find((i) => i.id === body.itemId);
      if (item) item.status = body.type;
      ticket.deliveryExceptions ??= [];
      ticket.deliveryExceptions.push({
        orderItemId: body.itemId,
        type: body.type,
        status: 'completed',
        reason: body.reason,
        substituteSnapshot:
          body.type === 'substituted' ? { name: 'Fresh bread', allergenTags: ['gluten'] } : null,
      });
      if (body.type === 'missing') ticket.status = 'partial_void';
    }
    if (path.endsWith('/delivery-proof/upload')) {
      ticket.deliveryProof = { id: 'proof-1', status: 'pending' };
      return r.fulfill({
        json: {
          proofId: 'proof-1',
          uploadUrl: new URL('/proof-store/photo.png', req.url()).href,
          requiredHeaders: { 'content-type': 'image/png' },
        },
      });
    }
    if (path.endsWith('/delivery-proof/confirm'))
      ticket.deliveryProof = { id: 'proof-1', status: 'confirmed' };
    return r.fulfill({ json: { saved: true } });
  });
  await page.route('**/proof-store/*', (r) => {
    const req = r.request();
    state.puts.push({ headers: req.headers(), size: req.postDataBuffer()?.byteLength ?? 0 });
    return r.fulfill({ status: state.uploadFailure ? 503 : 200, body: '' });
  });
  await page.route('**/api/v1/staff/service-requests/*/*', (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    f.writes.push({ path, method: req.method(), body: {} });
    const request = state.requests.find((q) => path.includes(`/${q.id}/`));
    if (request) {
      if (path.endsWith('/claim')) {
        request.status = 'claimed';
        request.assignedStaffId = userId;
      } else request.status = 'completed';
    }
    return r.fulfill({ json: { saved: true } });
  });
  return { ...f, state };
}
const card = (p: Page, number: string) =>
  p.getByRole('article', { name: `Delivery ${number}`, exact: true });
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}
test('deliveries are scoped, searchable, sorted and separated by ownership, destination and issues', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await expect(page.locator('.runner-metric strong')).toHaveText(['6', '2', '3', '3']);
  await expect(page.locator('.delivery-card').first()).toHaveAttribute(
    'aria-label',
    'Delivery D-202',
  );
  await expect(card(page, 'D-201')).toContainText('1d 4h');
  await expect(card(page, 'D-206')).toContainText('Time unavailable');
  await expect(card(page, 'D-206')).toContainText('Available to claim');
  await expect(card(page, 'D-204').getByRole('link', { name: /Property map/ })).toHaveCount(0);
  await page
    .getByRole('group', { name: 'Delivery filters', exact: true })
    .getByRole('button', { name: /^Mine/ })
    .click();
  await expect(page.locator('.delivery-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Destination type', exact: true }).selectOption('table');
  await expect(card(page, 'D-203')).toBeVisible();
  await expect(page.locator('.delivery-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search deliveries', exact: true }).fill('salt');
  await expect(page.locator('.delivery-card')).toHaveCount(6);
  await page.getByRole('searchbox', { name: 'Search deliveries', exact: true }).fill('208');
  await expect(card(page, 'D-204')).toBeVisible();
  await expect(
    card(page, 'D-204').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});
test('claim, dispatch and confirmed delivery preserve the ownership workflow and existing endpoints', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }).click();
  await expect(card(page, 'D-201')).toContainText('Assigned to you');
  await card(page, 'D-201').getByRole('button', { name: 'On the way', exact: true }).click();
  await card(page, 'D-201').getByRole('button', { name: 'Confirm delivery', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('button', { name: 'Mark delivered', exact: true })).toBeDisabled();
  await drawer
    .getByRole('checkbox', { name: 'I confirm the order has reached the guest.', exact: true })
    .check();
  await drawer.getByRole('button', { name: 'Mark delivered', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(card(page, 'D-201')).toHaveCount(0);
  expect(f.writes.map((w) => w.path)).toEqual([
    '/api/v1/staff/orders/available/claim',
    '/api/v1/staff/orders/available/out',
    '/api/v1/staff/orders/available/delivered',
  ]);
});
test('conflicting claims surface the failure and refresh the assigned owner', async ({ page }) => {
  const f = await setup(page);
  f.state.conflict = true;
  await page.goto('/runner');
  await card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not available to claim');
  await expect(card(page, 'D-201')).toContainText('Assigned to another runner');
  await expect(
    card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
});
test('guest calls have an independent accessible view with claim, complete and meaningful filters', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await page.getByRole('tab', { name: /^Deliveries/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /^Guest requests/ })).toBeFocused();
  await expect(page.locator('.runner-request-card')).toHaveCount(3);
  const request = page.getByRole('article', {
    name: 'Request Room 204 Fresh towels requested',
    exact: true,
  });
  await request.getByRole('button', { name: 'Claim request', exact: true }).click();
  await request.getByRole('button', { name: 'Complete request', exact: true }).click();
  await expect(request).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Request ownership', exact: true }).selectOption('mine');
  await expect(page.locator('.runner-request-card')).toHaveCount(1);
  await expect(page.locator('.runner-request-card')).toContainText('Bring the printed bill');
  expect(f.writes.map((w) => w.path)).toEqual([
    '/api/v1/staff/service-requests/open-request/claim',
    '/api/v1/staff/service-requests/open-request/complete',
  ]);
});
test('replacement resolution requires guest allergen consent and records missing items separately', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText('No added salt');
  await drawer.getByRole('button', { name: 'Resolve item', exact: true }).first().click();
  await drawer.getByRole('radio', { name: 'Replacement', exact: true }).check();
  await drawer
    .getByRole('combobox', { name: 'Replacement item', exact: true })
    .selectOption('replacement');
  await drawer
    .getByRole('textbox', { name: 'Guest agreement or reason', exact: true })
    .fill('Guest agreed to fresh bread');
  await expect(
    drawer.getByRole('button', { name: 'Record replacement', exact: true }),
  ).toBeDisabled();
  await drawer.getByRole('checkbox', { name: /I disclosed these allergens/ }).check();
  await drawer.getByRole('button', { name: 'Record replacement', exact: true }).click();
  await expect(drawer).toContainText('Replacement: Fresh bread');
  expect(f.writes.at(-1)?.body).toEqual({
    itemId: 'rice',
    type: 'substituted',
    reason: 'Guest agreed to fresh bread',
    substituteOutletMenuItemId: 'replacement',
    allergenAcknowledgements: ['gluten'],
  });
  await drawer.getByRole('button', { name: 'Resolve item', exact: true }).click();
  await drawer
    .getByRole('textbox', { name: 'Guest agreement or reason', exact: true })
    .fill('Juice was missing from the tray');
  await drawer.getByRole('button', { name: 'Record missing item', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Resume delivery', exact: true })).toBeVisible();
  expect(f.writes.at(-1)?.body).toEqual({
    itemId: 'juice',
    type: 'missing',
    reason: 'Juice was missing from the tray',
    substituteOutletMenuItemId: null,
    allergenAcknowledgements: [],
  });
  await page.keyboard.press('Escape');
  await expect(
    card(page, 'D-202').getByRole('button', { name: 'View delivery D-202', exact: true }),
  ).toBeFocused();
});
test('proof photos validate before upload, preserve failure and confirm only after successful storage upload', async ({
  page,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  const drawer = page.getByRole('dialog'),
    input = drawer.getByLabel('Add delivery photo', { exact: true });
  await input.setInputFiles({
    name: 'wrong.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('wrong'),
  });
  await expect(drawer.getByRole('alert')).toContainText('JPEG, PNG or WebP');
  expect(f.writes).toHaveLength(0);
  f.state.uploadFailure = true;
  await input.setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('photo'),
  });
  await expect(drawer.getByRole('alert')).toContainText('could not be uploaded');
  expect(f.writes.some((w) => w.path.endsWith('/confirm'))).toBe(false);
  f.state.uploadFailure = false;
  await input.setInputFiles({
    name: 'retry.png',
    mimeType: 'image/png',
    buffer: Buffer.from('photo'),
  });
  await expect(drawer.locator('.runner-photo-confirmed')).toHaveText('Delivery photo confirmed');
  expect(f.writes.filter((w) => w.path.endsWith('/upload'))).toHaveLength(2);
  expect(f.writes.filter((w) => w.path.endsWith('/confirm'))).toHaveLength(1);
  expect(f.state.puts).toHaveLength(2);
  expect(f.state.puts[1].headers.authorization).toBeUndefined();
});
test('delivery errors never masquerade as empty data and guest-request errors stay independent', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.failure = true;
  await page.goto('/runner');
  await expect(page.getByRole('alert')).toContainText('Delivery counts are unavailable', {
    timeout: 25000,
  });
  await expect(page.locator('.runner-metric strong')).toHaveText(['—', '—', '—', '3']);
  await expect(page.getByText('Delivery queue is clear', { exact: true })).toHaveCount(0);
  f.state.failure = false;
  await page.getByRole('button', { name: 'Retry deliveries', exact: true }).click();
  await expect(card(page, 'D-201')).toBeVisible();
  f.state.requestsFailure = true;
  await page.getByRole('button', { name: 'Refresh runner workspace', exact: true }).click();
  await page.getByRole('tab', { name: /^Guest requests/ }).click();
  await expect(page.getByRole('alert')).toContainText('Guest requests could not be refreshed', {
    timeout: 25000,
  });
  await expect(page.getByText('No guest requests waiting', { exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /^Deliveries/ }).click();
  await expect(
    card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toBeEnabled();
});
test('open details follow ownership and polling changes without assuming a missing ticket was delivered', async ({
  page,
}) => {
  await page.clock.install();
  const f = await setup(page);
  await page.goto('/runner');
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  const drawer = page.getByRole('dialog');
  f.state.tickets.find((t) => t.id === 'mine')!.claimedByStaff = 'other-runner';
  await page.clock.fastForward(16000);
  await expect(drawer).toContainText('Assigned to another runner');
  await expect(drawer.getByRole('button', { name: 'On the way', exact: true })).toHaveCount(0);
  f.state.tickets = f.state.tickets.filter((t) => t.id !== 'mine');
  await page.clock.fastForward(16000);
  await expect(drawer.getByRole('status')).toContainText('final status has not been confirmed');
  expect(f.writes).toHaveLength(0);
});
test('offline and stale snapshots pause updates until a successful refresh', async ({
  page,
  context,
}) => {
  const f = await setup(page);
  await page.goto('/runner');
  await expect(card(page, 'D-201')).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(
    card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toBeDisabled();
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('You are offline');
  await page.keyboard.press('Escape');
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  f.state.failure = true;
  await page.getByRole('button', { name: 'Refresh runner workspace', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('last successful snapshot', {
    timeout: 25000,
  });
  await expect(
    card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toBeDisabled();
  f.state.failure = false;
  await page.getByRole('button', { name: 'Retry deliveries', exact: true }).click();
  await expect(
    card(page, 'D-201').getByRole('button', { name: 'Claim delivery', exact: true }),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});
test('deep-linked outlet selection and pagination retain full-queue search and honest request limits', async ({
  page,
}) => {
  const f = await setup(page);
  const base = f.state.tickets[0];
  f.state.tickets = Array.from({ length: 27 }, (_, i) => ({
    ...structuredClone(base),
    id: `ticket-${i}`,
    number: `L-${i}`,
    routeRank: i + 1,
  }));
  f.state.requests = Array.from({ length: 100 }, (_, i) => ({
    ...structuredClone(f.state.requests[0]),
    id: `request-${i}`,
    locationLabel: `Room ${i}`,
  }));
  await page.goto('/runner');
  await expect(page.locator('.delivery-card')).toHaveCount(12);
  await page.getByRole('button', { name: /Show 12 more deliveries/ }).click();
  await expect(page.locator('.delivery-card')).toHaveCount(24);
  await page.getByRole('searchbox', { name: 'Search deliveries', exact: true }).fill('L-26');
  await expect(card(page, 'L-26')).toBeVisible();
  await page.getByRole('tab', { name: /^Guest requests/ }).click();
  await expect(page.getByText(/Showing the first 100 active requests returned/)).toBeVisible();
  await expect(page.locator('.runner-request-card')).toHaveCount(12);
  await page.getByRole('searchbox', { name: 'Search guest requests', exact: true }).fill('Room 99');
  await expect(page.locator('.runner-request-card')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Outlet', exact: true }).selectOption(secondOutlet);
  await expect(page).toHaveURL(new RegExp(`outletId=${secondOutlet}`));
  await expect(page.getByText('No guest requests waiting', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Deliveries/ }).click();
  await expect(page.getByText('Delivery queue is clear', { exact: true })).toBeVisible();
});
test('waiters can deliver without unsupported proof or replacement controls; admins retain request monitoring', async ({
  page,
}) => {
  const f = await setup(page, 'waiter');
  await page.goto('/runner');
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('button', { name: 'On the way', exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Resolve item', exact: true })).toHaveCount(0);
  await expect(drawer.getByLabel('Add delivery photo', { exact: true })).toHaveCount(0);
  expect(f.state.reads.some((url) => url.endsWith('/replacement-items'))).toBe(false);
});
test('property administrators monitor guest requests without requesting unsupported delivery access', async ({
  page,
}) => {
  const f = await setup(page, 'property_admin');
  await page.goto('/runner');
  await expect(page.getByRole('tab', { name: /^Guest requests/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('.runner-request-card')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Claim request', exact: true })).toHaveCount(0);
  expect(f.state.reads.some((url) => url.endsWith('/ready-queue'))).toBe(false);
});
test('handoff confirmation is renewed when delivery details change during polling', async ({
  page,
}) => {
  await page.clock.install();
  const f = await setup(page);
  await page.goto('/runner');
  await card(page, 'D-203').getByRole('button', { name: 'Confirm delivery', exact: true }).click();
  const drawer = page.getByRole('dialog'),
    consent = drawer.getByRole('checkbox', {
      name: 'I confirm the order has reached the guest.',
      exact: true,
    });
  await consent.check();
  await expect(drawer.getByRole('button', { name: 'Mark delivered', exact: true })).toBeEnabled();
  f.state.tickets.find((t) => t.id === 'transit')!.items[0].quantity = 3;
  await page.clock.fastForward(16000);
  await expect(consent).not.toBeChecked();
  await expect(drawer.getByRole('button', { name: 'Mark delivered', exact: true })).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
test('replacement-read failures remain actionable and changed allergen disclosures require fresh consent', async ({
  page,
}) => {
  const f = await setup(page);
  f.state.replacementFailure = true;
  await page.goto('/runner');
  await card(page, 'D-202')
    .getByRole('button', { name: 'View delivery D-202', exact: true })
    .click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Resolve item', exact: true }).first().click();
  await drawer.getByRole('radio', { name: 'Replacement', exact: true }).check();
  await expect(drawer.getByRole('alert')).toContainText('Replacement options could not be loaded', {
    timeout: 25000,
  });
  f.state.replacementFailure = false;
  await drawer.getByRole('button', { name: 'Retry replacements', exact: true }).click();
  await drawer
    .getByRole('combobox', { name: 'Replacement item', exact: true })
    .selectOption('replacement');
  await drawer
    .getByRole('textbox', { name: 'Guest agreement or reason', exact: true })
    .fill('Guest agreed to bread');
  const consent = drawer.getByRole('checkbox', { name: /I disclosed these allergens/ });
  await consent.check();
  await expect(
    drawer.getByRole('button', { name: 'Record replacement', exact: true }),
  ).toBeEnabled();
  f.state.replacements[1].allergenTags = ['gluten', 'milk'];
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(
    drawer.getByText('Replacement allergens: gluten, milk', { exact: false }),
  ).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(
    drawer.getByRole('button', { name: 'Record replacement', exact: true }),
  ).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});
for (const theme of STAFF_PORTAL_THEMES)
  test(`${theme.id}: Runner themes and delivery workflows fit desktop, tablet, phone and landscape`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const f = await setup(page);
    f.state.theme = theme.id;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/runner');
    await expect(card(page, 'D-201')).toBeVisible();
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
      await card(page, 'D-202')
        .getByRole('button', { name: 'View delivery D-202', exact: true })
        .click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await drawer.getByRole('button', { name: 'Resolve item', exact: true }).first().click();
      await drawer.getByRole('radio', { name: 'Replacement', exact: true }).check();
      await drawer
        .getByRole('combobox', { name: 'Replacement item', exact: true })
        .selectOption('replacement');
      await drawer
        .getByRole('textbox', { name: 'Guest agreement or reason', exact: true })
        .fill('Guest requested this replacement');
      if ([1440, 320].includes(width))
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(
        card(page, 'D-202').getByRole('button', { name: 'View delivery D-202', exact: true }),
      ).toBeFocused();
      if ([1440, 390, 320].includes(width)) {
        await page.evaluate(() => {
          (document.activeElement as HTMLElement)?.blur();
          scrollTo(0, 0);
        });
        if (process.env.RUNNER_SCREENSHOTS)
          await page.screenshot({
            path: `${process.env.RUNNER_SCREENSHOTS}/${theme.id}-${process.env.STAFF_DESIGN_BROWSER ?? 'chromium'}-${width}.png`,
            fullPage: width === 1440,
          });
      }
      if ([1440, 390].includes(width))
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([]);
      await page.getByRole('tab', { name: /^Guest requests/ }).click();
      await expect(page.locator('.runner-request-card')).toHaveCount(3);
      await fits(page);
      await page.getByRole('tab', { name: /^Deliveries/ }).click();
    }
    expect(errors).toEqual([]);
    expect(f.writes).toHaveLength(0);
  });
