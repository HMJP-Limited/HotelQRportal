import * as Store from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { Client } from './client';
import { scope, type User, type Outlet } from './policy';
import { canUnlock, pinWindow } from './pilot32';
type Grant = {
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
function read(): Grant | undefined {
  const raw = Store.getItem(key);
  if (!raw) return;
  const g: Grant = JSON.parse(raw);
  if (canUnlock(g.at, g.last, g.failures, Date.now())) return g;
  clearGrant();
}
export function clearGrant() {
  Store.setItem(key, '');
}
export function offlineProfile() {
  try {
    const grant = read();
    return (
      grant && {
        id: grant.id,
        name: grant.user.name,
        operator: grant.user.id,
        outlet: grant.o.id,
        until: grant.at + pinWindow,
      }
    );
  } catch {
    return;
  }
}
const hash = (salt: string, pin: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, salt + ':' + pin);
export async function prepare(c: Client, id: string, pin: string) {
  clearGrant();
  const p = c.profile,
    o = c.outlets.find((v) => v.id === p?.outletId);
  if (!o || !p?.cash || !id || !/^\d{6}$/.test(pin) || !scope(c.user, o).basic('/assisted-orders'))
    return;
  const salt = Crypto.randomUUID(),
    at = Date.now();
  const { name, id: userId } = c.user;
  const grant: Grant = {
    id,
    at,
    last: at,
    failures: 0,
    salt,
    digest: await hash(salt, pin),
    o,
    profile: p,
    user: { id: userId, name, email: '', roles: scope(c.user, o).roles },
  };
  Store.setItem(key, JSON.stringify(grant));
}
let busy = false;
export async function unlock(id: string, pin: string) {
  if (busy) throw Error('Please wait');
  busy = true;
  try {
    const grant = read();
    if (!grant || grant.id !== id) throw Error('Sign in online to refresh station access');
    grant.last = Date.now();
    grant.failures++;
    const pending = JSON.stringify(grant);
    Store.setItem(key, pending);
    const digest = await hash(grant.salt, pin);
    if (
      digest !== grant.digest ||
      Store.getItem(key) !== pending ||
      !canUnlock(grant.at, grant.last, grant.failures - 1, Date.now())
    )
      throw Error('Check your station PIN or sign in online');
    grant.failures = 0;
    Store.setItem(key, JSON.stringify(grant));
    const c = new Client({ user: grant.user, localOnly: true });
    c.deadline = grant.at + pinWindow;
    c.profile = grant.profile;
    c.outlets = [grant.o];
    return c;
  } finally {
    busy = false;
  }
}
