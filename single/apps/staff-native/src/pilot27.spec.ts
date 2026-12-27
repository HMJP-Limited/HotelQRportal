import { it, expect } from 'vitest';
import {
  availableOperators,
  canRetryRequest,
  alertTarget,
  basketTotals,
  canDispatch,
  printDisposition,
} from './pilot27';
const config = { gateway: true, automatic: true };
const row = { printed: false, paid: true, status: 'open', createdAt: new Date().toISOString() };
it('reserves gateway work for the gateway and continues with free work', () => {
  expect(canDispatch(row, config)).toBe(false);
  expect(canDispatch({ ...row, paid: false }, config)).toBe(true);
  expect(canDispatch(row, { ...config, gateway: false })).toBe(true);
  for (const patch of [{ printed: true }, { status: 'cancelled' }, { createdAt: 'bad' }])
    expect(canDispatch({ ...row, ...patch, paid: false }, config)).toBe(false);
});
it('distinguishes ineligible, temporary and uncertain deliveries', () => {
  for (const message of ['Already issued', 'Not eligible for automatic printing'])
    expect(printDisposition({ status: 409, message })).toBe('skip');
  for (const e of [{ status: 503 }, { status: 429 }, Error('Network request failed')])
    expect(printDisposition(e)).toBe('retry');
  expect(printDisposition(Error('Partial write'))).toBe('inspect');
});
it('matches RC34 on every destination change including old menus', () => {
  const pricing = { vatRate: '0.075', serviceChargeRate: '0.05' };
  const lines = [215000, 860000].map((unitPriceMinor) => ({
    entry: { unitPriceMinor, quantity: 1 },
  }));
  const menu = { pricing, roomPricing: { ...pricing, fixedChargeMinor: 100000 } };
  expect(
    ['room/1', 'table/1', 'pickup', 'room/2'].map(
      (k) => basketTotals(menu, k, lines)?.serviceCharge,
    ),
  ).toEqual(['100000', '50000', '50000', '100000']);
  expect(basketTotals(menu, 'room/1', [])?.total).toBe('0');
  expect(basketTotals({ pricing }, 'room/1', lines)).toBeNull();
  expect(basketTotals(menu, 'room/1', lines)?.ofWhichVat).toBe('75000');
});
it('only routes recognized notification references', () => {
  const id = 'fbb6c222-43aa-42ef-9c3d-b01aa788a261';
  expect(alertTarget('dept-service:' + id)).toBe(id);
  expect(alertTarget('supervisor:' + id)).toBe(id);
  expect(alertTarget('placed:' + id)).toBeUndefined();
});

it('retries only the original request during its one-hour window', () => {
  expect(canRetryRequest(10, '123', 'service-draft:123', 3600010)).toBe(true);
  expect(canRetryRequest(10, '123', 'service-draft:123', 3600011)).toBe(false);
  expect(canRetryRequest(10, '123', 'service-draft:456', 15)).toBe(false);
  expect(canRetryRequest(10, '123', 'service-draft:123', 5)).toBe(false);
});
it('offers only eligible department operators in the assignment list', () => {
  const directory = {
    teams: [
      { team: 'housekeeping', members: [] },
      { team: 'cashier', members: [] },
      { team: 'custom-pool', members: ['runner'], exclusive: ['runner'] },
    ],
    crew: ['cashier', 'runner', 'manager'].map((id) => ({ id, roleAssignments: [{ role: id }] })),
  };
  expect(availableOperators(directory, 'housekeeping').map((m: any) => m.id)).toEqual(['manager']);
  expect(availableOperators(directory, 'cashier').map((m: any) => m.id)).toEqual([
    'cashier',
    'manager',
  ]);
  expect(availableOperators(directory, 'custom-pool').map((m: any) => m.id)).toEqual(['runner']);
});
