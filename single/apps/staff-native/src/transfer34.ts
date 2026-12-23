type Role = { role: string; propertyId: string; outletId?: string | null };
export type Movable = {
  id: string;
  number: string;
  outletId: string;
  status: string;
  diningCheckId?: string | null;
  portion?: unknown;
  breakfast?: unknown;
  totalMinor: number;
  dueMinor: number;
  currency: string;
  paymentMethod: string;
};
type Option = { id: string; name: string };
export type Preview34 = {
  outlets: Option[];
  staff: Option[];
  revision: number;
  assignment: number;
  total: number;
  room: boolean;
  table: boolean;
  tickets: number;
};
export function canMoveOrder(
  r: Movable,
  property: string,
  source: string,
  roles: readonly Role[],
  locked: boolean,
) {
  return (
    !locked &&
    !!r.id &&
    r.outletId === source &&
    r.status === 'placed' &&
    !r.diningCheckId &&
    !r.portion &&
    !r.breakfast &&
    r.totalMinor === r.dueMinor &&
    r.dueMinor > 0 &&
    ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(r.paymentMethod) &&
    roles.some(
      (a) =>
        a.propertyId === property &&
        (!a.outletId || a.outletId === source) &&
        (['property_admin', 'manager'].includes(a.role) ||
          (a.role === 'group_admin' && !a.outletId)),
    )
  );
}
export function transferRequest(
  r: Movable,
  preview: Preview34,
  destination: string,
  staffId: string,
  note: string,
) {
  const reason = note.trim();
  if (
    r.totalMinor !== preview.total ||
    r.dueMinor !== preview.total ||
    !destination ||
    destination === r.outletId ||
    !preview.outlets.some((o) => o.id === destination) ||
    !staffId ||
    !preview.staff.some((u) => u.id === staffId) ||
    reason.length < 5 ||
    reason.length > 200
  )
    return;
  return {
    id: r.id,
    source: r.outletId,
    destination,
    change: {
      revision: preview.revision,
      assignment: preview.assignment,
      total: preview.total,
      staffId,
      reason,
    },
  };
}
