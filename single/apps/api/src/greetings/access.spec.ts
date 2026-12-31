import { expect, it } from 'vitest';
import {
  greetingRights,
  greetingTasks,
  staffGroupIdentity,
  STAFF_ACCESS_GROUPS,
  StaffRoleSchema,
  tasksForPath,
} from '@hotelqr/contracts';
const p = 'reference-property';
it('exposes every duty independently on eligible hotel assignments', () => {
  expect(tasksForPath('/greetings')).toEqual(greetingTasks);
  expect(greetingTasks).toHaveLength(17);
  for (const t of greetingTasks) {
    const u = { ...staffGroupIdentity('security'), grants: [{ propertyId: p, tasks: [t] }] };
    expect(greetingRights(u, p)).toEqual([t]);
    expect(greetingRights(u, 'other')).toEqual([]);
  }
});
it('keeps default duties scoped and separate from job rank', () => {
  expect(StaffRoleSchema.safeParse('manager').success).toBe(false);
  expect(STAFF_ACCESS_GROUPS.map((g) => g.role)).not.toContain('manager');
  const counts: Record<string, number> = {
    group_admin: 17,
    property_admin: 15,
    hotel_manager: 15,
    ceo: 6,
    director: 6,
    supervisor: 9,

    front_desk: 4,
  };
  for (const { role } of STAFF_ACCESS_GROUPS) {
    expect(StaffRoleSchema.parse(role)).toBe(role);
    expect(greetingRights(staffGroupIdentity(role), p)).toHaveLength(counts[role] ?? 0);
    const limited = {
      roles: [{ role, propertyId: p, outletId: 'bar' }],
      grants: [{ propertyId: p, outletId: 'bar', tasks: greetingTasks }],
    };
    expect(greetingRights(limited, p)).toEqual(['greetings.view', 'greetings.cards']);
  }
});
