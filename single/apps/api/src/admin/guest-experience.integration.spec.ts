import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BrandingConfigSchema,
  GuestDesignSchema,
  GuestPresentationSchema,
} from '@hotelqr/contracts';
import { AdminPropertyService } from './admin.services.js';
import type { AuditService } from '../audit/audit.service.js';
import { resolvePropertyContext } from '../common/property-context.js';

const prisma = new PrismaClient();
const audit = { log: vi.fn().mockResolvedValue(undefined) };
const service = new AdminPropertyService(prisma, audit as unknown as AuditService);
const ids: string[] = [];
let propertyId: string,
  outletId: string,
  foreignOutletId: string,
  itemId: string,
  foreignItemId: string;

describe('persisted hotel and outlet ordering designs', () => {
  beforeAll(async () => {
    await prisma.$connect();
    for (let index = 0; index < 2; index++) {
      const property = await prisma.property.create({
        data: { name: `Guest design ${randomUUID()}`, branding: { primaryColor: '#155e45' } },
      });
      ids.push(property.id);
      const outlet = await prisma.outlet.create({
        data: { propertyId: property.id, type: 'restaurant', nameI18n: { en: 'Dining' } },
      });
      const item = await prisma.menuItem.create({
        data: {
          propertyId: property.id,
          sku: `PHOTO-${index}`,
          baseNameI18n: { en: 'Dish' },
          baseDescI18n: {},
        },
      });
      if (index === 0) {
        propertyId = property.id;
        outletId = outlet.id;
        itemId = item.id;
      } else {
        foreignOutletId = outlet.id;
        foreignItemId = item.id;
      }
    }
  });
  afterAll(async () => {
    await prisma.menuItem.deleteMany({ where: { propertyId: { in: ids } } });
    await prisma.outlet.deleteMany({ where: { propertyId: { in: ids } } });
    await prisma.property.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });
  it('saves and resolves each of the ten presets, preserving hotel branding', async () => {
    for (const design of GuestDesignSchema.options) {
      const before = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
      const saved = await service.updateGuestExperience(
        propertyId,
        {
          outletId: null,
          expectedUpdatedAt: before.updatedAt.toISOString(),
          settings: GuestPresentationSchema.parse({
            design,
            colourMode: 'preset',
            featuredMenuItemId: itemId,
          }),
        },
        'fixture-admin',
      );
      expect(BrandingConfigSchema.parse(saved.branding).primaryColor).toBe('#155e45');
      expect(
        resolvePropertyContext(saved, undefined, undefined, outletId).presentation?.design,
      ).toBe(design);
      expect(resolvePropertyContext(saved).branding.guestExperience).toBeUndefined();
    }
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.guest_experience.updated', propertyId }),
    );
  });
  it('overrides one outlet and restores inheritance without changing the hotel default', async () => {
    const saved = await service.updateGuestExperience(
      propertyId,
      {
        outletId,
        settings: GuestPresentationSchema.parse({ design: 'garden', showServices: false }),
      },
      'fixture-admin',
    );
    expect(
      resolvePropertyContext(saved, undefined, undefined, outletId).presentation,
    ).toMatchObject({ design: 'garden', showServices: false });
    expect(resolvePropertyContext(saved).presentation?.design).toBe('resort');
    const reset = await service.updateGuestExperience(
      propertyId,
      { outletId, settings: null },
      'fixture-admin',
    );
    expect(resolvePropertyContext(reset, undefined, undefined, outletId).presentation?.design).toBe(
      'resort',
    );
  });
  it('rejects foreign outlet and item references without persisting them', async () => {
    await expect(
      service.updateGuestExperience(
        propertyId,
        { outletId: foreignOutletId, settings: GuestPresentationSchema.parse({}) },
        'fixture-admin',
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.updateGuestExperience(
        propertyId,
        {
          outletId: null,
          settings: GuestPresentationSchema.parse({ featuredMenuItemId: foreignItemId }),
        },
        'fixture-admin',
      ),
    ).rejects.toMatchObject({ status: 400 });
    const saved = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    expect(resolvePropertyContext(saved).presentation?.featuredMenuItemId).toBe(itemId);
  });
  it('rejects stale edits and preserves settings when older branding clients save', async () => {
    const before = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const saved = await service.update(
      propertyId,
      { branding: BrandingConfigSchema.parse({ primaryColor: '#2854a0' }) },
      'fixture-admin',
    );
    expect(resolvePropertyContext(saved).presentation?.design).toBe('resort');
    await expect(
      service.updateGuestExperience(
        propertyId,
        {
          outletId: null,
          expectedUpdatedAt: before.updatedAt.toISOString(),
          settings: GuestPresentationSchema.parse({ design: 'express' }),
        },
        'fixture-admin',
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
});
