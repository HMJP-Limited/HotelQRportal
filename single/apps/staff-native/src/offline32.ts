import { saveGrants, validGrants, unchangedGrant, type Grant } from './grant34';
import * as Crypto from 'expo-crypto';
import { Client } from './client';
import { scope } from './policy';
import { canUnlock, pinWindow } from './pilot32';
export function clearGrant(id?: string) {
  saveGrants(id ? validGrants().filter((g) => g.id !== id) : []);
}
export function offlineProfiles() {
  return validGrants().map((g) => ({
    id: g.id,
    name: g.user.name,
    operator: g.user.id,
    outlet: g.o.id,
    until: g.at + pinWindow,
  }));
}
export function offlineProfile(user?: string) {
  return offlineProfiles().find((g) => !user || g.operator === user);
}
const hash = (salt: string, pin: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, salt + ':' + pin);
export async function prepare(c: Client, id: string, pin: string) {
  clearGrant(id);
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
  saveGrants([
    grant,
    ...validGrants().filter(
      (g) => g.user.id !== userId && g.o.id === o.id && g.profile?.station === p.station,
    ),
  ]);
}
let busy = false;
export async function unlock(id: string, pin: string) {
  if (busy) throw Error('Please wait');
  busy = true;
  try {
    const grants = validGrants(),
      grant = grants.find((g) => g.id === id);
    if (!grant || grant.id !== id) throw Error('Sign in online to refresh station access');
    grant.last = Date.now();
    grant.failures++;
    const pending = JSON.stringify(grant);
    saveGrants(grants);
    const digest = await hash(grant.salt, pin);
    // A fifth correct attempt is still valid. Compare against the exact stored state
    // before resetting attempts, so a revoked grant cannot be restored during hashing.
    const unchanged = unchangedGrant(id, pending);
    if (
      digest !== grant.digest ||
      !unchanged ||
      !canUnlock(grant.at, grant.last, grant.failures - 1, Date.now())
    )
      throw Error('Check your station PIN or sign in online');
    grant.failures = 0;
    saveGrants([grant, ...validGrants().filter((g) => g.id !== id)]);
    const c = new Client({ user: grant.user, localOnly: true });
    c.deadline = grant.at + pinWindow;
    c.profile = grant.profile;
    c.outlets = [grant.o];
    return c;
  } finally {
    busy = false;
  }
}
