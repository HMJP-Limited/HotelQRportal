import type { StaffGrant } from './staff-tasks.js';
export const GREETING_TASKS = {
  'greetings.view': ['/greetings', 'View greetings overview'],
  'greetings.calendar': ['/greetings', 'Review the occasion calendar and confirm variable dates'],
  'greetings.create': ['/greetings', 'Create campaign drafts'],
  'greetings.edit': ['/greetings', 'Revise a campaign as a fresh draft'],
  'greetings.templates': ['/greetings', 'Save reusable message templates'],
  'greetings.cards': ['/greetings', 'Design and download greeting cards'],
  'greetings.staff': ['/greetings', 'View and update staff celebration preferences'],
  'greetings.contacts': [
    '/greetings',
    'View guest contacts and enter new contacts with consent access',
  ],
  'greetings.consent': [
    '/greetings',
    'Review and withdraw consent, record consent with contact access',
  ],
  'greetings.test': ['/greetings', 'Send a test to the configured reviewer'],
  'greetings.approve': ['/greetings', 'Approve independently tested campaigns'],
  'greetings.schedule': ['/greetings', 'Schedule approved campaigns'],
  'greetings.control': ['/greetings', 'Pause, resume and cancel campaigns'],
  'greetings.reports': ['/greetings', 'Review masked delivery results'],
  'greetings.export': ['/greetings', 'Download masked delivery reports'],
  'greetings.automation': ['/greetings', 'Manage recurring celebration rules with campaign duties'],
  'greetings.settings': [
    '/greetings',
    'Review delivery configuration and refresh provider receipts',
  ],
} as const;
export type GreetingTask = keyof typeof GREETING_TASKS;
export const greetingTasks = Object.keys(GREETING_TASKS) as GreetingTask[];
export const greetingOutletTask = (task: string) =>
  ['greetings.view', 'greetings.cards'].includes(task);
function baseline(role: string): readonly string[] {
  switch (role) {
    case 'group_admin':
      return greetingTasks;
    case 'hotel_manager':
    case 'property_admin':
      return greetingTasks.filter(
        (t) => !['greetings.settings', 'greetings.automation'].includes(t),
      );
    case 'ceo':
    case 'director':
      return [
        'greetings.view',
        'greetings.cards',
        'greetings.approve',
        'greetings.control',
        'greetings.reports',
        'greetings.export',
      ];
    case 'manager':
    case 'supervisor':
      return [
        'greetings.view',
        'greetings.calendar',
        'greetings.create',
        'greetings.edit',
        'greetings.cards',
        'greetings.contacts',
        'greetings.consent',
        'greetings.test',
        'greetings.reports',
      ];
    case 'front_desk':
      return ['greetings.view', 'greetings.cards', 'greetings.contacts', 'greetings.consent'];
    default:
      return [];
  }
}
export function greetingRights(
  user: {
    roles: readonly { propertyId: string; role: string; outletId?: string | null }[];
    grants?: readonly StaffGrant[];
  },
  p: string,
) {
  const local = user.roles.filter((r) => r.propertyId === p);
  const director = user.roles.some((r) => r.role === 'director');
  if (director && user.roles.some((r) => r.role !== 'director')) return [];
  return greetingTasks.filter((t) =>
    local.some(
      (r) =>
        (!r.outletId || greetingOutletTask(t)) &&
        ((!(r.outletId && r.role === 'group_admin') && baseline(r.role).includes(t)) ||
          (!director &&
            user.grants?.some(
              (g) =>
                g.propertyId === p &&
                (g.outletId ?? null) === (r.outletId ?? null) &&
                g.tasks.includes(t),
            ))),
    ),
  );
}
