import { describe, it, expect, vi } from 'vitest';
import { PRINT_CATALOGUE } from '@hotelqr/contracts';
import { MobilePrintController, permittedDocuments } from './mobile-print.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
function actor(role: string, outletId: string | null = 'pool') {
  return {
    id: 'staff',
    roles: [{ role, propertyId: 'hotel', outletId }],
  } as unknown as StaffUserData;
}
describe('mobile printing', () => {
  it.each([
    ['front_desk', 7],
    ['waiter', 9],
    ['cashier', 7],
    ['bar', 1],
    ['kitchen', 1],
    ['runner', 2],
    ['manager', 12],
    ['accountant', 2],
    ['property_admin', 12],
    ['group_admin', 0],
  ] as const)('scopes %s to the assigned outlet and hotel', (role, count) => {
    const user = actor(role);
    expect(permittedDocuments(user, 'hotel', 'pool')).toHaveLength(count);
    expect(permittedDocuments(user, 'hotel', 'bar')).toEqual([]);
    expect(permittedDocuments(user, 'elsewhere', 'pool')).toEqual([]);
  });
  it('reserves stock movements for property administrators and owners', () => {
    for (const r of ['group_admin', 'property_admin'])
      expect(permittedDocuments(actor(r, null), 'hotel', 'pool').sort()).toEqual(
        Object.keys(PRINT_CATALOGUE).sort(),
      );
    expect(permittedDocuments(actor('manager', null), 'hotel', 'pool')).not.toContain('transfer');
    expect(permittedDocuments(actor('front_desk', null), 'hotel', 'pool')).toContain('folio');
  });
  it('checks the document reference and makes duplicate reports safe', async () => {
    const audit = vi.fn(),
      order = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 'id' });
    const ctrl = new MobilePrintController({
      outlet: { findFirst: async () => ({ propertyId: 'hotel' }) },
      order: { findFirst: order },
      auditLog: { createMany: audit },
    } as never);
    const body = {
      job: '2784661a-9243-4605-a7f3-0670de753a14',
      reference: 'ABC',
      route: 'receipt',
      kind: 'sales',
      outcome: 'submitted',
    } as const;
    await expect(ctrl.result(actor('runner'), 'pool', body)).rejects.toThrow();
    await expect(ctrl.result(actor('cashier'), 'pool', body)).rejects.toThrow();
    expect(audit).not.toHaveBeenCalled();
    await ctrl.result(actor('cashier'), 'pool', body);
    await ctrl.result(actor('cashier'), 'pool', body);
    expect(order.mock.calls[0]![0].where).toMatchObject({
      outletId: 'pool',
      propertyId: 'hotel',
      isSynthetic: false,
    });
    expect(audit.mock.calls[0]).toEqual(audit.mock.calls[1]);
    expect(audit.mock.calls[0]![0]).toMatchObject({
      skipDuplicates: true,
      data: [{ actorId: 'staff', action: 'document.submitted' }],
    });
  });
});
