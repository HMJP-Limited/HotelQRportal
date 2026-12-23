/* global Blob, Response */
import { PDFDocument } from 'pdf-lib';
import { beforeEach, afterEach, describe, it, vi, expect } from 'vitest';
import { Client } from './src/client';
vi.mock('expo', () => ({ reloadAppAsync: vi.fn() }));

vi.mock('expo-local-authentication', () => ({ authenticateAsync: vi.fn() }));
vi.mock('expo-secure-store', () => ({
  getItem: () => 'a'.repeat(64),
  setItem: vi.fn(),
  deleteItemAsync: async () => {},
}));
const printer = vi.hoisted(() => ({
  direct: vi.fn(),
  systemPrint: vi.fn(),
  cleanup: vi.fn(),
  automaticReady: vi.fn(),
  directFor: vi.fn(),
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: { HotelPrinter: printer },
}));
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache/' },
  File: class {
    constructor(base, name) {
      this.uri = base + name;
    }
    create() {
      this.exists = true;
    }
    write(data) {
      this.contents = data;
    }
    delete() {
      printer.cleanup(this.contents);
    }
  },
}));
vi.mock('expo-print', () => ({}));
vi.mock('expo-sharing', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'receipt' }));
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
const printTemplates = (site) => ({
  version: 1,
  propertyId: site.propertyId,
  outletId: site.id,
  zone: 'Africa/Lagos',
  name: 'Test Hotel',
  design: 'heritage',
  margin: 3,
  automatic: { sales: true, kitchen: true, bar: false },
  documents: ['kot', 'check', 'sales'].map((kind) => ({
    kind,
    paper: '58mm',
    footer: 'Hotel',
    logo: false,
    staff: false,
    contact: false,
    font: 'large',
    spacing: 'normal',
    copies: 1,
  })),
});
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
it('protects unresolved work across users and outlets until a mobile update is safe', () => {
  const prior = client('earlier');
  const current = client('next');
  for (const key of [
    'placing',
    'delivery:job',
    'kds:ticket',
    'cash:order',
    'split:check',
    'manual:transfer',
    'checkout:bill',
    'pending-card:bill',
    'terminal:bill',
    'correction:void',
  ]) {
    expect(current.updateHolds().pending).toBe(false);
    prior.save(other, key, {});
    expect(current.updateHolds().pending).toBe(true);
    prior.save(other, key);
    expect(current.updateHolds().pending).toBe(false);
  }
  prior.save(other, 'print-results', [{ job: 'proof' }]);
  expect(current.updateHolds().printing).toBe(true);
  prior.save(other, 'print-results', []);
  expect(current.updateHolds().printing).toBe(false);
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
    await expect(
      c.submit(o, args[0], { ...args[1], requestId: 'new' }, 'POST', 'new', 'Cash'),
    ).rejects.toThrow('Check collection first');
    await c.submit(o, ...args);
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
  it('keeps a rejected offline sale until the operator accepts the new total for that outlet', async () => {
    const c = client('reprice');
    const row = order('original-id');
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"code":"CONFLICT","message":"Price changed"}}', { status: 409 }),
      )
      .mockResolvedValueOnce(new Response('{"number":"A"}'));
    vi.stubGlobal('fetch', fetch);
    c.enqueue(o, row);
    await c.sync(o);
    await c.sync(o);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(c.jobs(o)[0].problem).toBeTruthy();
    const draft = { ...row.body, requestId: 'new-id', serviceUnits: 2, pricingRevision: 4 };
    await expect(c.reprice(other, row.body.requestId, draft, 250000)).rejects.toThrow();
    await expect(
      c.reprice(o, row.body.requestId, { ...draft, waiverReason: 'override' }, 250000),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    await c.reprice(o, row.body.requestId, draft, 250000);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      requestId: row.body.requestId,
      serviceUnits: 2,
      expectedTotalMinor: 250000,
      pricingRevision: 4,
    });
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

