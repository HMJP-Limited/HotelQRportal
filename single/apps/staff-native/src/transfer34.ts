export type MoveAccess = { all: boolean; outlets: string[] };
export type Movable = {
  id: string;
  number: string;
  outletId: string;
  registerOutletId?: string;
  portion?: unknown;
  totalMinor: number;
  dueMinor: number;
  currency: string;
};
export type Preview34 = {
  outlets: { id: string; name: string }[];
  revision: number;
  assignment: number;
  total: number;
  paid?: boolean;
  tickets: number;
};
export const registerOutlet = (r: Movable) => r.registerOutletId ?? r.outletId;
export function canMoveOrder(
  r: Movable,
  source: string,
  permission: MoveAccess | undefined,
  locked: boolean,
) {
  return (
    !locked &&
    !!r.id &&
    !r.portion &&
    registerOutlet(r) === source &&
    !!permission &&
    (permission.all === true ||
      (Array.isArray(permission.outlets) && permission.outlets.includes(source)))
  );
}
export function transferRequest(r: Movable, preview: Preview34, destination: string, note: string) {
  const reason = note.trim(),
    source = registerOutlet(r);
  if (
    r.totalMinor !== preview.total ||
    !destination ||
    destination === source ||
    !preview.outlets.some((o) => o.id === destination) ||
    reason.length < 5 ||
    reason.length > 200
  )
    return;
  return {
    id: r.id,
    source,
    destination,
    change: {
      revision: preview.revision,
      assignment: preview.assignment,
      total: preview.total,
      paid: preview.paid ?? false,
      reason,
    },
  };
}
