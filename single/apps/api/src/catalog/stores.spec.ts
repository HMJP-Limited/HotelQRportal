import { describe, it, expect } from 'vitest';
import { units, money, ingredients, storeCommand } from './stores.js';
describe('Store documents', () => {
  it('rejects accidental decimals, exponential quantities and overflow', () => {
    for (const n of ['0', '1.5', '1e4', '-1', '1000000001']) expect(() => units(n)).toThrow();
    expect(units('0', true)).toBe(0);
    expect(money('1000.05')).toBe(100005);
    for (const n of ['0', '0.001', '-1', '21474836.48']) expect(() => money(n)).toThrow();
  });
  it('binds only tracked, distinct ingredients in base units', () => {
    const list = [
      { id: '1', sku: 'MILK', stockTracked: true, stockUnit: 'ml' },
      { id: '2', sku: 'ICE', stockTracked: false, stockUnit: 'g' },
    ];
    expect(ingredients('MILK=0.1 L', list, '3')[0].quantity).toBe(100);
    expect(() => ingredients('MILK=1 kg', list, '3')).toThrow();
    expect(ingredients('MILK = 100', list, '3')).toEqual([
      { item: '1', quantity: 100, unit: 'ml' },
    ]);
    for (const recipe of ['ICE=1', 'MILK=5\nMILK=10', 'NO=1', 'MILK=0'])
      expect(() => ingredients(recipe, list, '3')).toThrow();
    expect(() => ingredients('MILK=1', list, '1')).toThrow();
  });
  it('binds the actor on the server', () => {
    const request = {
      action: 'Approve',
      values: {},
      request: '63978003-6d33-4251-84e6-44533b10fce3',
    };
    expect(storeCommand.safeParse(request).success).toBe(true);
    expect(storeCommand.safeParse({ ...request, actor: 'someone' }).success).toBe(false);
  });
});