describe('Receipt printing', () => {
  let uri;
  beforeEach(async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]);
    uri = await pdf.saveAsBase64({ dataUri: true });
  });
  function receipt() {
    vi.stubGlobal(
      'FileReader',
      class {
        readAsDataURL() {
          this.result = uri;
          this.onload();
        }
      },
    );
    const c = client();
    vi.spyOn(c, 'api').mockResolvedValue(new Blob([]));
    return c.document('/test/print/receipt');
  }
  it.each([true, false])(
    'tracks the outcome of automatic amendment printing, printer returned %s',
    async (accepted) => {
      const c = client('change-' + accepted, 'kitchen');
      c.outlets = [o];
      printer.automaticReady.mockResolvedValue(true);
      printer.directFor.mockReset().mockResolvedValue(accepted);
      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL() {
            this.result = uri;
            this.onload();
          }
        },
      );
      const api = vi.spyOn(c, 'api').mockResolvedValue(new Blob([]));
      const ticket = { id: 'job', station: 'hot' };
      await expect(c.changePrint(other, ticket, true)).rejects.toThrow();
      expect(api).not.toHaveBeenCalled();
      const work = c.changePrint(o, ticket, true);
      if (accepted) await work;
      else await expect(work).rejects.toThrow();
      expect(printer.directFor).toHaveBeenCalledTimes(1);
      expect(printer.directFor).toHaveBeenCalledWith(c.printerKey(o, 'kitchen'), uri);
      expect(api).toHaveBeenCalledTimes(2);
      const [url, claim] = api.mock.calls[0];
      expect(url).toBe('/staff/assisted-orders/outlets/a/changes/job');
      expect(claim.action).toBe('original');
      expect(api).toHaveBeenLastCalledWith(url, {
        attempt: claim.attempt,
        action: accepted ? 'submitted' : 'uncertain',
      });
    },
  );
  it('previews a department PDF without a print and reports the system job against its request', async () => {
    vi.stubGlobal(
      'FileReader',
      class {
        readAsDataURL() {
          this.result = uri;
          this.onload();
        }
      },
    );
    const c = client('reports', 'runner');
    c.outlets = [o];
    c.api = vi
      .fn()
      .mockResolvedValueOnce(new Blob([]))
      .mockResolvedValueOnce({ teams: [{ team: 'bar', paper: 'a4', copies: 3 }] })
      .mockResolvedValueOnce(new Blob([]))
      .mockResolvedValue({ saved: true });
    c.output = vi.fn().mockResolvedValue('Sent to printer');
    expect(await c.previewService(o, 'bar', 'task')).toBe(uri);
    expect(c.api.mock.calls[0][1]).toEqual({ team: 'bar', id: 'task', preview: true });
    expect(c.output).not.toHaveBeenCalled();
    await c.servicePrint(o, 'bar', 'task');
    await c.flushResults(o);
    expect(c.output).toHaveBeenCalledOnce();
    expect(c.api.mock.calls[2][1].jobs).toEqual(['receipt']);
    expect(c.api.mock.calls[3][1]).toMatchObject({
      team: 'bar',
      job: 'receipt',
      request: 'task',
      action: 'submitted',
    });
  });
  it('passes the cached PDF to the Android adapter and removes it after handoff', async () => {
    printer.direct.mockResolvedValueOnce(false);
    printer.systemPrint.mockImplementationOnce(async (path) => {
      expect(path).toBe('file:///cache/HotelQR-receipt.pdf');
      expect(printer.cleanup).not.toHaveBeenCalled();
    });
    await receipt();
    expect(printer.systemPrint).toHaveBeenCalledOnce();
    expect(printer.cleanup).toHaveBeenCalledWith(uri.split(',')[1]);
  });
  it('never sends a second copy to the system dialog after direct printing', async () => {
    printer.systemPrint.mockClear();
    printer.direct.mockResolvedValueOnce(true);
    await receipt();
    expect(printer.direct).toHaveBeenLastCalledWith(uri);
    expect(printer.systemPrint).not.toHaveBeenCalled();
  });
});
describe('Offline feeds, dispatch and receipts', () => {
  it('restores a menu only for the same assignment until expiry', async () => {
    const c = client('menus');
    c.outlets = [o];
    const url = '/staff/assisted-orders/outlets/a';
    vi.stubGlobal('fetch', async () => new Response('{"items":[1]}'));
    await c.api(url);
    expect(client('menus').cached(o, url)).toEqual({ items: [1] });
    expect(client('menus', 'kitchen').cached(o, url)).toBeUndefined();
    expect(client('different').cached(o, url)).toBeUndefined();
    expect(c.cached(other, url)).toBeUndefined();
    const v = c.read(o, 'feed:menu');
    c.save(o, 'feed:menu', { ...v, at: Date.now() - 9 * 3600000 });
    expect(c.cached(o, url)).toBeUndefined();
  });
  it('replays a matching delivery once and flags stale assignments', async () => {
    const c = client('deliver', 'runner');
    c.outlets = [o];
    const row = {
      ticket: 'x',
      before: 'out_for_delivery',
      revision: 4,
      path: '/staff/orders/x/delivered',
      method: 'POST',
      body: {},
    };
    const ticket = { id: 'x', claimedByStaff: 'deliver', revision: 4, status: 'out_for_delivery' };
    c.api = vi
      .fn()
      .mockResolvedValueOnce([ticket])
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce([{ ...ticket, claimedByStaff: 'second' }]);
    c.save(o, 'delivery:x', row);
    await c.sync(o);
    expect(c.read(o, 'delivery:x')).toBeUndefined();
    expect(c.api).toHaveBeenCalledWith(row.path, {}, 'POST');
    c.save(o, 'delivery:x', row);
    await c.sync(o);
    expect(c.read(o, 'delivery:x').problem).toContain('assignment');
    expect(c.api).toHaveBeenCalledTimes(3);
  });
  it('does not reprint a confirmed payment when the printer fails', async () => {
    const c = client('payment', 'cashier');
    c.outlets = [o];
    c.save(o, 'auto-print', true);
    c.api = vi.fn().mockResolvedValue({ automatic: { sales: true } });
    c.document = vi.fn().mockRejectedValue(Error('Paper out'));
    expect(await c.automaticReceipt(o, 'ABC', 'cash:42')).toContain('Payment recorded');
    await c.automaticReceipt(o, 'ABC', 'cash:42');
    expect(c.document).toHaveBeenCalledTimes(1);
  });
});
describe('Check collection', () => {
  it('checks a lost manual confirmation with its original reference without posting it again', async () => {
    const c = client('verify', 'cashier');
    c.outlets = [o];
    const path = '/staff/outlets/' + o.id + '/manual-payments/order/confirm';
    const api = vi
      .spyOn(c, 'api')
      .mockRejectedValueOnce(Error('lost'))
      .mockResolvedValueOnce({ confirmed: false })
      .mockResolvedValueOnce({ confirmed: true, number: 'Bill' });
    await expect(
      c.submit(o, path, { reference: 'TEST', amountMinor: 100 }, 'POST', 'a', 'Payment'),
    ).rejects.toThrow();
    const ref = 'manual:' + path;
    await c.checkCollection(o, ref);
    expect(c.read(o, ref)).toBeTruthy();
    await c.checkCollection(o, ref);
    expect(c.read(o, ref)).toBeUndefined();
    expect(api.mock.calls.map((x) => x[0])).toEqual([
      path,
      ...Array(2).fill('/staff/outlets/' + o.id + '/till/verify'),
    ]);
    expect(api.mock.calls[2][1]).toEqual({
      orderId: 'order',
      reference: 'TEST',
      amountMinor: 100,
      kind: 'manual',
    });
  });
});
describe('Central print policy and status recovery', () => {
  it('respects disabled automatic sales even when device printing is on', async () => {
    const c = client('off', 'cashier');
    c.outlets = [o];
    c.save(o, 'auto-print', true);
    c.api = vi.fn().mockResolvedValue({ automatic: { sales: false } });
    c.document = vi.fn();
    await c.automaticReceipt(o, 'ABC', 'cash:42');
    expect(c.document).not.toHaveBeenCalled();
  });
  it('sends one physical job and only retries its report on reconnect', async () => {
    const c = client('retry', 'cashier');
    c.outlets = [o];
    c.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: '1' });
    c.api = vi
      .fn()
      .mockResolvedValueOnce({ repeat: false })
      .mockRejectedValueOnce(Error('Offline'))
      .mockResolvedValue({ ok: true });
    c.output = vi.fn().mockResolvedValue('Sent to printer');
    await c.issue(o, 'ABC', 'sales', 'print');
    expect(c.orderFile.mock.calls[0][1]).toMatch(/document=sales&print=1$/);
    expect(c.read(o, 'print-results')).toHaveLength(1);
    expect(c.read(other, 'print-results')).toBeUndefined();
    await c.flushResults(o);
    expect(c.api.mock.calls[0][0]).toMatch(/original$/);
    expect(c.api.mock.calls[1]).toEqual(c.api.mock.calls[2]);
    expect(c.read(o, 'print-results')).toEqual([]);
    expect(c.output).toHaveBeenCalledOnce();
    expect(c.history(o)[0].state).toBe('Sent to printer');
  });
  it('refuses a delivery slip when current permissions no longer allow it', async () => {
    const c = client('denied', 'runner');
    c.outlets = [o];
    c.api = vi.fn().mockResolvedValue({ documents: [] });
    c.output = vi.fn();
    await expect(c.extra(o, 'dispatch', 'a', '/pdf')).rejects.toThrow('unavailable');
    expect(c.output).not.toHaveBeenCalled();
  });
  it('keeps verified offline clocks scoped and expires them with the saved PDFs', () => {
    const c = client('clock');
    c.outlets = [o];
    vi.useFakeTimers();
    c.storeFeed('/staff/mobile/activity/a', { zone: 'Africa/Lagos' });
    expect(c.hotelZone(o)).toBe('Africa/Lagos');
    expect(c.hotelZone(other)).toBe('');
    expect(client('other-clock').hotelZone(o)).toBe('');
    vi.advanceTimersByTime(8 * 3600000);
    expect(c.hotelZone(o)).toBe('');
  });
  it('looks up the approved hotel clock only on a repeat and stops if unavailable', async () => {
    const c = client('repeat', 'runner');
    c.outlets = [o];
    c.api = vi.fn(async (path) =>
      path.includes('/activity/') ? {} : { documents: [{ kind: 'dispatch', paper: '76mm' }] },
    );
    c.output = vi.fn().mockResolvedValue('Sent to printer');
    c.copyReason = vi.fn().mockResolvedValue('Printer fault');
    const send = () =>
      c.extra(o, 'dispatch', 'delivery', 'data:application/pdf;base64,JVBERi0xLjQ=');
    await send();
    expect(c.api).not.toHaveBeenCalledWith('/staff/mobile/activity/a');
    await expect(send()).rejects.toThrow('hotel time zone');
    expect(c.api).toHaveBeenCalledWith('/staff/mobile/activity/a');
    expect(c.output).toHaveBeenCalledTimes(1);
    expect(c.history(o)).toHaveLength(1);
  });
  it('uses the report clock without a secondary lookup and marks every sheet', async () => {
    const c = client('report-clock', 'manager');
    c.outlets = [o];
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.addPage([180, 170]);
    doc.addPage([180, 200]);
    const uri = await doc.saveAsBase64({ dataUri: true });
    c.api = vi.fn().mockResolvedValue({ documents: [{ kind: 'summary', paper: '76mm' }] });
    c.output = vi.fn().mockResolvedValue('Sent to printer');
    c.copyReason = vi.fn().mockResolvedValue('Supervisor copy');
    const send = () => c.extra(o, 'summary', 'shift-1', uri, false, 'Africa/Lagos');
    await send();
    await send();
    expect(c.api).not.toHaveBeenCalledWith('/staff/mobile/activity/a');
    const marked = await PDFDocument.load(c.output.mock.calls[1][0]);
    expect(marked.getPages().map((v) => v.getHeight())).toEqual([188, 218]);
  });
  it('treats a system dialog as unconfirmed', async () => {
    const c = client('system', 'runner');
    c.outlets = [o];
    c.api = vi.fn().mockResolvedValue({ documents: [{ kind: 'dispatch', paper: 'a4' }] });
    c.output = vi.fn().mockResolvedValue('System dialog opened');
    await c.extra(o, 'dispatch', 'a', 'data:application/pdf;base64,JVBERi0xLjQ=');
    expect(c.api.mock.calls[1][1]).toMatchObject({ outcome: 'unconfirmed', route: 'system' });
  });
});
describe('Pilot 12 print recovery', () => {
  function sale(id) {
    const c = client(id, 'cashier');
    c.outlets = [o];
    c.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: 'order-id' });
    c.output = vi.fn().mockResolvedValue('Sent to printer');
    c.api = vi.fn().mockResolvedValue({ repeat: false, automatic: { sales: true } });
    return c;
  }
  it('retries acknowledgement only when a successful submission lost its response', async () => {
    const c = sale('ack');
    c.api.mockImplementation(async (path) => {
      if (path.endsWith('/seen')) throw Error('offline');
      return { repeat: false };
    });
    await expect(c.printIncoming(o, 'guest', 'A')).rejects.toThrow('Retry Mark seen');
    expect(c.records(o, 'seen-pending:')).toHaveLength(1);
    expect(c.records(other, 'seen-pending:')).toHaveLength(0);
    await expect(c.printIncoming(o, 'guest', 'A')).rejects.toThrow('Already submitted');
    c.api.mockResolvedValue({});
    await c.acknowledge(o, 'guest');
    expect(c.output).toHaveBeenCalledOnce();
    expect(c.records(o, 'seen-pending:')).toHaveLength(0);
  });
  it('never acknowledges a print dialog and retains the uncertain outcome on restart', async () => {
    const c = sale('dialog');
    c.output.mockResolvedValue('System dialog opened');
    await c.printIncoming(o, 'guest', 'A');
    expect(c.api.mock.calls.some(([path]) => path.endsWith('/seen'))).toBe(false);
    const reopened = sale('dialog');
    expect(reopened.updateHolds().printing).toBe(true);
    expect(reopened.records(o, 'review-print:')).toHaveLength(1);
    reopened.resolvePrint(o, 'receipt', true);
    expect(reopened.records(o, 'review-print:')).toHaveLength(0);
  });
  it('retains a failed preparation without setting a duplicate guard until dispatch', async () => {
    const c = sale('recover');
    c.save(o, 'auto-print', true);
    c.api.mockRejectedValueOnce(Error('offline'));
    await c.automaticReceipt(o, 'ABC', 'cash:9');
    expect(c.read(o, 'printed:cash:9')).toBeUndefined();
    expect(c.records(o, 'receipt-queue:')).toHaveLength(1);
    await c.automaticReceipt(o, 'ABC', 'cash:9', true);
    expect(c.records(o, 'receipt-queue:')).toHaveLength(0);
    expect(c.read(o, 'printed:cash:9')).toBe(true);
    await c.automaticReceipt(o, 'ABC', 'cash:9');
    expect(c.output).toHaveBeenCalledOnce();
  });
});

