import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { adminFixture, propertyId } from './administration-fixture.js';
export const initial = () => ({
  propertyId,
  revision: 0,
  identity: {
    displayName: 'Ternopil Test Hotel',
    authLogoWidth: 156,
    tagline: 'A considered stay.',
    websiteUrl: 'https://example.invalid',
    email: 'team@example.invalid',
    phone: '+2349000000000',
    address: 'Asaba',
    headingFont: 'cormorant_garamond',
    bodyFont: 'inter',
  },
  palette: {
    primaryColor: '#155e45',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f3f1e9',
  },
  assets: [] as Array<{
    kind: string;
    url: string;
    width: number;
    height: number;
    sizeBytes: number;
    fileName: string;
  }>,
  legacyLogoUrl: null,
});
export const image = readFileSync('config/hotel/brand-assets/seal-icon.png');

export async function brandFixture(page: Page, role = 'group_admin') {
  await adminFixture(page);
  if (role !== 'group_admin')
    await page.addInitScript(() => {
      localStorage.removeItem('hotelqr.owner.user');
      sessionStorage.removeItem('hotelqr.owner.access');
    });
  let reads = 0;
  let readFailure = false,
    saveFailure = false,
    previewFailure = false,
    downloadFailure = false,
    holding = false;
  let releaseSave: (() => void) | undefined;
  const attempts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const state = initial(),
    writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.route(
    (url) =>
      url.pathname.startsWith('/api/v1/') &&
      (url.pathname.includes('/brand') || url.pathname.endsWith('/qr-design/preview')),
    async (route) => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      if (path.endsWith('/auth/branding'))
        return route.fulfill({
          json: {
            hotelName: state.identity.displayName,
            revision: state.revision,
            authLogoWidth: state.identity.authLogoWidth,
            logoUrl:
              state.assets
                .find((a) => a.kind === 'logo')
                ?.url.replace('https://order.example.invalid', '') ?? null,
            logoDarkUrl:
              state.assets
                .find((a) => a.kind === 'logo_dark')
                ?.url.replace('https://order.example.invalid', '') ?? null,
            iconUrl: null,
            faviconUrl:
              state.assets
                .find((a) => a.kind === 'favicon')
                ?.url.replace('https://order.example.invalid', '') ?? null,
          },
        });
      if (path.endsWith('/qr-design/preview') && previewFailure)
        return route.fulfill({ status: 503, json: { error: { message: 'Preview unavailable' } } });
      if (path.endsWith('/qr-design/preview'))
        return route.fulfill({
          json: {
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 592"><rect width="420" height="592" fill="#153e35"/></svg>',
          },
        });
      if (path.startsWith('/api/v1/brand-assets/'))
        return route.fulfill({ body: image, contentType: 'image/png' });
      if (path.endsWith('/kit') && downloadFailure)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Brand kit download unavailable' } },
        });
      if (path.endsWith('/kit'))
        return route.fulfill({
          body: Buffer.from('PK\u0003\u0004brand-kit'),
          contentType: 'application/zip',
          headers: { 'content-disposition': 'attachment; filename="hotelqr-brand-kit.zip"' },
        });
      if (route.request().method() === 'GET' && path.endsWith('/brand')) reads++;
      if (route.request().method() === 'GET' && readFailure)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Brand settings unavailable' } },
        });
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: path.includes(propertyId)
            ? state
            : {
                ...initial(),
                propertyId: '44444444-4444-4444-8444-444444444444',
                identity: { ...state.identity, displayName: 'Second Hotel' },
              },
        });
      const body = route.request().postDataJSON();
      attempts.push({ path, body });
      if (holding)
        await new Promise<void>((resolve) => {
          releaseSave = resolve;
        });
      if (saveFailure)
        return route.fulfill({
          status: 503,
          json: { error: { message: 'Unable to save brand settings' } },
        });
      if (body.expectedRevision !== state.revision)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              message: 'Brand settings changed. Reload the latest brand kit before saving again.',
            },
          },
        });
      writes.push({ path, body });
      state.revision++;
      if (path.includes('/assets/')) {
        const kind = path.split('/').at(-1)!;
        state.assets = state.assets.filter((asset) => asset.kind !== kind);
        if (route.request().method() !== 'DELETE')
          state.assets.push({
            kind,
            url: `https://order.example.invalid/api/v1/brand-assets/${propertyId}/${kind}/${'a'.repeat(64)}.png`,
            width: kind === 'favicon' ? 512 : 1024,
            height: kind === 'favicon' ? 512 : 1024,
            sizeBytes: 2048,
            fileName: body.fileName,
          });
      } else {
        state.identity = body.identity;
        state.palette = body.palette;
      }
      return route.fulfill({ json: state });
    },
  );
  return {
    state,
    writes,
    attempts,
    reads: () => reads,
    failRead: (value: boolean) => {
      readFailure = value;
    },
    failSave: (value: boolean) => {
      saveFailure = value;
    },
    failPreview: (value: boolean) => {
      previewFailure = value;
    },
    failDownload: (value: boolean) => {
      downloadFailure = value;
    },
    hold: (value: boolean) => {
      holding = value;
    },
    release: () => releaseSave?.(),
  };
}
