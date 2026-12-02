import type { Page } from '@playwright/test';
import { adminFixture, propertyId } from './administration-fixture.js';
export const EU14_ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soybeans',
  'milk',
  'tree_nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
];
export const US9_ALLERGENS = [
  'milk',
  'eggs',
  'fish',
  'crustaceans',
  'tree_nuts',
  'peanuts',
  'wheat',
  'soybeans',
  'sesame',
];
export const DEFAULT_RETENTION_POLICY = {
  guestContactDays: 30,
  deliveryProofDays: 30,
  abandonedCartDays: 30,
  pushSubscriptionDays: 90,
  financialRecordDays: 2190,
  auditLogDays: 2555,
};
export const annexId = '66666666-6666-4666-8666-666666666666';
export async function policyFixture(page: Page, archiveCount = 0) {
  const source = await adminFixture(page);
  const first = {
    ...source.property,
    allergensEnabled: true,
    allergenTags: ['milk'],
    retentionPolicy: { ...DEFAULT_RETENTION_POLICY },
  };
  const annex = {
    ...first,
    id: annexId,
    name: 'Annex Hotel',
    allergenStandard: 'us9',
    allergenTags: [...US9_ALLERGENS],
    retentionPolicy: { ...DEFAULT_RETENTION_POLICY, guestContactDays: 14 },
  };
  const archive = (year: number) => ({
    id: `55555555-5555-4555-8555-${String(year).padStart(12, '0')}`,
    calendarYear: year,
    propertyId,
    createdAt: `${year + 1}-01-03T00:00:00.000Z`,
    objectKey: `financial-archives/${propertyId}/${year}/${'very-long-folder-'.repeat(8)}financial-records-v1.json.gz`,
    retainedUntil: `${year + 7}-01-01T00:00:00.000Z`,
    recordCount: year % 2 ? 0 : 2300,
    sizeBytes: 45678,
    sha256: 'a'.repeat(64),
  });
  const previousYear = new Date().getUTCFullYear() - 1;
  const archives = Array.from({ length: archiveCount }, (_, i) => archive(previousYear - 1 - i));
  const attempts: Array<{ path: string; method: string; body: any }> = [];
  let failRead = false,
    failArchiveRead = false,
    failSave = false,
    failArchive = false,
    inUse = false,
    hold = false,
    reads = 0;
  let release: (() => void) | undefined;
  await page.route('**/api/v1/superadmin/overview*', (route) =>
    route.fulfill({
      json: {
        scope: { mode: 'single_hotel', properties: 2 },
        navigation: { staffPortalOrigin: 'https://staff.example.test' },
        metrics: {},
        properties: [first, annex],
        recentOrders: [],
        recentAudit: [],
      },
    }),
  );
  await page.route(
    /\/api\/v1\/admin\/properties\/[a-f0-9-]+(?:\/(?:allergen-policy|retention-policy|financial-archives)(?:\/\d+)?)?$/,
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      const record = path.includes(annexId) ? annex : first;
      if (request.method() === 'GET') {
        reads++;
        if (path.endsWith('/financial-archives'))
          return route.fulfill(
            failArchiveRead
              ? { status: 503, json: { error: { message: 'Archive list unavailable' } } }
              : { json: record.id === annexId ? [] : archives },
          );
        return route.fulfill(
          failRead
            ? { status: 503, json: { error: { message: 'Policy unavailable' } } }
            : { json: record },
        );
      }
      const body = request.postDataJSON() ?? {};
      attempts.push({ path, method: request.method(), body });
      if (hold)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      if (path.includes('/financial-archives/')) {
        if (failArchive)
          return route.fulfill({
            status: 503,
            json: { error: { message: 'Archive storage unavailable' } },
          });
        const year = Number(path.split('/').at(-1));
        const item = archive(year);
        archives.unshift(item);
        return route.fulfill({ status: 201, json: item });
      }
      if (failSave)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unable to save policy' } },
        });
      if (path.endsWith('/allergen-policy')) {
        if (inUse && !body.tags.includes('milk'))
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'ALLERGEN_POLICY_IN_USE',
                message: 'Remove allergens outside the new policy from: DISH-001, MOD-002',
              },
            },
          });
        record.allergensEnabled = body.enabled;
        record.allergenStandard = body.standard;
        record.allergenTags = body.tags;
        return route.fulfill({ json: record });
      }
      record.retentionPolicy = body;
      return route.fulfill({ json: body });
    },
  );
  return {
    first,
    annex,
    archives,
    attempts,
    previousYear,
    reads: () => reads,
    setReadFailure: (value: boolean) => {
      failRead = value;
    },
    setArchiveReadFailure: (value: boolean) => {
      failArchiveRead = value;
    },
    setSaveFailure: (value: boolean) => {
      failSave = value;
    },
    setArchiveFailure: (value: boolean) => {
      failArchive = value;
    },
    setInUse: (value: boolean) => {
      inUse = value;
    },
    hold: (value: boolean) => {
      hold = value;
    },
    release: () => release?.(),
  };
}
