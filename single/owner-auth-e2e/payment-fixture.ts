import type { Page } from '@playwright/test';
import { adminFixture, propertyId } from './administration-fixture.js';
export async function paymentFixture(page: Page) {
  const base = await adminFixture(page);
  const integration = { ...base.integration };
  const firs = {
    mode: 'disabled',
    provider: 'none',
    merchantTin: null as string | null,
    credentialsRef: null as string | null,
    transmissionSchedule: 'immediate',
  };
  const attempts: Array<{ path: string; method: string; body: any }> = [];
  let failSave = false,
    failRead = false,
    hold = false;
  let release: (() => void) | undefined;
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/integrations(?:\/firs)?(?:\?.*)?$/,
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      const data = path.endsWith('/firs') ? firs : integration;
      if (request.method() === 'GET')
        return route.fulfill(
          failRead
            ? { status: 503, json: { error: { message: 'Configuration unavailable' } } }
            : {
                json: {
                  ...data,
                  id: 'integration-record',
                  propertyId,
                  updatedAt: '2026-11-10T11:00:00.000Z',
                },
              },
        );
      const body = request.postDataJSON();
      attempts.push({ path, method: request.method(), body });
      if (hold)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      if (failSave)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Configuration could not be saved' } },
        });
      Object.assign(data, body);
      return route.fulfill({
        json: {
          ...data,
          id: 'integration-record',
          propertyId,
          updatedAt: '2026-11-10T11:01:00.000Z',
        },
      });
    },
  );
  return {
    ...base,
    integration,
    firs,
    attempts,
    failSave: (value: boolean) => {
      failSave = value;
    },
    failRead: (value: boolean) => {
      failRead = value;
    },
    hold: (value: boolean) => {
      hold = value;
    },
    release: () => release?.(),
  };
}
