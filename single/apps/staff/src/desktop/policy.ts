import { api } from '../lib/api.js';
import { revokeSession } from '../lib/auth.js';
import { pos } from './bridge.js';

// Resolve policy before picking a route or reading the last operator's till settings.
export async function activateTerminal() {
  if (!pos) return true;
  sessionStorage.removeItem('pos.cash');
  try {
    const policy = await api<{
      name: string;
      start: string;
      station?: string;
      printer: string;
      cash: boolean;
      outletId: string;
    }>('/api/v1/staff/mobile/terminal', {
      method: 'POST',
      body: JSON.stringify({ version: pos.version }),
      signal: AbortSignal.timeout(10000),
    });
    if (!policy?.name || typeof policy.cash !== 'boolean') throw Error('Invalid terminal policy');
    if (pos.read('settings.name') !== policy.name) throw Error('Terminal approval failed');
    sessionStorage.setItem('pos.cash', String(policy.cash));
    return true;
  } catch {
    void revokeSession();
    return false;
  }
}