describe('Pilot 13 managed devices', () => {
  it('separates receipt, bar and kitchen destinations by outlet', () => {
    const c = client('routes');
    c.profile = {
      cash: false,
      routes: [
        {
          outletId: o.id,
          route: 'kitchen',
          model: 'xp80',
          silent: true,
          address: '192.168.1.20:9100',
          backup: '192.168.1.21:9100',
        },
      ],
    };
    expect(c.printerKey(o, 'kitchen')).toBe(
      'kitchen|a|192.168.1.20:9100|192.168.1.21:9100|xp80|true',
    );
    expect(c.printerKey(o, 'receipt')).toBe('receipt|a');
    expect(c.printerKey(other, 'kitchen')).toBe('kitchen|b');
    expect(c.printerKey(o, 'bar')).toBe('bar|a');
    expect(() => c.enqueue(o, order('denied'))).toThrow('disabled');
  });
  it('holds an existing cash job when the device is reassigned to online only', async () => {
    const c = client('policy');
    c.enqueue(o, order('held'));
    c.profile = { cash: false, routes: [] };
    const api = vi.spyOn(c, 'api');
    await c.sync(o);
    expect(api).not.toHaveBeenCalled();
    expect(c.jobs(o)).toHaveLength(1);
  });
  it('uses the captured job outlet for direct printing', async () => {
    const c = client('thermal');
    printer.directFor = vi.fn().mockResolvedValue(true);
    const uri = 'data:application/pdf;base64,JVBERi0xLjQ=';
    await c.output(uri, false, 'pdf', 'receipt', false, o);
    expect(printer.directFor).toHaveBeenCalledWith('receipt|a', uri);
  });
});
it('isolates failed terminal lookups and clears only a reviewed closed reference', async () => {
  const c = client('recovery16', 'cashier');
  c.outlets = [o];
  const stamp = Date.now() - 200000;
  for (const id of ['one', 'two', 'three']) c.save(o, 'terminal:' + id, stamp);
  c.api = vi.fn(async (path) => {
    if (path.endsWith('/one/recovery')) throw Error('timeout');
    return { closed: true, reviewed: path.endsWith('/two/recovery'), number: path };
  });
  await c.reconcileTerminals(o);
  expect(c.api).toHaveBeenCalledTimes(3);
  expect(c.read(o, 'terminal:two')).toBeUndefined();
  expect(c.read(o, 'terminal:three')).toBe(stamp);
  expect(c.read(o, 'recovery:terminal:one').attempts).toBe(1);
  expect(c.api.mock.calls.every((args) => args.length === 1)).toBe(true);
});
it('resumes unsent jobs for the original actor but never replays an uncertain write', async () => {
  const c = client('spool16', 'cashier');
  c.outlets = [o];
  c.orderFile = vi.fn().mockRejectedValueOnce(new TypeError('network'));
  await expect(c.issue(o, 'ABC', 'sales', 'print')).rejects.toThrow();
  const waiting = c.records(o, 'spool:')[0];
  expect(waiting.value.attempts).toBe(1);
  expect(client('other16', 'cashier').records(o, 'spool:')).toHaveLength(0);
  const next = client('spool16', 'cashier');
  next.outlets = [o];
  next.save(o, waiting.ref, { ...waiting.value, next: 0 });
  next.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: '1' });
  next.output = vi.fn().mockRejectedValueOnce(Error('power loss'));
  next.api = vi.fn().mockResolvedValue({ repeat: false });
  await next.resumePrints(o);
  await next.resumePrints(o);
  expect(next.output).toHaveBeenCalledOnce();
  expect(next.records(o, 'spool:')).toHaveLength(0);
  expect(next.records(o, 'review-print:')).toHaveLength(1);
});

