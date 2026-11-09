import { describe, expect, it } from 'vitest';
import { OperationsQuerySchema } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { orderTiming } from './operations-board.js';
const now = new Date('2026-11-09T12:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60000);
describe('owner operations boundary behavior', () => {
  it('validates bounded filters and refuses malformed or repeated query values', () => {
    const pipe = new ZodValidationPipe(OperationsQuerySchema);
    const propertyId = '11111111-1111-4111-8111-111111111111';
    expect(pipe.transform({ propertyId })).toMatchObject({
      page: 1,
      window: 'current',
      status: 'all',
    });
    expect(pipe.transform({ propertyId, page: '2' })).toMatchObject({ page: 2 });
    for (const extra of [
      { page: '0' },
      { page: '100001' },
      { propertyId: ['one', 'two'] },
      { page: ['1', '2'] },
      { window: 'anything' },
      { status: 'cancelled' },
      { search: 'x'.repeat(81) },
      { foreignScope: 'one' },
    ])
      expect(() => pipe.transform({ propertyId, ...extra })).toThrow();
  });
  it('uses release time for scheduled orders and distinguishes upcoming work', () => {
    expect(orderTiming(now, ago(600), new Date(now.getTime() + 60000), 15)).toMatchObject({
      sla: 'scheduled',
      ageSeconds: 0,
    });
    expect(orderTiming(now, ago(600), ago(2), 15)).toMatchObject({
      sla: 'on_track',
      ageSeconds: 120,
    });
  });
  it('classifies exact target boundaries and applies a minimum target', () => {
    expect(orderTiming(now, ago(11.9), null, 15).sla).toBe('on_track');
    expect(orderTiming(now, ago(12), null, 15).sla).toBe('at_risk');
    expect(orderTiming(now, ago(15), null, 15).sla).toBe('breached');
    expect(orderTiming(now, ago(1), null, 0)).toMatchObject({ targetSeconds: 60, sla: 'breached' });
  });
});
