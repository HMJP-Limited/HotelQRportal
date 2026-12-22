import { describe, it, expect } from 'vitest';
import { requiresStepUp, toolsFor } from './tools.js';
import type { McpAccess } from './access.js';

const inventory = (role: string, outletId: string | null = null, groups = ['catalogue']) => {
  const a = { grant: { outletId }, actor: { roles: [{ role }] }, groups } as McpAccess;
  return toolsFor(a).filter((t) =>
    ['inventory_review_queue', 'review_inventory_request', 'inventory_control_report'].includes(
      t.name,
    ),
  );
};
describe('Inventory reviews in MCP', () => {
  it('offers only whole-property administrators with catalogue approval access', () => {
    for (const role of ['group_admin', 'property_admin']) {
      expect(inventory(role)).toHaveLength(3);
      expect(inventory(role, 'limited')).toHaveLength(0);
      expect(inventory(role, null, ['orders'])).toHaveLength(0);
    }
  });
  it('withholds both tools from operational roles', () => {
    for (const role of [
      'manager',
      'waiter',
      'runner',
      'kitchen',
      'bar',
      'front_desk',
      'accountant',
      'cashier',
    ])
      expect(inventory(role)).toHaveLength(0);
  });
  it('requires step-up, a revision and an explicit decision', () => {
    const tool = inventory('property_admin').find((t) => t.name === 'review_inventory_request')!;
    expect(requiresStepUp(tool)).toBe(true);
    const input = {
      document: 'a0e3ee70-bf6d-422c-81cd-a331fdac67f6',
      requestId: '25f398db-0916-4f35-8536-58bd07307edc',
      revision: 2,
      decision: 'Approve',
      reason: 'Reviewed physical transfer',
    };
    expect(tool.schema.safeParse(input).success).toBe(true);
    expect(tool.schema.safeParse({ ...input, decision: 'Dispose' }).success).toBe(false);
    expect(tool.schema.safeParse({ ...input, revision: 0 }).success).toBe(false);
  });
});
