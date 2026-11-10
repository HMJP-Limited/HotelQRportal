import type { Page } from '@playwright/test';
import { adminFixture, propertyId } from './administration-fixture.js';
export const outletId = '88888888-8888-4888-8888-888888888888';
export async function studioFixture(page: Page) {
  const base = await adminFixture(page);
  const property = {
    ...base.property,
    updatedAt: '2026-11-10T10:00:00.000Z',
    branding: {
      primaryColor: '#155e45',
      primaryForegroundColor: '#ffffff',
      surfaceColor: '#f3f1e9',
      guestExperience: {
        default: { design: 'express' } as any,
        outletOverrides: {} as Record<string, any>,
      },
    },
    outlets: [{ id: outletId, nameI18n: { en: 'Palm Court' } }],
  };
  const integration = { ...base.integration };
  const items = Array.from({ length: 12 }, (_, index) => ({
    id: `77777777-7777-4777-8777-${String(index + 1).padStart(12, '0')}`,
    sku: `DISH-${index + 1}`,
    baseNameI18n: { en: `Dish ${index + 1}`, fr: `Plat ${index + 1}` },
    imageUrl: index % 2 === 0 ? 'https://photos.example.test/dish.png' : null,
  }));
  const state = {
    dashboard: 'slate_operations',
    auth: 'aura',
    design: 'signature_evergreen',
    revision: 0,
    propertyRevision: 0,
  };
  const attempts: Array<{ path: string; method: string; body: any }> = [];
  let failSave = false,
    failPreview = false,
    failRead = false,
    failMenu = false,
    hold = false;
  let release: (() => void) | undefined;
  await page.route('https://photos.example.test/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#dce7d5"/><circle cx="200" cy="150" r="100" fill="#8ca678"/></svg>',
    }),
  );
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (request.method() !== 'GET') {
      const body = request.postDataJSON() ?? {};
      attempts.push({ path, method: request.method(), body });
      if (hold)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      if (failSave)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Settings could not be saved' } },
        });
      if (path.endsWith('/auth-appearance')) {
        state.auth = body.theme;
        return route.fulfill({ json: { theme: state.auth } });
      }
      if (path.endsWith('/appearance')) {
        state.dashboard = body.theme;
        return route.fulfill({ json: { theme: state.dashboard } });
      }
      if (path.endsWith('/integrations')) {
        Object.assign(integration, body);
        return route.fulfill({ json: integration });
      }
      if (path.endsWith('/qr-design')) {
        if (body.expectedRevision !== state.revision)
          return route.fulfill({
            status: 409,
            json: { error: { message: 'The QR design changed. Reload before saving.' } },
          });
        state.design = body.design;
        state.revision++;
        return route.fulfill({
          json: { propertyId, activeDesign: state.design, revision: state.revision },
        });
      }
      if (path.endsWith('/guest-experience')) {
        if (body.expectedUpdatedAt !== property.updatedAt)
          return route.fulfill({
            status: 409,
            json: { error: { message: 'Hotel settings changed. Reload the saved design.' } },
          });
        if (body.outletId) {
          if (body.settings)
            property.branding.guestExperience.outletOverrides[body.outletId] = body.settings;
          else delete property.branding.guestExperience.outletOverrides[body.outletId];
        } else property.branding.guestExperience.default = body.settings;
        state.propertyRevision++;
        property.updatedAt = new Date(
          Date.UTC(2026, 10, 10, 10, 0, state.propertyRevision),
        ).toISOString();
        return route.fulfill({ json: property });
      }
      if (path.includes('/admin/menu-items/')) {
        const item = items.find((item) => path.endsWith(item.id));
        if (item) Object.assign(item, body);
        return route.fulfill({ json: item ?? {} });
      }
      return route.fallback();
    }
    if (path.endsWith('/superadmin/overview'))
      return route.fulfill({
        json: {
          scope: { mode: 'single_hotel', properties: 1 },
          navigation: { staffPortalOrigin: 'https://staff.example.test' },
          metrics: {},
          properties: [property],
          recentOrders: [],
          recentAudit: [],
        },
      });
    if (path.endsWith('/auth/branding'))
      return route.fulfill({
        json: {
          hotelName: property.name,
          revision: 1,
          authLogoWidth: 180,
          logoUrl: null,
          logoDarkUrl: null,
          iconUrl: null,
          faviconUrl: null,
        },
      });
    if (path.endsWith('/qr-design/preview'))
      return route.fulfill(
        failPreview
          ? { status: 503, json: { error: { message: 'Preview unavailable' } } }
          : {
              json: {
                design: url.searchParams.get('design'),
                svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592"><rect width="420" height="592" fill="#0b342f"/><rect x="90" y="180" width="240" height="240" fill="white"/><text x="50" y="70" fill="white">Hotel card sample</text></svg>',
              },
            },
      );
    if (path.endsWith('/qr-design'))
      return route.fulfill(
        failRead
          ? { status: 503, json: { error: { message: 'Settings unavailable' } } }
          : { json: { propertyId, activeDesign: state.design, revision: state.revision } },
      );
    if (path.endsWith('/auth-appearance'))
      return route.fulfill(
        failRead
          ? { status: 503, json: { error: { message: 'Settings unavailable' } } }
          : { json: { theme: state.auth } },
      );
    if (path.endsWith('/appearance'))
      return route.fulfill(
        failRead
          ? { status: 503, json: { error: { message: 'Settings unavailable' } } }
          : { json: { theme: state.dashboard } },
      );
    if (path.endsWith('/integrations'))
      return route.fulfill(
        failRead
          ? { status: 503, json: { error: { message: 'Settings unavailable' } } }
          : { json: { ...integration, id: 'config-record', updatedAt: property.updatedAt } },
      );
    if (path.endsWith(`/properties/${propertyId}`))
      return route.fulfill(
        failRead
          ? { status: 503, json: { error: { message: 'Settings unavailable' } } }
          : { json: property },
      );
    if (path.endsWith('/admin/menu-items'))
      return route.fulfill(
        failMenu
          ? { status: 503, json: { error: { message: 'Catalog unavailable' } } }
          : { json: items },
      );
    return route.fallback();
  });
  return {
    property,
    integration,
    items,
    state,
    attempts,
    failSave: (v: boolean) => {
      failSave = v;
    },
    failPreview: (v: boolean) => {
      failPreview = v;
    },
    failRead: (v: boolean) => {
      failRead = v;
    },
    failMenu: (v: boolean) => {
      failMenu = v;
    },
    hold: (v: boolean) => {
      hold = v;
    },
    release: () => release?.(),
  };
}
