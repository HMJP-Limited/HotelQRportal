import type { Line, Quote } from '../features/assisted-orders/page.js';
import { pos, vault } from '../desktop/bridge.js';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssistedPlacement } from '@hotelqr/contracts';
import { submitChecked } from './repeat-check.js';
import { api, ApiError } from './api.js';
import { currentUser } from './auth.js';
import { inApp } from './mobile.js';
export type Entry = {
  archived?: boolean;
  ticket?: {
    lines: Line[];
    quote: Quote;
    operator: string;
    hotel: string;
    terminal: string;
    version: string;
  };

  body: AssistedPlacement;
  destination: string;
  at: number;
  currency: string;
  failure?: string;
  number?: string;
  dailyNumber?: string;
};
const prefix = (user: string) => 'hotelqr.outbox.' + user + '.';
const key = (user: string, row: Entry) => prefix(user) + row.body.requestId;
const update = 'hotelqr:outbox';
export function read(user: string): Entry[] {
  const rows: Entry[] = [];
  const keys = pos
    ? pos.keys(prefix(user))
    : Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  for (const k of keys) {
    if (!k?.startsWith(prefix(user))) continue;
    const row = JSON.parse((pos ? vault : localStorage).getItem(k)!) as Entry;
    if (
      (row?.body?.payment?.method === 'cash_on_delivery' ||
        (pos &&
          row?.ticket &&
          ['manual_pos', 'manual_transfer'].includes(row.body.payment?.method ?? ''))) &&
      key(user, row) === k
    )
      rows.push(row);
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
  if ((pos ? vault : localStorage).getItem(key(user, row)))
    throw new Error('Order already saved. Check the original order before retrying.');
  write(user, row);
}
export function enqueueLocal(user: string, row: Entry) {
  if (
    currentUser()?.id !== user ||
    !pos ||
    pos.practice ||
    !row.ticket ||
    !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(row.body.payment?.method ?? '')
  )
    throw Error('This order cannot be saved offline.');
  if (vault.getItem(key(user, row))) throw Error('Check Saved for this order before retrying.');
  write(user, row);
}
// A second reconnect must wait for the first one before submitting shift totals.
const pendingSync = new Map<string, Promise<void>>();
export function syncCash(user: string, only?: string): Promise<void> {
  const running = pendingSync.get(user);
  if (running) return only ? running.then(() => syncCash(user, only)) : running;
  const task = replay(user, only).finally(() => pendingSync.delete(user));
  pendingSync.set(user, task);
  return task;
}
async function replay(user: string, only?: string) {
  for (const row of read(user)) {
    if (!navigator.onLine || currentUser()?.id !== user) return;
    if (row.number || (only ? row.body.requestId !== only : row.failure)) continue;
    if (
      pos &&
      row.body.payment?.method === 'cash_on_delivery' &&
      sessionStorage.getItem('pos.cash') !== 'true'
    ) {
      write(user, { ...row, failure: 'Cash queue disabled on this till. Ask a supervisor.' });
      continue;
    }
    if (Date.now() < row.at || (!only && Date.now() - row.at > 8 * 3600000)) {
      write(user, {
        ...row,
        failure: 'Expired. Verify the original order before retrying.',
      });
      continue;
    }
    try {
      const result = await submitChecked(
        (token) =>
          api<{ number: string; dailyNumber?: string }>('/api/v1/staff/assisted-orders', {
            method: 'POST',
            body: JSON.stringify(token ? { ...row.body, repeatCheck: token } : row.body),
            signal: AbortSignal.timeout(20000),
          }),
        !!only,
      );
      if (currentUser()?.id !== user) return;
      if (!result.number?.trim()) throw new Error('No order confirmation');
      write(user, {
        ...row,
        number: result.number,
        dailyNumber: result.dailyNumber,
        failure: undefined,
      });
    } catch (e) {
      if (currentUser()?.id !== user) return;
      if (pos && row.ticket && (!(e instanceof ApiError) || e.status >= 500 || e.status === 429))
        return;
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
        set(read(user).filter((r) => !r.archived));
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
    if (!pos && active && pending && !busy && !error && navigator.onLine) void send();
  }, [active, pending, busy, user, error]);
  return {
    rows,
    busy,
    error,
    send,
    dismiss: (r: Entry) => {
      if (pos && r.ticket && !r.number) return;
      if (pos && r.ticket && r.number) return write(user, { ...r, archived: true });
      (pos ? vault : localStorage).removeItem(key(user, r));
      window.dispatchEvent(new Event(update));
    },
  };
}
