import { frontDeskAccount } from '../../../packages/contracts/src/staff-permissions';
import * as Store from 'expo-secure-store';
import type { Client } from './client';
import type { User, Outlet } from './policy';
import { canUnlock } from './pilot32';
export type Grant = {
  id: string;
  user: User;
  o: Outlet;
  profile: Client['profile'];
  at: number;
  last: number;
  failures: number;
  salt: string;
  digest: string;
};
const key = 'approved.offline.station';
export function saveGrants(rows: Grant[]) {
  Store.setItem(key, rows.length ? JSON.stringify(rows.slice(0, 8)) : '');
}
export function validGrants() {
  const raw = Store.getItem(key);
  if (!raw) return [];
  try {
    const data = JSON.parse(raw),
      rows: Grant[] = Array.isArray(data) ? data : [data];
    const valid = rows.filter(
      (g) =>
        g?.id &&
        g.user?.id &&
        Array.isArray(g.user.roles) &&
        !frontDeskAccount(g.user) &&
        g.profile?.cash &&
        g.o?.id === g.profile.outletId &&
        canUnlock(g.at, g.last, g.failures, Date.now()),
    );
    if (valid.length !== rows.length) saveGrants(valid);
    return valid;
  } catch {
    saveGrants([]);
    return [];
  }
}
export function revokeOperator(user: string) {
  saveGrants(validGrants().filter((g) => g.user.id !== user));
}
export function unchangedGrant(id: string, snapshot: string) {
  const rows: Grant[] = JSON.parse(Store.getItem(key) || '[]');
  return Array.isArray(rows) && JSON.stringify(rows.find((g) => g.id === id)) === snapshot;
}