it('respects a managed retry budget, paused recovery and a failed audit', async () => {
  const c = client('p17', 'cashier');
  c.outlets = [o];
  c.profile = { operations: { printMinutes: 5, attempts: 1, retrySeconds: 15 } };
  c.orderFile = vi.fn().mockRejectedValue(new TypeError('network'));
  await expect(c.issue(o, 'A1', 'sales', 'print')).rejects.toThrow();
  const row = c.records(o, 'spool:')[0];
  expect(row.value.problem).toBeTruthy();
  c.save(o, row.ref, { ...row.value, next: 0, problem: undefined });
  await c.resumePrints(o);
  expect(c.orderFile).toHaveBeenCalledOnce();
  c.profile.operations.attempts = 3;
  c.api = vi.fn().mockResolvedValue({});
  await c.setRecovery(o, true);
  await c.resumePrints(o);
  expect(c.orderFile).toHaveBeenCalledOnce();
  c.api = vi.fn().mockRejectedValue(Error('unavailable'));
  await expect(c.reviewWaiting(o, row.ref, 'retry')).rejects.toThrow();
  expect(c.orderFile).toHaveBeenCalledOnce();
  c.api = vi.fn().mockResolvedValue({});
  await c.reviewWaiting(o, row.ref, 'cancel');
  expect(c.records(o, 'spool:')).toHaveLength(0);
});
it('validates settlement imports without silently accepting duplicate rows', async () => {
  const { statementRows } = await import('./src/statement');
  expect(statementRows('reference,currency,amount\r\nQ1,ngn,1.10')[0]).toEqual({
    reference: 'Q1',
    currency: 'NGN',
    amountMinor: 110,
  });
  for (const input of [
    'ref,NGN,1,000',
    'ref,NGN,1\nref,NGN,1',
    'a,usd,-2',
    'a,ngn,0.001',
    'reference,currency,amount',
  ])
    expect(() => statementRows(input)).toThrow();
});
it('protects originals after history rollover and requires consent on another device', async () => {
  const c = client('original19', 'cashier');
  c.outlets = [o];
  c.api = vi.fn().mockResolvedValue({ repeat: false });
  c.output = vi.fn().mockResolvedValue('Sent to printer');
  c.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: 'sale-19' });
  c.copyReason = vi.fn().mockResolvedValue('');
  await c.issue(o, 'sale-19', 'sales', 'print');
  c.save(o, 'print-journal', []);
  await c.issue(o, 'sale-19', 'sales', 'print');
  expect(c.copyReason).toHaveBeenCalledOnce();
  expect(c.output).toHaveBeenCalledOnce();
  const b = client('remote19', 'cashier');
  b.outlets = [o];
  b.orderFile = c.orderFile;
  b.api = vi.fn().mockResolvedValue({ repeat: true });
  b.copyReason = vi.fn().mockResolvedValue('Customer request');
  b.output = vi.fn().mockResolvedValue('Sent to printer');
  await b.issue(o, 'sale-19', 'sales', 'print');
  expect(b.copyReason).toHaveBeenCalledOnce();
  expect(b.orderFile.mock.calls.at(-1)[1]).toContain('reprint=1');
  expect(b.history(o)[0].reason).toBe('Customer request');
});
it('limits offline storage per operator and outlet', () => {
  const c = client('limits19', 'cashier');
  c.save(o, 'cache-policy', { limit: 12, hours: 4 });
  for (let i = 0; i < 17; i++) c.save(o, 'pdf:' + i, { at: Date.now() });
  c.save(other, 'pdf:1', { test: true });
  c.trimCopies(o);
  expect(c.records(o, 'pdf:')).toHaveLength(12);
  c.save(o, 'cache-policy', { limit: 0, hours: 4 });
  c.trimCopies(o);
  expect(c.records(o, 'pdf:')).toHaveLength(0);
  expect(c.read(other, 'pdf:1')).toEqual({ test: true });
});

