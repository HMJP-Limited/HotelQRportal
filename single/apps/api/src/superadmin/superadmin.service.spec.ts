import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { OverviewPeriodSchema } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { SuperAdminService } from './superadmin.service.js';
import { money } from './system-overview.js';

describe('system overview input and authorization', () => {
  it('refuses ordinary staff and outlet-scoped owners before querying properties', async () => {
    const prisma = { property: { findMany: vi.fn() } };
    const service = new SuperAdminService(prisma as never, new ConfigService());
    for (const assignment of [
      { role: 'manager', propertyId: 'one' },
      { role: 'group_admin', propertyId: 'one', outletId: 'outlet' },
    ]) {
      await expect(
        service.overview({ id: 'actor', roles: [assignment] } as never),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(prisma.property.findMany).not.toHaveBeenCalled();
  });
  it('defaults the reporting period and rejects unbounded and repeated query values', () => {
    const pipe = new ZodValidationPipe(OverviewPeriodSchema.default('24h'));
    expect(pipe.transform(undefined)).toBe('24h');
    for (const period of ['24h', '7d', '30d']) expect(pipe.transform(period)).toBe(period);
    for (const period of ['365d', '', ['24h', '7d'], { key: '24h' }])
      expect(() => pipe.transform(period)).toThrow();
  });
  it('refuses inexact or negative financial aggregates', () => {
    expect(money(null)).toBe('0');
    expect(money(99999999)).toBe('99999999');
    for (const amount of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(() => money(amount)).toThrow();
  });
});
