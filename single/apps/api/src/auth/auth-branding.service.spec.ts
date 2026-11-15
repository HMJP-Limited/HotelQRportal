import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AuthBrandingService } from './auth-branding.service.js';

function fixture(config: Record<string, unknown>, property: unknown = null) {
  const findFirst = vi.fn().mockResolvedValue(property);
  const service = new AuthBrandingService(
    { property: { findFirst } } as any,
    new ConfigService(config),
  );
  return { service, findFirst };
}
describe('anonymous hotel authentication branding', () => {
  it('never selects an arbitrary tenant on a shared deployment', async () => {
    const { service, findFirst } = fixture({
      deploymentMode: 'shared',
      hotel: { brandName: 'Gateway' },
    });
    expect(await service.read()).toEqual({
      hotelName: 'Gateway',
      revision: 0,
      authLogoWidth: 156,
      logoUrl: null,
      logoDarkUrl: null,
      iconUrl: null,
      faviconUrl: null,
    });
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('resolves managed, same-origin public images without exposing the full brand kit', async () => {
    const id = '11111111-1111-4111-8111-111111111111',
      sha256 = 'a'.repeat(64);
    const { service, findFirst } = fixture(
      { deploymentMode: 'single' },
      {
        id,
        name: 'Hotel',
        brandRevision: 4,
        branding: {
          brandKit: {
            displayName: 'Hotel Identity',
            authLogoWidth: 240,
            email: 'private@example.invalid',
          },
        },
        brandAssets: ['logo', 'logo_dark', 'icon', 'favicon'].map((kind) => ({
          kind,
          sha256,
          contentType: 'image/png',
        })),
      },
    );
    const result = await service.read();
    expect(result).toEqual({
      hotelName: 'Hotel Identity',
      revision: 4,
      authLogoWidth: 240,
      logoUrl: `/api/v1/brand-assets/${id}/logo/${sha256}.png`,
      logoDarkUrl: `/api/v1/brand-assets/${id}/logo_dark/${sha256}.png`,
      iconUrl: `/api/v1/brand-assets/${id}/icon/${sha256}.png`,
      faviconUrl: `/api/v1/brand-assets/${id}/favicon/${sha256}.png`,
    });
    expect(JSON.stringify(result)).not.toContain('private@example.invalid');
    expect(findFirst.mock.calls[0]![0].where.roleAssignments.some).toEqual({
      role: 'group_admin',
      outletId: null,
      user: { status: 'active' },
    });
  });
  it.each([null, -1, 401, '240', 156.5])(
    'uses a safe default for invalid stored width %s',
    async (authLogoWidth) => {
      const { service } = fixture(
        { deploymentMode: 'single' },
        {
          id: 'hotel',
          name: 'Hotel',
          brandRevision: 0,
          branding: { brandKit: { authLogoWidth } },
          brandAssets: [],
        },
      );
      expect((await service.read()).authLogoWidth).toBe(156);
    },
  );
  it('honours an explicitly configured active property on shared deployments', async () => {
    const { service, findFirst } = fixture({
      deploymentMode: 'shared',
      staff: { authPropertyId: 'bound-hotel' },
    });
    await service.read();
    expect(findFirst.mock.calls[0]![0].where).toEqual({ id: 'bound-hotel', status: 'active' });
  });
});

describe('public guest landing appearance', () => {
  it('publishes the hotel default and palette without private brand details or outlet overrides', async () => {
    const { service, findFirst } = fixture(
      { deploymentMode: 'single' },
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hotel',
        locale: 'en-NG',
        brandRevision: 8,
        brandAssets: [],
        branding: {
          brandKit: {
            displayName: 'Public Hotel',
            tagline: 'Stay a little longer.',
            email: 'private@example.test',
            address: 'Private configured contact',
          },
          guestExperience: {
            default: { design: 'bistro', colourMode: 'preset', density: 'compact' },
            outletOverrides: {
              '22222222-2222-4222-8222-222222222222': {
                design: 'resort',
                copy: { en: { heading: 'Outlet-only copy' } },
              },
            },
          },
        },
      },
    );
    const result = await service.guestAppearance();
    expect(result).toMatchObject({
      brand: { hotelName: 'Public Hotel' },
      design: 'bistro',
      colourMode: 'preset',
      density: 'compact',
      locale: 'en-NG',
      tagline: 'Stay a little longer.',
    });
    expect(JSON.stringify(result)).not.toMatch(
      /private@example|Private configured|outletOverrides|Outlet-only/,
    );
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
  it('does not select another tenant to obtain anonymous appearance', async () => {
    const { service, findFirst } = fixture({
      deploymentMode: 'shared',
      hotel: { brandName: 'Gateway' },
    });
    expect(await service.guestAppearance()).toMatchObject({
      brand: { hotelName: 'Gateway' },
      design: 'express',
      colourMode: 'hotel',
    });
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('falls back safely when stored presentation and colours are invalid', async () => {
    const { service } = fixture(
      { deploymentMode: 'single' },
      {
        id: 'hotel',
        name: 'Hotel',
        locale: 'en',
        brandRevision: 0,
        brandAssets: [],
        branding: {
          primaryColor: 'red',
          guestExperience: { default: { design: 'unregistered-design' } },
        },
      },
    );
    expect(await service.guestAppearance()).toMatchObject({
      design: 'express',
      palette: { primaryColor: '#155e45', surfaceColor: '#f3f1e9' },
    });
  });
});