it('keeps preview free, reserves shared PDFs and cancels repeated exports without consent', async () => {
  const c = client('export20', 'cashier');
  c.outlets = [o];
  c.api = vi.fn().mockResolvedValue({ repeat: false });
  c.output = vi.fn().mockResolvedValue('Shared');
  c.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: 'sale20' });
  c.copyReason = vi.fn().mockResolvedValue('');
  await c.issue(o, 'sale20', 'sales', 'preview');
  expect(c.api).not.toHaveBeenCalled();
  await c.issue(o, 'sale20', 'sales', 'share');
  expect(c.api.mock.calls[0][1]).toMatchObject({ source: 'share', marked: false });
  await c.issue(o, 'sale20', 'sales', 'save');
  expect(c.copyReason).toHaveBeenCalledOnce();
  expect(c.output).toHaveBeenCalledOnce();
});
it('preserves both routes when simultaneous jobs finish out of order', async () => {
  const c = client('dual', 'cashier');
  c.outlets = [o];
  c.api = vi.fn().mockResolvedValue({});
  let release;
  c.output = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    )
    .mockResolvedValue('Sent to printer');
  const job = (id) => ({
    id,
    ref: id,
    orderId: id,
    kind: 'sales',
    route: 'receipt',
    state: 'pending',
    at: Date.now(),
  });
  const a = c.dispatchPrint(o, job('left'), 'pdf', false, 'receipt', false);
  await c.dispatchPrint(o, job('right'), 'pdf', false, 'receipt', false);
  release('Sent to printer');
  await a;
  expect(
    c
      .history(o)
      .map((j) => j.id)
      .sort(),
  ).toEqual(['left', 'right']);
});
it('audits a share as an open dialog without claiming a paper print', async () => {
  const c = client('shared', 'cashier');
  c.outlets = [o];
  c.api = vi.fn().mockResolvedValue({ repeat: false });
  c.output = vi.fn().mockResolvedValue('Share dialog opened');
  c.orderFile = vi.fn().mockResolvedValue({ kind: 'sales', uri: 'pdf', orderId: 'sale-21' });
  await c.issue(o, 'sale-21', 'sales', 'share');
  expect(c.api).toHaveBeenCalledWith(
    expect.stringMatching(/\/result$/),
    expect.objectContaining({ route: 'share', outcome: 'share_opened' }),
  );
  expect(c.records(o, 'review-print:')).toHaveLength(0);
});
it.each(['manual_transfer', 'manual_pos'])(
  'survives an offline restart, prints marked copies and syncs %s only after sign-in',
  async (method) => {
    const id = 'pilot32-' + method;
    const site = { ...o, nameI18n: { en: 'Pool' } };
    const c = client(id);
    c.outlets = [site];
    c.profile = { cash: true, outletId: o.id, routes: [] };
    const url = '/staff/assisted-orders/outlets/a?posMenus=1';
    c.storeFeed(url, { items: [{ name: 'Rice' }] });
    c.save(site, 'feed:menu', { ...c.read(site, 'feed:menu'), at: Date.now() - 23 * 3600000 });
    const body = { outletId: o.id, requestId: id, payment: { method }, expectedTotalMinor: 10000 };
    c.enqueue(site, {
      body,
      totals: { ofWhichVat: 0, serviceCharge: 0 },
      label: 'Table 4',
      currency: 'NGN',
      lines: [{ name: 'Rice', route: 'kitchen', entry: { quantity: 1, unitPriceMinor: 10000 } }],
    });
    const cold = new Client({ user: c.user, localOnly: true });
    cold.profile = c.profile;
    cold.outlets = [site];
    expect(cold.cached(site, url).items[0].name).toBe('Rice');
    const fetch = vi.fn().mockResolvedValue(new Response('{"number":"P32"}'));
    vi.stubGlobal('fetch', fetch);
    await expect(cold.api('/staff/outlets')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    const output = vi
      .spyOn(cold, 'output')
      .mockRejectedValueOnce(Error('Paper out'))
      .mockResolvedValue('Sent to printer');
    await expect(cold.savedTicket(site, id, 'kitchen')).rejects.toThrow('Reconnect');
    expect(output).not.toHaveBeenCalled();
    c.save(site, 'print-templates', {
      key: c.assignmentKey(site),
      at: Date.now(),
      data: printTemplates(site),
    });
    await expect(cold.savedTicket(site, id, 'kitchen')).rejects.toThrow('Paper out');
    expect(cold.read(site, 'local-print:Saved ' + id + ':kitchen').result).toContain('Check paper');
    await cold.savedTicket(site, id, 'kitchen');
    expect(cold.read(site, 'local-print:Saved ' + id + ':kitchen').attempt).toBe(2);
    expect(output.mock.calls[1][3]).toBe('kitchen');
    expect(client('stranger').jobs(site)).toHaveLength(0);
    const back = client(id);
    back.profile = c.profile;
    back.outlets = [site];
    await back.sync(site);
    expect(back.jobs(site)).toHaveLength(0);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(body);
  },
);
it.each(['cash_on_delivery', 'manual_pos', 'manual_transfer'])(
  'keeps a linked %s collection after restart and blocks discard and cross-user print',
  async (method) => {
    const user = 'pilot33-' + method,
      site = { ...o, nameI18n: { en: 'Pool' } };
    const c = client(user, 'cashier');
    c.profile = { cash: true, outletId: o.id, routes: [] };
    c.outlets = [site];
    const body = {
      outletId: o.id,
      requestId: user,
      payment: { method },
      expectedTotalMinor: 10000,
    };
    c.enqueue(site, {
      body,
      totals: { ofWhichVat: 0, serviceCharge: 0 },
      label: 'Table 4',
      currency: 'NGN',
      lines: [{ name: 'Rice', route: 'kitchen', entry: { quantity: 1, unitPriceMinor: 10000 } }],
    });
    const cash = method === 'cash_on_delivery';
    c.save(site, 'finance-shift', {
      batch: {
        entries: [
          {
            id: 'e1',
            request: user,
            order: null,
            method,
            amount: 10000,
            tendered: cash ? 15000 : null,
            reference: cash ? null : 'PAY-9088',
            at: Date.now(),
          },
        ],
      },
    });
    const cold = new Client({ user: c.user, localOnly: true });
    cold.profile = c.profile;
    cold.outlets = [site];
    cold.output = vi.fn().mockResolvedValue('Sent to printer');
    c.save(site, 'print-templates', {
      key: c.assignmentKey(site),
      at: Date.now(),
      data: printTemplates(site),
    });
    expect(() => cold.discard(site, user)).toThrow('provisional collection');
    await cold.collectionTicket(site, 'e1');
    await cold.collectionTicket(site, 'e1');
    expect(cold.read(site, 'local-print:Saved ' + user + ':receipt').attempt).toBe(2);
    expect(cold.output).toHaveBeenCalledTimes(2);
    await expect(client('different', 'cashier').collectionTicket(site, 'e1')).rejects.toThrow();
    await expect(cold.collectionTicket(other, 'e1')).rejects.toThrow();
    expect(cold.jobs(site)).toHaveLength(1);
  },
);
it('applies the newest assignment response and clears extra tasks on a failed recheck', async () => {
  const c = client('grant-test');
  let send;
  c.api = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          send = r;
        }),
    )
    .mockResolvedValueOnce({
      grants: [{ propertyId: 'hotel', outletId: 'a', tasks: ['orders.history'] }],
    })
    .mockRejectedValueOnce(Error('offline'));
  const slow = c.refreshGrants();
  await c.refreshGrants();
  send({ grants: [{ propertyId: 'hotel', outletId: 'a', tasks: ['kitchen.advance'] }] });
  await slow;
  expect(c.user.grants[0].tasks).toEqual(['orders.history']);
  await c.refreshGrants();
  expect(c.user.grants).toEqual([]);
});

