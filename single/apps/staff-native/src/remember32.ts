import { revokeOperator, saveGrants } from './grant34';
import * as Store from 'expo-secure-store';
import * as Lock from 'expo-local-authentication';
const modeKey = 'native.saved.mode';
const plain = 'native.saved.device';
const secured = 'native.saved.biometric';
const opts = {
  requireAuthentication: true,
  keychainService: 'staff-resume-v1',
  authenticationPrompt: 'Unlock HotelQR Staff',
};
export type Remember = 'none' | 'device' | 'bio';
export function remembered(): Remember {
  const mode = Store.getItem(modeKey);
  return mode === 'bio' || mode === 'device' ? mode : 'none';
}
export function forget(user?: string, keepProfiles = false) {
  Store.setItem(modeKey, 'none');
  Store.setItem(plain, '');
  void Store.deleteItemAsync(secured, opts).catch(() => {});
  if (!keepProfiles) {
    if (user) revokeOperator(user);
    else saveGrants([]);
  }
}
export async function saveCredential(mode: Remember, secret: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error('Update the staff service first');
  const value = JSON.stringify({ secret, id });
  if (mode === 'bio') {
    await Store.setItemAsync(secured, value, opts);
    Store.setItem(plain, '');
  } else if (mode === 'device') {
    await Store.deleteItemAsync(secured, opts);
    Store.setItem(plain, value);
  }
  Store.setItem(modeKey, mode);
}
export async function unlockCredential() {
  const mode = remembered();
  const data =
    mode === 'bio'
      ? await Store.getItemAsync(secured, opts)
      : mode === 'device'
        ? Store.getItem(plain)
        : null;
  if (!data) throw Error('Use full sign-in to set up this device again');
  const { id, secret } = JSON.parse(data);
  if (
    mode === 'device' &&
    Store.getItem('lock.' + id) === 'yes' &&
    !(await Lock.authenticateAsync({ promptMessage: 'Unlock staff workspace' })).success
  )
    throw Error('Unlock cancelled');
  return { id, secret };
}
