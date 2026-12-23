import { api, ApiError } from '../lib/api.js';
import { vault } from './bridge.js';
import type { Templates } from './print-template.js';
const key = (user: string, id: string) => 'hotelqr.catalogue.' + user + '.templates.' + id;
export function storedTemplates(user: string, id: string): Templates {
  const result = JSON.parse(vault.getItem(key(user, id)) || 'null');
  if (result?.version !== 1 || result.outletId !== id)
    throw Error('Reconnect to sync the QR Admin print template for this outlet.');
  return result;
}
export async function syncTemplates(user: string, id: string) {
  try {
    const result = await api<Templates>('/api/v1/staff/mobile/printing/' + id + '/templates');
    if (result.version !== 1 || result.outletId !== id) throw Error('Check outlet print templates');
    vault.setItem(key(user, id), JSON.stringify(result));
  } catch (e) {
    if (e instanceof ApiError && [401, 403, 404].includes(e.status))
      vault.removeItem(key(user, id));
    throw e;
  }
}
