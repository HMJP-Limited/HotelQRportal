import { describe, expect, it } from 'vitest';
import { staffTaskKeys } from '@hotelqr/contracts';
import { groups, roleNames, type McpAccess } from './access.js';
import { toolDirectory, toolsFor } from './tools.js';

function access(
  role: string,
  tasks: string[] = [],
  propertyId = 'p',
  outletId: string | null = null,
) {
  return {
    actor: {
      roles: [{ role, propertyId: 'p', outletId: null }],
      grants: [{ propertyId, outletId, tasks }],
    },
    client: { blockedTools: [] },
    groups: [...groups],
    grant: { propertyId: 'p', outletId: null },
    reportsAllowed: true,
  } as unknown as McpAccess;
}
const names = (a: McpAccess) =>
  toolsFor(a)
    .map((t) => t.name)
    .sort();
describe('MCP permission boundaries', () => {
  it('provides the full property directory to an owner', () => {
    expect(roleNames).toHaveLength(12);
    expect(names(access('group_admin'))).toEqual(
      toolDirectory()
        .map((t) => t.name)
        .sort(),
    );
  });
  it.each(roleNames)('isolates consent and tool switches for %s', (role) => {
    const a = access(role);
    const full = toolsFor(a);
    expect(full.length).toBeGreaterThan(0);
    for (const g of groups) {
      a.groups = [g];
      expect(names(a)).toEqual(
        full
          .filter((t) => t.group === g)
          .map((t) => t.name)
          .sort(),
      );
    }
    a.groups = [...groups];
    for (const t of full) {
      a.client.blockedTools = [t.name];
      expect(names(a)).toEqual(
        full
          .filter((x) => x.name !== t.name)
          .map((x) => x.name)
          .sort(),
      );
    }
    a.client.blockedTools = [];
    a.grant.outletId = 'o';
    expect(toolsFor(a).some((t) => t.whole)).toBe(false);
  });
  it.each(staffTaskKeys)('maps %s without crossing hotel, outlet or consent boundaries', (k) => {
    const a = access('fixture', [k]);
    const assigned = names(a);
    expect(assigned.length).toBeGreaterThan(0);
    expect(names(access('fixture', [k], 'other'))).toEqual([]);
    const other = access('fixture', [k], 'p', 'other');
    other.grant.outletId = 'o';
    expect(names(other)).toEqual([]);
    a.groups = [];
    expect(names(a)).toEqual([]);
  });
  it.each(['property_admin', 'manager', 'director', 'stock_keeper'])(
    'does not turn %s into an order taker',
    (role) => {
      expect(names(access(role))).not.toContain('place_assisted_order');
    },
  );
});
