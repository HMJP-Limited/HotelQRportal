import { breakfastRoleRights, capabilities } from '../order/breakfast-access.js';
import { policy } from '../order/breakfast-policy.js';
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
  it('keeps all breakfast privileges for a whole owner and honors personal exceptions for staff', () => {
    const restrictive = policy.parse({
      blocked: [...capabilities],
      delivery: false,
      extras: 'blocked',
      corrections: 'blocked',
    });
    const result = breakfastRoleRights(
      restrictive,
      [
        { role: 'group_admin', propertyId: 'p' },
        { role: 'manager', propertyId: 'p' },
      ],
      [],
      undefined,
      { view: false },
    );
    expect(Object.values(result.rights)).toEqual(Array(15).fill(true));
    for (const afterHours of [true, false]) {
      const staff = breakfastRoleRights(
        policy.parse({}),
        ['waiter', 'cashier'].map((role) => ({ propertyId: 'p', outletId: 'o', role })),
        [{ id: 'o' }],
        undefined,
        { afterHours },
      );
      expect(staff.rights.afterHours).toBe(afterHours);
    }
  });
  it('provides the full property directory to an owner', () => {
    expect(roleNames).toHaveLength(15);
    expect(roleNames).not.toContain('manager');
    expect(names(access('group_admin'))).toEqual(
      toolDirectory()
        .map((t) => t.name)
        .sort(),
    );
  });
  it('keeps expense submission and independent review separate from finance reads', () => {
    expect(names(access('fixture', ['finance.read']))).not.toContain('prepare_expense');
    const preparer = names(access('fixture', ['finance.expenses']));
    expect(preparer).toContain('prepare_expense');
    expect(preparer).toContain('submit_expense');
    expect(preparer).not.toContain('review_expense');
    expect(names(access('accountant'))).not.toContain('review_expense');
    expect(names(access('property_admin'))).toContain('review_expense');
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
    // Interactive operational reviews and decisions are excluded from delegated MCP access.
    if (
      k.startsWith('greetings.') ||
      k.startsWith('ops.') ||
      k.startsWith('duty.') ||
      k.startsWith('reception.') ||
      k.startsWith('booking.') ||
      k.startsWith('pricing.') ||
      k === 'workspace.configure' ||
      k.startsWith('correction.') ||
      k.startsWith('night.') ||
      k.startsWith('pilot.') ||
      k.startsWith('report.') ||
      k.startsWith('drawer.') ||
      k.startsWith('repair.') ||
      // Interactive shift reports and exports never confer delegated shift-management rights.
      k === 'shifts.history' ||
      k === 'shifts.print' ||
      k === 'shifts.spreadsheet' ||
      k === 'shifts.backdate' ||
      k === 'shifts.create_missing' ||
      k.startsWith('roomstock.')
    )
      expect(assigned).toEqual([]);
    else expect(assigned.length).toBeGreaterThan(0);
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
