import { afterEach, describe, it, vi, expect } from 'vitest';
import { Client } from './src/client';

vi.mock('expo-secure-store', () => ({ getItem: () => 'a'.repeat(64) }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, NativeModules: {} }));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-print', () => ({}));
vi.mock('expo-sharing', () => ({}));
vi.mock('expo-crypto', () => ({}));
// Real SQL and transaction boundaries. SQLCipher itself is exercised on Android.
vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  return {
    openDatabaseSync: () => ({
      execSync: (sql) => db.exec(sql),
      getFirstSync: (sql, ...values) =>
        sql === 'PRAGMA cipher_version' ? { version: 'test' } : db.prepare(sql).get(...values),
      getAllSync: (sql, ...values) => db.prepare(sql).all(...values),
      runSync: (sql, ...values) => db.prepare(sql).run(...values),
      withTransactionSync: (fn) => {
        db.exec('BEGIN');
        try {
          fn();
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    }),
  };
});
const o = { id: 'a', propertyId: 'hotel', isAcceptingOrders: true };
const other = { ...o, id: 'b' };
const client = (id = 'one', role = 'waiter') =>
  new Client({
    accessToken: 'test',
    user: { id, roles: [{ role, propertyId: 'hotel', outletId: o.id }] },
  });
const order = (id) => ({
  body: { outletId: o.id, requestId: id, payment: { method: 'cash_on_delivery' } },
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('Local recovery and replay', () => {
  it('restores drafts only to the same staff member and outlet, then clears on confirmation', () => {
    const c = client();
    c.save(o, 'draft', { cart: [1] });
    c.save(o, 'placing', { requestId: 'abc' });
    expect(client().read(o, 'draft')).toEqual({ cart: [1] });
    expect(client('other').read(o, 'draft')).toBeUndefined();
    expect(c.read(other, 'placing')).toBeUndefined();
    client().finishOrder(o, {
      number: 'A',
      id: 'a',
      paymentMethod: 'card',
      status: 'cart_pending',
    });
    expect(c.read(o, 'placing')).toBeUndefined();
    expect(c.read(o, 'draft')).toBeUndefined();
    expect(c.read(o, 'receipt').number).toBe('A');
    expect(c.records(o, 'pending-card:')).toHaveLength(1);
  });
  it('keeps an uncertain collection across process restarts and sends the original ID once retried', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(Error('lost connection'))
      .mockResolvedValueOnce(new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    const args = [
      '/staff/till/collect',
      { orderId: '1', amountMinor: 400, requestId: 'original' },
      'POST',
      'original',
      'Cash',
    ];
    await expect(client('cash', 'cashier').submit(o, ...args)).rejects.toThrow('lost connection');
    const c = client('cash', 'cashier');
    expect(c.records(o, 'cash:')).toHaveLength(1);
    await expect(
      c.submit(o, args[0], { ...args[1], amountMinor: 600 }, 'POST', 'second', 'Cash'),
    ).rejects.toThrow('Unconfirmed');
    await c.submit(o, args[0], { ...args[1], requestId: 'new' }, 'POST', 'new', 'Cash');
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [, opts] of fetch.mock.calls) {
      expect(opts.headers['Idempotency-Key']).toBe('original');
      expect(JSON.parse(opts.body)).toEqual(args[1]);
    }
    expect(c.records(o, 'cash:')).toHaveLength(0);
  });
  it('replays a cash order once across reconnection and overlapping syncs, preserving its request ID', async () => {
    const c = client('offline');
    const row = order('x');
    c.enqueue(o, row);
    c.enqueue(o, row);
    const fetch = vi.fn().mockResolvedValue(new Response('{"number":"A"}'));
    vi.stubGlobal('fetch', fetch);
    await c.sync(other);
    await client('offline', 'kitchen').sync(o);
    expect(fetch).not.toHaveBeenCalled();
    await Promise.all([c.sync(o), c.sync(o)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(row.body);
    expect(c.jobs(o)).toHaveLength(0);
  });
  it('retains expired cash orders for reconciliation without automatic replay', async () => {
    vi.useFakeTimers();
    const c = client('expired');
    c.enqueue(o, order('stale'));
    vi.setSystemTime(Date.now() + 9 * 3600000);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const fresh = client('expired');
    await fresh.sync(o, 'stale');
    expect(fetch).not.toHaveBeenCalled();
    expect(fresh.jobs(o)[0].expired).toBe(true);
  });
});
