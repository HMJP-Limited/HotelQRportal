export const deskNames = [
  'service-dispatch',
  'my-shifts',
  'shift-handover',
  'approvals',
  'notifications',
  'stock-requests',
] as const;
export type DeskName = (typeof deskNames)[number];
export const deskLeads = ['group_admin', 'property_admin', 'manager'];
export const dispatchRoles = [...deskLeads, 'front_desk', 'waiter', 'runner', 'cashier'];
export function deskRole(page: DeskName, role: string, scoped: boolean) {
  if (role === 'group_admin' && scoped) return false;
  if (page === 'service-dispatch') return dispatchRoles.includes(role);
  if (page === 'approvals') return deskLeads.includes(role) || (!scoped && role === 'accountant');
  return true;
}
export type DeskOption = { id: string; name: string };
export type DeskRow = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: string;
  status: string;
  outletId?: string;
  urgent?: boolean;
  who?: string;
  href?: string;
  previous?: string;
  revision?: number;
  commands?: string[];
  choices?: DeskOption[];
  teams?: string[];
  history?: { name: string; at: string; action: string; note: string }[];
};
export type DeskData = {
  property: string;
  zone: string;
  today: string;
  outlets: DeskOption[];
  rows: DeskRow[];
  people?: Record<string, DeskOption[]>;
  products?: Record<string, DeskOption[]>;
  shifts?: (DeskOption & { outletId: string; people: DeskOption[] })[];
  mine: string;
};
