import { expect, type Page } from '@playwright/test';
import { fixture, propertyId, outletId } from '../staff-workspaces-e2e/fixtures.js';
import {
  CreateMenuItemSchema,
  UpdateMenuItemSchema,
  ProductOutletSettingsSchema,
  StockAdjustmentSchema,
  ProductGalleryUpdateSchema,
  ProductImageUploadSchema,
  CreateMenuItemTranslationSchema,
} from '../packages/contracts/src/index.js';
import type { MenuItem, StockBalance } from '../apps/staff/src/features/management/types.js';
export { propertyId, outletId };
export const uuid = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export async function dishFixture(page: Page, theme = 'slate_operations', role = 'group_admin') {
  await fixture(page, role);
  const state = { theme, failNext: false, failRead: '', hold: false };
  const writes: Array<{ path: string; method: string; body: any }> = [],
    reads: string[] = [];
  let release: (() => void) | undefined;
  const properties = [
    {
      id: propertyId,
      name: 'Hotel Library',
      baseCurrency: 'GBP',
      timeZone: 'Africa/Lagos',
      locale: 'en-NG',
      allergenStandard: 'custom',
      allergenTags: ['milk', 'gluten'],
      branding: null,
      currencyDisplay: null,
      retentionPolicy: null,
      mobileCode: null,
      reservationUrl: null,
    },
    { id: uuid(999), name: 'Second Property', baseCurrency: 'GBP', allergenTags: [] },
  ];
  const outlets = [outletId, uuid(800)].map((id, index) => ({
    id,
    propertyId,
    nameI18n: { en: index ? 'Garden Bar' : 'Palm Court' },
    status: 'active',
    type: 'restaurant',
    leadTimeMinutes: 15,
    minOrderAmount: null,
    maxOrderAmount: null,
    _count: { tables: 2, outletMenuItems: 45 },
  }));
  const categories = [
    { id: uuid(700), nameI18n: { en: 'Mains' }, isActive: true },
    { id: uuid(701), nameI18n: { en: 'Drinks' }, isActive: true },
  ];
  const products: MenuItem[] = Array.from({ length: 45 }, (_, index) => ({
    id: uuid(index + 1),
    propertyId,
    sku: `SKU-${String(index + 1).padStart(3, '0')}`,
    baseNameI18n: { en: `Dish ${index + 1}`, fr: `Plat ${index + 1}` },
    baseDescI18n: { en: `Fresh product ${index + 1}`, fr: 'Description conservée' },
    sourceData: { source_group: index < 15 ? 'red' : index < 30 ? 'blue' : 'other' },
    isActive: index % 3 !== 0,
    reviewRequired: index % 3 === 0,
    reviewNote: index % 3 === 0 ? 'Verify the serving size.' : null,
    allergenTags: ['milk'],
    dietaryTags: ['vegetarian'],
    categoryId: index % 7 === 0 ? null : categories[index % 2].id,
    category: index % 7 === 0 ? null : categories[index % 2],
    brand: index % 2 === 0 ? 'Hotel Kitchen' : null,
    packageSize: 'One serving',
    alcoholic: false,
    costPriceMinor: index % 4 === 0 ? null : 5000 + index,
    basePriceMinor: 10000 + index * 100,
    catalogManaged: true,
    catalogOutletId: index % 5 === 0 ? outletId : null,
    stockTracked: index % 2 === 0,
    stockUnit: 'unit',
    revision: 0,
    translations: [
      {
        language: 'fr',
        version: 1,
        status: 'approved',
        name: `Plat ${index + 1}`,
        description: 'Description traduite',
        allergenDisclosure: 'Contient du lait',
      },
    ],
    stockBalances:
      index % 2 === 0
        ? [
            {
              id: uuid(100 + index),
              locationKey: 'shared',
              onHand: 20,
              reserved: 3,
              revision: 0,
              movements: [],
              reservations: [],
            },
          ]
        : [],
    outletMenuItems: outlets
      .filter((o) => index % 5 !== 0 || o.id === outletId)
      .map((o, i) => ({
        id: uuid(200 + index * 2 + i),
        outletId: o.id,
        priceMinor: 10000 + index * 100,
        priceOverrideMinor: null,
        stockMode: i === 1 ? 'outlet' : 'shared',
        revision: 0,
      })),
  }));
  const balances: Record<string, StockBalance[]> = Object.fromEntries(
    products.map((p) => [p.id, p.stockBalances ?? []]),
  );
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname,
      parts = path.split('/'),
      index = parts.indexOf('menu-items'),
      item = index >= 0 ? products.find((p) => p.id === parts[index + 1]) : undefined;
    if (req.method() === 'GET') {
      reads.push(path);
      if (state.failRead && path.endsWith(state.failRead))
        return route.fulfill({ status: 503, json: { error: { message: 'Library unavailable' } } });
      if (path.endsWith('/staff/appearance'))
        return route.fulfill({ json: { theme: state.theme } });
      if (path.endsWith('/admin/properties')) return route.fulfill({ json: properties });
      if (path.endsWith('/admin/outlets'))
        return route.fulfill({
          json: url.searchParams.get('propertyId') === propertyId ? outlets : [],
        });
      if (path.endsWith('/admin/menu-categories'))
        return route.fulfill({
          json: url.searchParams.get('propertyId') === propertyId ? categories : [],
        });
      if (path.endsWith('/admin/menu-items'))
        return route.fulfill({
          json: url.searchParams.get('propertyId') === propertyId ? products : [],
        });
      if (item && path.endsWith('/stock')) return route.fulfill({ json: balances[item.id] ?? [] });
      return route.fallback();
    }
    if (index < 0) return route.fallback();
    const body = req.postDataJSON();
    writes.push({ path, method: req.method(), body });
    if (state.hold)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (state.failNext) {
      state.failNext = false;
      return route.fulfill({
        status: 409,
        json: { error: { message: 'Changed elsewhere. Refresh before retrying.' } },
      });
    }
    if (path.endsWith('/admin/menu-items')) {
      const checked = CreateMenuItemSchema.parse(body);
      products.unshift({
        ...products[0],
        ...checked,
        id: uuid(900),
        translations: [],
        revision: 0,
        stockBalances: [],
        outletMenuItems: [],
      } as MenuItem);
      return route.fulfill({ json: products[0] });
    }
    expect(item).toBeTruthy();
    if (!item) return route.fulfill({ status: 404, json: {} });
    if (path.endsWith('/stock-adjustments')) {
      StockAdjustmentSchema.parse(body);
      const current = balances[item.id].find((b) => b.locationKey === body.locationKey);
      if (body.expectedRevision !== (current?.revision ?? 0))
        return route.fulfill({
          status: 409,
          json: { error: { message: 'Stock changed. Refresh before adjusting it.' } },
        });
      const next = {
        id: current?.id ?? uuid(900),
        locationKey: body.locationKey,
        onHand: (current?.onHand ?? 0) + body.quantity,
        reserved: current?.reserved ?? 0,
        revision: (current?.revision ?? 0) + 1,
        movements: [
          {
            id: uuid(950),
            kind: body.kind,
            quantity: body.quantity,
            reservedDelta: 0,
            reason: body.reason,
            createdAt: '2026-11-11T10:00:00Z',
          },
        ],
        reservations: [],
      };
      balances[item.id] = [
        next,
        ...balances[item.id].filter((b) => b.locationKey !== body.locationKey),
      ];
      item.stockTracked = true;
      item.stockBalances = balances[item.id];
      item.revision = (item.revision ?? 0) + 1;
      return route.fulfill({ json: next });
    }
    if (path.endsWith('/outlet-settings')) {
      ProductOutletSettingsSchema.parse(body);
      const binding = item.outletMenuItems?.find((b) => b.outletId === body.outletId);
      expect(binding).toBeTruthy();
      if (body.expectedRevision !== binding!.revision)
        return route.fulfill({ status: 409, json: { error: { message: 'Outlet changed' } } });
      Object.assign(binding!, body, { revision: binding!.revision + 1 });
      return route.fulfill({ json: binding });
    }
    if (path.endsWith('/translations')) {
      CreateMenuItemTranslationSchema.parse(body);
      const previous = item.translations.filter((t) => t.language === body.language),
        version = Math.max(0, ...previous.map((t) => t.version)) + 1;
      const t = { ...body, version };
      item.translations.push(t);
      return route.fulfill({ json: t });
    }
    if (body.expectedRevision !== (item.revision ?? 0))
      return route.fulfill({
        status: 409,
        json: { error: { message: 'This product changed. Refresh before saving.' } },
      });
    if (path.endsWith('/gallery')) {
      const { photos, imageFit } = ProductGalleryUpdateSchema.parse(body);
      Object.assign(item, {
        imageUrl: photos[0]?.url ?? null,
        imageAlt: photos[0]?.alt ?? '',
        galleryPhotos: photos.slice(1),
        imageFit,
        revision: (item.revision ?? 0) + 1,
      });
      return route.fulfill({ json: { revision: item.revision } });
    }
    if (path.endsWith('/image')) {
      ProductImageUploadSchema.parse(body);
      item.imageUrl = `data:image/webp;base64,${body.data}`;
      item.imageSourceUrl = body.sourceUrl;
      item.revision = (item.revision ?? 0) + 1;
      return route.fulfill({ json: { imageUrl: item.imageUrl, revision: item.revision } });
    }
    UpdateMenuItemSchema.parse(body);
    Object.assign(item, body, { revision: (item.revision ?? 0) + 1 });
    return route.fulfill({ json: item });
  });
  return {
    state,
    products,
    properties,
    categories,
    outlets,
    balances,
    writes,
    reads,
    release: () => release?.(),
  };
}
