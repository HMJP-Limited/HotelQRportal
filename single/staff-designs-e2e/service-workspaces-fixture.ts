import type { Page } from '@playwright/test';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
export { propertyId, outletId };
export const id = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
export async function serviceFixture(page: Page, role = 'group_admin') {
  await fixture(page, role);
  const writes: Array<{ path: string; method: string; body: any }> = [],
    reads: string[] = [];
  const product = (n: number, name: string) => ({
    id: id(n),
    propertyId,
    sku: `SKU-${n}`,
    baseNameI18n: { en: name, fr: `FR ${name}` },
    baseDescI18n: { en: 'Menu product' },
    isActive: true,
    allergenTags: ['milk'],
    dietaryTags: [],
    translations: [],
    catalogManaged: true,
    catalogOutletId: null,
    basePriceMinor: 1299,
  });
  const products = [
    product(1, 'Jollof rice'),
    product(2, 'Fresh juice'),
    product(3, 'Garden salad'),
  ];
  const state = {
    theme: 'command_desk',
    fail: '',
    failNext: false,
    design: 'midnight_brass',
    revision: 3,
    malformedBatch: false,
    downloadFailure: false,
    merges: [] as any[],
    categories: [
      {
        id: id(20),
        parentId: null,
        code: 'food',
        nameI18n: { en: 'Food', fr: 'Nourriture' },
        descriptionI18n: { en: 'Food menu', fr: 'FR food' },
        sortOrder: 0,
        isActive: true,
        _count: { items: 2, children: 1 },
      },
      {
        id: id(21),
        parentId: id(20),
        code: 'mains',
        nameI18n: { en: 'Main dishes' },
        descriptionI18n: null,
        sortOrder: 1,
        isActive: true,
        _count: { items: 1, children: 0 },
      },
    ],
    tables: Array.from({ length: 4 }, (_, i) => ({
      id: id(30 + i),
      label: `T${i + 1}`,
      seats: 4,
      section: i < 2 ? 'Terrace' : 'Lounge',
      directions: 'By the lobby',
      mapUrl: null,
    })),
    rooms: Array.from({ length: 3 }, (_, i) => ({
      id: id(40 + i),
      number: String(101 + i),
      floor: '1',
      wing: 'East',
      section: 'East wing',
      directions: 'Use lift',
    })),
    products,
    bindings: products.slice(0, 2).map((p, i) => ({
      id: id(10 + i),
      menuItemId: p.id,
      priceMinor: i ? 500 : 1299,
      currency: 'GBP',
      isAvailable: true,
      availabilityWindows: ['all_day'],
      featured: !i,
      kitchenStation: i ? 'bar' : 'hot',
      sortOrder: i,
      menuItem: p,
      promotions: [] as any[],
      recommendationsFrom: [] as any[],
    })),
  };
  state.merges.push({
    id: id(50),
    label: 'Lounge party',
    status: 'active',
    createdAt: '2026-11-01T09:00:00Z',
    members: [
      { tableId: id(32), leftAt: null, table: state.tables[2] },
      { tableId: id(33), leftAt: null, table: state.tables[3] },
    ],
  });
  const outlets = [
    {
      id: outletId,
      propertyId,
      nameI18n: { en: 'Palm Court' },
      type: 'restaurant',
      status: 'active',
      isAcceptingOrders: true,
      leadTimeMinutes: 20,
      minOrderAmount: null,
      maxOrderAmount: null,
      _count: { tables: 4, outletMenuItems: 2 },
    },
    {
      id: id(80),
      propertyId,
      nameI18n: { en: 'Rooms' },
      type: 'in_room_dining',
      status: 'active',
      isAcceptingOrders: true,
      leadTimeMinutes: 20,
      minOrderAmount: null,
      maxOrderAmount: null,
      _count: { tables: 0, outletMenuItems: 0 },
    },
  ];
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
          json: {
            error: { message: 'Changed elsewhere. Your entries are retained; review and retry.' },
          },
        });
      }
      if (path.endsWith('/qr/generate')) {
        const targets =
            body.type === 'room'
              ? state.rooms.map((r) => ({ id: r.id, label: 'Room ' + r.number }))
              : body.type === 'table'
                ? state.tables.map((t) => ({ id: t.id, label: 'Table ' + t.label }))
                : [{ id: outletId, label: 'Palm Court' }],
          cards = targets
            .filter((t) => !body.targetIds || body.targetIds.includes(t.id))
            .map((t, i) => ({
              id: id(200 + i),
              label: t.label,
              type: body.type,
              placement: body.placement,
              publicRef: 'public-' + i,
              url: 'https://order.example.test/r/public-' + i,
            }));
        return route.fulfill({
          json: state.malformedBatch
            ? { generated: 99 }
            : {
                outletId: body.outletId,
                generated: cards.length,
                cards,
                pdfPath: `/api/v1/admin/qr/pdf?outletId=${body.outletId}&tokenIds=${cards.map((c) => c.id).join(',')}`,
              },
        });
      }
      if (path.endsWith('/outlet-menu') && req.method() === 'POST') {
        const p = products.find((p) => p.id === body.menuItemId)!;
        state.bindings.push({
          ...state.bindings[0],
          ...body,
          id: id(14),
          menuItem: p,
          promotions: [],
          recommendationsFrom: [],
        });
      } else if (path.includes('/outlet-menu/') && path.endsWith('/promotions')) {
        state.bindings.find((b) => path.includes(b.id))?.promotions.push({ ...body, id: id(60) });
      } else if (path.includes('/outlet-menu/') && path.endsWith('/recommendations')) {
        state.bindings
          .find((b) => path.includes(b.id))
          ?.recommendationsFrom.push({
            id: id(61),
            type: body.type,
            target: state.bindings.find((b) => b.id === body.targetOutletMenuItemId),
          });
      } else if (path.includes('/outlet-menu/')) {
        if (req.method() === 'DELETE')
          state.bindings = state.bindings.filter((b) => !path.endsWith(b.id));
        else Object.assign(state.bindings.find((b) => path.endsWith(b.id)) ?? {}, body);
      } else if (path.includes('/promotions/'))
        for (const b of state.bindings)
          b.promotions = b.promotions.filter((p) => !path.endsWith(p.id));
      else if (path.includes('/recommendations/'))
        for (const b of state.bindings)
          b.recommendationsFrom = b.recommendationsFrom.filter((r) => !path.endsWith(r.id));
      else if (path.endsWith('/menu-categories'))
        state.categories.push({
          ...state.categories[0],
          ...body,
          id: id(70),
          _count: { items: 0, children: 0 },
        });
      else if (path.includes('/menu-categories/'))
        Object.assign(state.categories.find((c) => path.endsWith(c.id)) ?? {}, body);
      else if (path.endsWith('/tables')) state.tables.push({ ...body, id: id(71) });
      else if (path.includes('/tables/'))
        Object.assign(state.tables.find((t) => path.endsWith(t.id)) ?? {}, body);
      else if (path.endsWith('/table-merges'))
        state.merges.push({
          ...body,
          id: id(72),
          status: 'active',
          members: body.tableIds.map((tid: string) => ({
            tableId: tid,
            leftAt: null,
            table: state.tables.find((t) => t.id === tid),
          })),
        });
      else if (path.endsWith('/split')) {
        const m = state.merges.find((m) => path.includes(m.id));
        if (m) m.status = 'dissolved';
      }
      return route.fulfill({ json: { ...body, id: id(99) } });
    }
    reads.push(url.pathname + url.search);
    if (state.fail && path.endsWith(state.fail))
      return route.fulfill({
        status: 503,
        json: { error: { message: 'Temporarily unavailable' } },
      });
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
    if (path.endsWith('/staff/appearance')) return route.fulfill({ json: { theme: state.theme } });
    if (path.endsWith('/admin/properties'))
      return route.fulfill({
        json: [
          {
            id: propertyId,
            name: 'Test Hotel',
            baseCurrency: 'GBP',
            timeZone: 'Africa/Lagos',
            locale: 'en-GB',
          },
        ],
      });
    if (path.endsWith('/admin/outlets') || path.endsWith('/staff/outlets'))
      return route.fulfill({ json: outlets });
    if (path.endsWith('/menu-items')) return route.fulfill({ json: state.products });
    if (path.endsWith('/outlet-menu'))
      return route.fulfill({
        json: url.searchParams.get('outletId') === outletId ? state.bindings : [],
      });
    if (path.endsWith('/rooms')) return route.fulfill({ json: state.rooms });
    if (path.endsWith('/tables'))
      return route.fulfill({
        json: url.searchParams.get('outletId') === outletId ? state.tables : [],
      });
    if (path.endsWith('/menu-categories')) return route.fulfill({ json: state.categories });
    if (path.endsWith('/table-merges'))
      return route.fulfill({
        json: url.searchParams.get('outletId') === outletId ? state.merges : [],
      });
    if (path.endsWith('/qr-design'))
      return route.fulfill({
        json: { propertyId, activeDesign: state.design, revision: state.revision },
      });
    if (path.endsWith('/qr-design/preview'))
      return route.fulfill({
        json: {
          design: state.design,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592"><rect width="420" height="592" fill="#0b342f"/></svg>',
        },
      });
    if (path.endsWith('/qr/pdf') || path.endsWith('/qr/export'))
      return state.downloadFailure
        ? route.fulfill({
            status: 503,
            json: { error: { message: 'Download unavailable. Retry.' } },
          })
        : route.fulfill({
            contentType: path.endsWith('/pdf') ? 'application/pdf' : 'application/zip',
            headers: {
              'content-disposition': `attachment; filename="hotelqr-cards.${path.endsWith('/pdf') ? 'pdf' : 'zip'}"`,
            },
            body: path.endsWith('/pdf') ? '%PDF-fixture' : 'PK-fixture',
          });
    return route.fallback();
  });
  return { state, writes, reads, outlets };
}
