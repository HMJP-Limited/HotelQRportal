import type { Page } from '@playwright/test';

export const propertyId = '11111111-1111-4111-8111-111111111111';
export const outletId = '22222222-2222-4222-8222-222222222222';
export const dishId = '33333333-3333-4333-8333-333333333333';
export async function fixture(page: Page, role = 'group_admin') {
  await page.routeWebSocket('**/socket.io/**', (socket) => socket.close());
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  const reads: string[] = [];
  const property = {
    id: propertyId,
    name: 'Ternopil Test Hotel',
    baseCurrency: 'NGN',
    timeZone: 'Africa/Lagos',
    locale: 'en-NG',
    allergenStandard: 'custom',
    allergenTags: ['milk'],
    branding: null,
    currencyDisplay: null,
    retentionPolicy: null,
    mobileCode: null,
    reservationUrl: null,
    outlets: [],
    _count: { rooms: 1, menuItems: 1 },
  };
  const outlets = [
    {
      id: outletId,
      propertyId,
      nameI18n: { en: 'Palm Court' },
      type: 'restaurant',
      status: 'active',
      isAcceptingOrders: true,
      pausedReason: null,
      leadTimeMinutes: 20,
      minOrderAmount: null,
      maxOrderAmount: null,
      _count: { tables: 1, outletMenuItems: 1 },
    },
  ];
  const dishes = [
    {
      id: dishId,
      propertyId,
      sku: 'RICE',
      baseNameI18n: { en: 'Jollof rice' },
      baseDescI18n: { en: 'Rice and vegetables' },
      isActive: true,
      allergenTags: [],
      dietaryTags: ['vegetarian'],
      categoryId: null,
      category: null,
      translations: [],
      catalogManaged: true,
      catalogOutletId: null,
      basePriceMinor: 150000,
      costPriceMinor: null as number | null,
      revision: 0,
      stockTracked: false,
      stockUnit: 'bottle',
      stockBalances: [],
      outletMenuItems: [
        {
          id: 'binding',
          outletId,
          priceMinor: 150000,
          currency: 'NGN',
          isAvailable: true,
          kitchenStation: 'general',
          availabilityWindows: ['all_day'],
          featured: false,
          sortOrder: 0,
          priceSource: 'legacy',
          priceOverrideMinor: null,
          stockMode: 'shared',
          revision: 0,
        },
      ],
    },
  ];
  const integration = {
    id: 'fixture-config',
    propertyId,
    createdAt: '2026-10-02T00:00:00Z',
    updatedAt: '2026-10-02T00:00:00Z',
    pmsProvider: 'local_ledger',
    pmsCredentialsRef: 'vault://fixture/pms',
    pspProvider: 'paystack',
    pspCredentialsRef: 'vault://fixture/psp',
    printerProvider: 'none',
    printerEndpoint: null,
    printerCredentialsRef: null,
  };
  const firs = {
    provider: 'none',
    mode: 'disabled',
    merchantTin: null,
    credentialsRef: null,
    transmissionSchedule: 'immediate',
  };
  let failOutlet = true;
  await page.addInitScript(
    ({ role, propertyId }) => {
      sessionStorage.setItem('hotelqr.staff.access', 'fixture-token');
      localStorage.setItem(
        'hotelqr.staff.user',
        JSON.stringify({
          id: 'fixture-owner',
          name: 'Fixture Owner',
          email: 'fixture@example.test',
          roles:
            role === 'group_admin'
              ? [
                  { role, propertyId },
                  { role, propertyId: '44444444-4444-4444-8444-444444444444' },
                ]
              : [{ role, propertyId }],
        }),
      );
    },
    { role, propertyId },
  );
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (path.endsWith('/auth-appearance')) return route.fulfill({ json: { theme: 'aura' } });
    if (request.method() !== 'GET') {
      const body = request.postDataJSON() ?? {};
      writes.push({ path, method: request.method(), body });
      if (path.endsWith('/outlets') && failOutlet) {
        failOutlet = false;
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'An outlet with this name already exists.' } }),
        });
        return;
      }
      if (path.endsWith('/outlets')) outlets.push({ ...outlets[0], ...body, id: 'new-outlet' });
      if (path === `/api/v1/admin/menu-items/${dishId}`) Object.assign(dishes[0], body);
      if (path === '/api/v1/admin/product-workspace') {
        for (const product of body.products ?? []) {
          const item = dishes.find((entry) => entry.id === product.menuItemId);
          if (!item) continue;
          if (product.basePriceMinor !== undefined) item.basePriceMinor = product.basePriceMinor;
          if (product.assignedOutletIds !== undefined)
            Object.assign(item, {
              catalogAssignmentMode: 'selected',
              catalogOutletIds: product.assignedOutletIds,
            });
          for (const update of product.outlets ?? []) {
            const binding = item.outletMenuItems.find(
              (entry) => entry.outletId === update.outletId,
            );
            if (!binding) continue;
            const {
              outletId: _outletId,
              expectedRevision: _revision,
              priceMode,
              priceMinor,
              ...settings
            } = update;
            Object.assign(binding, settings);
            if (priceMode)
              Object.assign(binding, {
                priceSource: priceMode,
                priceOverrideMinor: priceMode === 'custom' ? priceMinor : null,
                priceMinor: priceMode === 'custom' ? priceMinor : item.basePriceMinor,
              });
            if (
              binding.priceSource === 'default' ||
              (binding.priceSource === 'legacy' && binding.priceOverrideMinor == null)
            )
              binding.priceMinor = item.basePriceMinor;
            binding.revision++;
          }
          item.revision++;
        }
        return route.fulfill({ json: { products: dishes, updatedProducts: body.products.length } });
      }
      if (path === `/api/v1/admin/menu-items/${dishId}/image`)
        Object.assign(dishes[0], {
          imageUrl: `data:image/webp;base64,${body.data}`,
          imageSourceUrl: body.sourceUrl ?? null,
          revision: Number(body.expectedRevision) + 1,
        });
      if (path.endsWith('/integrations')) Object.assign(integration, body);
      if (path.endsWith('/firs')) Object.assign(firs, body);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          path.endsWith('/qr/generate')
            ? {
                outletId,
                generated: 1,
                cards: [
                  {
                    id: dishId,
                    label: 'Table 1',
                    type: body.type,
                    placement: body.placement,
                    publicRef: 'fixture-public-reference',
                    url: 'https://guest.example.test/r/fixture',
                  },
                ],
                pdfPath: `/api/v1/admin/qr/pdf?outletId=${outletId}&tokenIds=${dishId}`,
              }
            : body,
        ),
      });
      return;
    }
    reads.push(path);
    let body: unknown = [];
    if (path.startsWith('/api/v1/staff/owner-orders/'))
      body = {
        entries: [],
        people: [],
        methods: [],
        zone: property.timeZone,
        hotel: property.name,
        today: '2026-12-27',
        actor: 'fixture-owner',
        admin: role === 'group_admin',
      };
    else if (path.startsWith('/api/v1/staff/promotions/'))
      body = {
        discountOutlets: [],
        campaigns: [],
        baseCurrency: 'NGN',
        timeZone: property.timeZone,
        canManage: role === 'group_admin',
      };
    else if (path.endsWith('/auth/branding'))
      body = {
        hotelName: 'HotelQR',
        authLogoWidth: 156,
        revision: 1,
        logoUrl: null,
        logoDarkUrl: null,
        iconUrl: null,
        faviconUrl: null,
      };
    else if (path.endsWith('/qr-design'))
      body = { propertyId, activeDesign: 'signature_evergreen', revision: 0 };
    else if (path.endsWith('/qr-design/preview'))
      body = {
        design: new URL(request.url()).searchParams.get('design'),
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592"><rect width="420" height="592" fill="#0b342f"/></svg>',
      };
    else if (path.endsWith('/appearance')) body = { theme: 'slate_operations' };
    else if (path.endsWith('/departments'))
      body = {
        lead: ['group_admin', 'property_admin', 'manager'].includes(role),
        crew: [],
        teams: [
          {
            team: 'housekeeping',
            members: [],
            exclusive: [],
            minutes: 15,
            paper: '80mm',
            approval: false,
            automatic: false,
            copies: 1,
            revision: 0,
            gateway: false,
          },
        ],
      };
    else if (path.endsWith('/shift-duty')) {
      const now = new Date();
      body = {
        zone: property.timeZone,
        now: now.toISOString(),
        today: now.toISOString().slice(0, 10),
        state: 'active',
        outlets: [{ id: outletId, name: 'Palm Court' }],
        shift: {
          id: 'fixture-shift',
          startsAt: new Date(now.getTime() - 3600000).toISOString(),
          endsAt: new Date(now.getTime() + 3600000).toISOString(),
        },
        extension: null,
      };
    } else if (path.endsWith('/my-shifts'))
      body = {
        zone: property.timeZone,
        today: new Date().toISOString().slice(0, 10),
        outlets: [
          {
            id: outletId,
            name: 'Palm Court',
            periods: [],
            current: null,
            previous: null,
            ambiguous: [],
            off: [],
          },
        ],
      };
    else if (path.endsWith('/shifts')) body = { timeZone: property.timeZone, shifts: [] };
    else if (path.endsWith('/live')) body = { propertyId, totalInFlight: 0, activeOrders: [] };
    else if (path.endsWith('/finance/dashboard'))
      body = {
        hotel: property,
        day: '2026-12-27',
        today: '2026-12-27',
        series: [],
        stats: [],
        payments: [],
        openDays: [],
        expenses: [],
      };
    else if (path.startsWith('/api/v1/staff/transactions/')) body = { options: [] };
    else if (path.endsWith('/collections')) body = { methods: [], mode: 'disabled', terminals: [] };
    else if (path.endsWith('/notifications')) body = { rows: [] };
    else if (path.endsWith('/team'))
      body = {
        hotel: property,
        full: true,
        manageFull: false,
        managedOutlets: [],
        readOnly: true,
        canTest: false,
        testing: false,
        outlets: [],
        roles: [],
        departments: [],
        titles: [],
        staff: [],
      };
    else if (path.endsWith('/finance/report'))
      body = {
        currency: 'NGN',
        revenueMinor: 0,
        costOfGoodsMinor: 0,
        grossProfitMinor: 0,
        operatingExpenseMinor: 0,
        operatingContributionMinor: 0,
        missingCostLines: 0,
        expenseCount: 0,
        daily: [],
        byCategory: [],
        daily: [],
        budgets: [],
      };
    else if (path.endsWith('/finance/workspace')) body = { properties: [property], outlets };
    else if (path.endsWith('/properties'))
      body = [
        property,
        { ...property, id: '44444444-4444-4444-8444-444444444444', name: 'Second Property' },
      ];
    else if (path.endsWith('/outlets'))
      body = (url.searchParams.get('propertyId') ?? propertyId) === propertyId ? outlets : [];
    else if (path.endsWith('/menu-items')) body = dishes;
    else if (path.endsWith('/outlet-menu'))
      body = [
        {
          id: 'binding',
          menuItemId: dishId,
          menuItem: dishes[0],
          priceMinor: 150000,
          currency: 'NGN',
          isAvailable: true,
          availabilityWindows: ['all_day'],
          featured: false,
          kitchenStation: 'general',
          promotions: [],
          recommendationsFrom: [],
        },
      ];
    else if (path.endsWith('/rooms'))
      body = [
        {
          id: '66666666-6666-4666-8666-666666666666',
          number: '101',
          floor: '1',
          wing: 'East',
          section: 'A',
          directions: 'Near the lift',
        },
      ];
    else if (path.endsWith('/tables'))
      body = [
        {
          id: '77777777-7777-4777-8777-777777777777',
          label: 'Table 1',
          seats: 4,
          section: 'Terrace',
          directions: '',
        },
      ];
    else if (path.endsWith('/sso/status'))
      body = {
        enabled: false,
        issuer: null,
        theme: 'aura',
        hotelName: 'Test Hotel',
        passkeyEnabled: false,
        badgeEnabled: true,
        adminOrigin: 'https://qr-admin.example.test',
      };
    else if (path.endsWith('/auth/badges')) body = [];
    else if (path.endsWith('/integrations/firs')) body = firs;
    else if (path.endsWith('/integrations')) body = integration;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  return { writes, reads, integration };
}
export async function navigate(page: Page, group: string, name: string) {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
    await menu.click();
  const groupButton = page.getByRole('button', { name: group, exact: true });
  if ((await groupButton.count()) && (await groupButton.getAttribute('aria-expanded')) === 'false')
    await groupButton.click();
  await page
    .getByRole('navigation', { name: 'Staff navigation' })
    .getByRole('link', { name, exact: true })
    .click();
}
