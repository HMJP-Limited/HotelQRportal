import { deskRole, type DeskName, type DeskRow } from '../../../packages/contracts/src/team-desks';
import { STAFF_ACCESS_GROUPS } from '../../../packages/contracts/src/staff-permissions';
import type { scope } from './policy';
export const teamLabels: Record<DeskName, string> = {
  'my-shifts': 'Availability and cover',
  'service-dispatch': 'Service dispatch',
  'shift-handover': 'Shift handover',
  approvals: 'Approvals inbox',
  notifications: 'Notification history',
  'stock-requests': 'My stock requests',
};
export function permittedDesk(
  id: DeskName,
  access: ReturnType<typeof scope>,
  property: string,
  locked: boolean,
) {
  if (locked) return false;
  return (
    access.roles.some(
      (r) =>
        r.propertyId === property &&
        STAFF_ACCESS_GROUPS.some((g) => g.role === r.role) &&
        deskRole(id, r.role, !!r.outletId),
    ) ||
    (id === 'service-dispatch' && access.task('dispatch.manage')) ||
    (id === 'approvals' && access.task('approvals.review'))
  );
}
export function teamChange(
  row: DeskRow,
  action: string,
  outlet: string,
  values: Record<string, string>,
) {
  if (!row.commands?.includes(action) || row.outletId !== outlet)
    throw Error('Refresh the workspace');
  const base = { action, outlet, id: row.id };
  switch (action) {
    case 'assign':
      return { ...base, assignee: values.assignee || null, previous: row.previous ?? null };
    case 'route':
      return { ...base, team: values.team };
    case 'escalate':
      return base;
    default:
      return { ...base, revision: row.revision, note: values.note || '' };
  }
}
