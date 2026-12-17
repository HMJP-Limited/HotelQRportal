import { pos, vault } from '../desktop/bridge.js';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssistedPlacement } from '@hotelqr/contracts';
import { api, ApiError } from './api.js';
import { currentUser } from './auth.js';
import { inApp } from './mobile.js';
type Entry = {
  body: AssistedPlacement;
  destination: string;
  at: number;
  currency: string;
  failure?: string;
  number?: string;
};
const prefix = (user: string) => 'hotelqr.outbox.' + user + '.';
const key = (user: string, row: Entry) => prefix(user) + row.body.requestId;
const update = 'hotelqr:outbox';
function read(user: string): Entry[] {
  const rows: Entry[] = [];
  const keys = pos
    ? pos.keys(prefix(user))
    : Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  for (const k of keys) {
    if (!k?.startsWith(prefix(user))) continue;
    const row = JSON.parse((pos ? vault : localStorage).getItem(k)!) as Entry;
    if (row?.body?.payment?.method === 'cash_on_delivery' && key(user, row) === k) rows.push(row);
  }
  return rows.sort((a, b) => a.at - b.at);
}
function write(user: string, row: Entry) {
  (pos ? vault : localStorage).setItem(key(user, row), JSON.stringify(row));
  window.dispatchEvent(new Event(update));
}
export function enqueueCash(user: string, row: Entry) {
  if (row.body.payment?.method !== 'cash_on_delivery' || currentUser()?.id !== user)
    throw new Error('Only signed-in cash orders can be queued.');
  write(user, row);
}
export async function syncCash(user: string, only?: string) {
  if (pos && sessionStorage.getItem('pos.cash') !== 'true')
    throw new Error('Cash replay disabled on this till.');
  for (const row of read(user)) {
    if (!navigator.onLine || currentUser()?.id !== user) return;
    if (row.number || (only ? row.body.requestId !== only : row.failure)) continue;
    if (Date.now() - row.at > 8 * 3600000) {
      write(user, {
        ...row,
        failure: 'Expired. Check service orders before taking a replacement order.',
      });
      continue;
    }
    try {
      const result = await api<{ number: string }>('/api/v1/staff/assisted-orders', {
        method: 'POST',
        body: JSON.stringify(row.body),
      });
      if (!result.number) throw new Error('No order confirmation');
      write(user, { ...row, number: result.number, failure: undefined });
    } catch (e) {
      if (currentUser()?.id !== user) return;
      write(user, {
        ...row,
        failure:
          e instanceof ApiError ? e.message : 'No acknowledgement. Retry with the same order ID.',
      });
    }
  }
}
export function useOrderOutbox(user: string, active: boolean) {
  const client = useQueryClient();
  const [rows, set] = useState<Entry[]>([]);
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  useEffect(() => {
    if (!inApp() && !pos) return;
    function refresh() {
      try {
        set(read(user));
      } catch {
        warn('Order storage unavailable. Check this device before continuing.');
      }
    }
    refresh();
    window.addEventListener(update, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(update, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [user]);
  async function send(id?: string) {
    if (busy) return;
    wait(true);
    try {
      await syncCash(user, id);
      void client.invalidateQueries({ queryKey: ['assisted-menu', user] });
    } catch {
      warn('Check pending orders before trying again.');
    } finally {
      wait(false);
    }
  }
  const pending = rows.some((r) => !r.number && !r.failure);
  useEffect(() => {
    if (
      (!pos || sessionStorage.getItem('pos.cash') === 'true') &&
      active &&
      pending &&
      !busy &&
      !error &&
      navigator.onLine
    )
      void send();
  }, [active, pending, busy, user, error]);
  return {
    rows,
    busy,
    error,
    send,
    dismiss: (r: Entry) => {
      (pos ? vault : localStorage).removeItem(key(user, r));
      window.dispatchEvent(new Event(update));
    },
  };
}
