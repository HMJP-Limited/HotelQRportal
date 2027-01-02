import { it, expect } from 'vitest';
import { cashierProperties, requireCashierDuty } from './cashier-duty.js';
import { assistedOutletScope, documentScope } from '../order/assisted-scope.js';
import { takesOrders } from '@hotelqr/contracts';
const operator = {
  id: 'desk',
  email: 'desk@example.test',
  name: 'Desk',
  propertyId: 'hotel',
  roles: [{ role: 'front_desk', propertyId: 'hotel' }],
};
const cashier = { role: 'cashier', propertyId: 'hotel', outletId: 'pool' };
it.each([
  'staff/assisted-orders',
  'staff/assisted-orders/outlets/:id',
  'staff/orders/:id',
  'staff/outlets/:id/till',
  'staff/outlets/:id/settlements',
  'staff/outlets',
  'staff/transactions',
  'staff/mobile/inbox',
  'staff/pos-operations',
  'staff/orders/:id/table-transfer',
  'staff/outlet/:id/kds',
  'admin/finance',
])('rejects Front Desk on %s even with a prior cashier assignment', async (route) => {
  for (const roles of [
    operator.roles,
    [...operator.roles, cashier],
    [{ ...cashier, role: 'front_desk' }],
  ]) {
    const actor = { ...operator, roles };
    expect(takesOrders(actor)).toBe(false);
    expect(assistedOutletScope(actor)).toEqual({ OR: [] });
    expect(documentScope(actor)).toEqual({ OR: [] });
    await expect(requireCashierDuty({} as never, actor, '/api/v1/' + route)).rejects.toMatchObject({
      status: 403,
    });
  }
});
it('allows property reception, guest folios and hotel controls independently of cashier duty', async () => {
  for (const route of [
    'reception/workspace',
    'reception/rooms',
    'reception/stays/:id',
    'hotel-controls',
    'my-page-access',
    'mobile/profile',
  ]) {
    await expect(
      requireCashierDuty({} as never, operator, '/api/v1/staff/' + route),
    ).resolves.toBeUndefined();
  }
  const sales = { ...operator, roles: [cashier] };
  expect(cashierProperties(sales)).toEqual(['hotel']);
  expect(assistedOutletScope(sales)).toEqual({ OR: [{ propertyId: 'hotel', id: 'pool' }] });
});