describe('Pilot 34 station recovery', () => {
  const site = { ...o, nameI18n: { en: 'Pool' } };
  const start = (id, role = 'cashier') => {
    const c = client('p34-' + id, role);
    c.outlets = [site];
    c.profile = { cash: true, outletId: site.id, routes: [] };
    return c;
  };
  const entry = {
    id: 'old',
    order: 'order1',
    request: null,
    amount: 160000,
    tendered: null,
    reference: 'BANK123456',
    method: 'manual_transfer',
    revision: 1,
    at: Date.now(),
  };
  const batch = {
    id: 'batch34',
    date: '2026-12-22',
    baseline: 30000,
    closed: Date.now(),
    entries: [entry],
  };
  const result = { posted: [{ id: 'old', number: 'Pool-451' }], rejected: [] };
  it('resumes a lost review response, waits for verification and reprints the exact archived entry after restarting', async () => {
    const c = start('review');
    c.save(site, 'finance-shift', { batch });
    c.api = vi.fn().mockRejectedValue(new Error('Offline'));
    expect(c.hasReplay()).toBe(true);
    await expect(c.reviewBatch(site, batch.id)).rejects.toThrow('Offline');
    expect(c.read(site, 'finance-shift')).toEqual({ batch });
    const d = start('review');
    d.save(site, 'finance-attempt');
    d.api = vi.fn().mockResolvedValue({ result: null });
    d.sync = vi.fn();
    d.resumePrints = vi.fn();
    await d.syncOutlets(site, () => true);
    await d.syncOutlets(site, () => true);
    expect(d.api).toHaveBeenCalledTimes(1);
    expect(d.api).toHaveBeenCalledWith('/staff/outlets/a/offline-finance/submit', batch);
    expect(d.read(site, 'finance-shift').sent).toBe(true);
    d.api.mockResolvedValue(result);
    const decision = {
      reason: 'Verified deposit',
      checks: [{ id: entry.id, reference: entry.reference, reject: null }],
    };
    await d.reviewBatch(site, batch.id, decision);
    expect(d.api).toHaveBeenCalledWith('/staff/outlets/a/offline-finance/reconcile', {
      ...decision,
      id: batch.id,
      checked: true,
    });
    expect(d.read(site, 'finance-shift')).toBeFalsy();
    const cold = start('review'),
      ref = 'finance-archive:' + batch.id;
    expect(cold.read(site, ref).entries[0].reference).toBe('3456');
    cold.save(site, 'finance-shift', {
      batch: { id: 'active', entries: [{ ...entry, id: 'different' }] },
    });
    cold.output = vi.fn().mockResolvedValue('Printed');
    cold.api = vi.fn().mockResolvedValue(printTemplates(site));
    await cold.archivedTicket(site, ref, 'old');
    expect(cold.output).toHaveBeenCalledTimes(1);
    const pdf = await PDFDocument.load(cold.output.mock.calls[0][0]);
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    await expect(cold.archivedTicket(site, ref, 'different')).rejects.toThrow();
    const stranger = start('stranger');
    stranger.api = vi.fn().mockResolvedValue(printTemplates(site));
    await expect(stranger.archivedTicket(site, ref, 'old')).rejects.toThrow();
    await expect(start('review', 'waiter').archivedTicket(site, ref, 'old')).rejects.toThrow();
    expect(cold.output).toHaveBeenCalledTimes(1);
  });
  it('blocks uploads for unsynced linked orders, other outlets and lost roles', async () => {
    const c = start('blocked');
    c.api = vi.fn();
    c.enqueue(site, order('blocked'));
    c.save(site, 'finance-shift', {
      batch: { ...batch, entries: [{ ...entry, order: null, request: 'blocked' }] },
    });
    await expect(c.reviewBatch(site, batch.id)).rejects.toThrow('Sync the linked');
    await expect(c.reviewBatch(other, batch.id)).rejects.toThrow();
    await expect(start('blocked', 'waiter').reviewBatch(site, batch.id)).rejects.toThrow();
    expect(c.api).not.toHaveBeenCalled();
  });
  it('recovers a completed review without requesting a second payment', async () => {
    const c = start('refresh');
    c.save(site, 'finance-shift', { batch, sent: true });
    c.api = vi.fn().mockResolvedValue({ result });
    await c.reviewBatch(site, batch.id);
    expect(c.api).toHaveBeenCalledWith('/staff/outlets/a/offline-finance/submit', batch);
    expect(c.read(site, 'finance-archive:' + batch.id).result).toEqual(result);
    await expect(c.reviewBatch(site, batch.id)).rejects.toThrow();
    expect(c.api).toHaveBeenCalledTimes(1);
  });
  it('preserves a newer paper warning and retains the checked copy history', () => {
    const c = start('paper'),
      ref = 'local-print:Saved a:receipt',
      latest = { attempt: 2, at: 12, result: 'Output unconfirmed' };
    c.save(site, ref, latest);
    c.confirmPaper(site, ref, { attempt: 1, at: 10 });
    expect(c.read(site, ref)).toEqual(latest);
    c.confirmPaper(site, ref, latest);
    expect(c.read(site, ref)).toMatchObject({ ...latest, checkedAt: expect.any(Number) });
  });
});
