import { frontDeskHome } from './policy';
import { forget, remembered } from './remember32';
import { serviceCopies, serviceReceipt } from './pilot28';
import { canRetryRequest } from './pilot27';
import { Spool, retryTime } from './spool';
import { toByteArray } from 'base64-js';
import { appVersion } from './updates';
import { Alert } from './localized-alert';
import {
  kinds,
  printPath,
  routeFor,
  forcedA4,
  sheets,
  isCopy,
  printKey,
  cacheSettings,
  savedCopy,
  type Kind,
  type Job,
  type Extra,
  type Output,
  type FileData,
} from './printing';
import { accessKey, cacheKind, deliveryMatch } from './operations';
import * as push from './push';
import { QueueReads } from './mobile';
import { intentKey, sameIntent, kitchenMatch } from './safety';
import { io } from 'socket.io-client';
import { Platform, NativeModules } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { systemPrint } from './systemPrint';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { scope, replayable, type Outlet, type User } from './policy';

export const origin = process.env.EXPO_PUBLIC_STAFF_ORIGIN ?? 'https://staff.ternopildew.ltd.ng';
if (!/^https:\/\/[\w.-]+$/.test(origin)) throw Error('Use an HTTPS staff host');
export const orders = '/staff/assisted-orders';
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
    public code = '',
  ) {
    super(message);
  }
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Try again.';
}
export async function send(
  path: string,
  token = '',
  data?: unknown,
  method = data === undefined ? 'GET' : 'POST',
  file = false,
  proof?: string,
  key?: string,
  receptionSearch?: string,
) {
  if (!path.startsWith('/') || path.includes('..')) throw Error('Invalid request');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const r = await fetch(origin + '/api/v1' + path, {
      signal: controller.signal,
      method,
      credentials: 'include',
      headers: {
        'User-Agent':
          'HotelQRStaff/' + appVersion + ' ' + (Platform.OS === 'android' ? 'Android' : 'iOS'),
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...(receptionSearch ? { 'x-reception-search': encodeURIComponent(receptionSearch) } : {}),
        ...(proof ? { 'x-step-up-token': proof } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (!r.ok) {
      const v = await r.json().catch(() => ({}));
      throw new Failure(
        r.status,
        v.error?.message || v.message || 'Request failed (' + r.status + ')',
        v.error?.code,
      );
    }
    if (file)
      return Object.assign(await r.blob(), {
        orderId: r.headers.get('X-Order-Id') ?? undefined,
        issue: r.headers.get('X-HotelQR-Issue'),
        reserved: r.headers.get('X-Order-Reserved') === '1',
        marked: r.headers.get('X-Order-Copy') === '1',
        copies: Number(r.headers.get('X-Order-Copies') || 1),
        zone: r.headers.get('X-Order-Timezone'),
        paper: r.headers.get('X-Order-Paper') || undefined,
        orderKind: r.headers.get('X-Order-Document') ?? undefined,
      });
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timer);
  }
}
function open() {
  let key = SecureStore.getItem('counter.key');
  if (!key) {
    key = Array.from(Crypto.getRandomBytes(32), (v) => v.toString(16).padStart(2, '0')).join('');
    SecureStore.setItem('counter.key', key);
  }
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid local key');
  const db = SQLite.openDatabaseSync('orders.db');
  db.execSync('PRAGMA key = "x\'' + key + '\'";');
  if (!db.getFirstSync('PRAGMA cipher_version')) throw Error('Encrypted storage required');
  db.execSync(
    'CREATE TABLE IF NOT EXISTS records(actor TEXT,outlet TEXT,ref TEXT,payload TEXT,created INTEGER, PRIMARY KEY(actor,outlet,ref)); CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, actor TEXT, outlet TEXT, payload TEXT, problem TEXT, created INTEGER);',
  );
  return db;
}
let store: SQLite.SQLiteDatabase;
export class Client {
  preparation = '';
  static checkStorage() {
    store ??= open();
    store.getFirstSync('SELECT 1 FROM jobs LIMIT 1');
  }
  private token: string;
  user: User;
  outlets: Outlet[] = [];
  profile?: {
    name: string;
    outletId: string;
    start: string;
    station?: string;
    rescue?: { target: string; version: string; pilot: number; sha: string };
    lockStation?: boolean;
    cash: boolean;
    kiosk: boolean;
    operations?: {
      layout: 'auto' | 'mobile' | 'tablet' | 'pos';
      retrySeconds: number;
      attempts: number;
      orderHours: number;
      printMinutes: number;
      delayMinutes: number;
    };
    routes: {
      route: string;
      outletId: string;
      address: string;
      backup: string;
      model: string;
      silent: boolean;
      prep?: boolean;
      calibration?: { dots: number; density: number; feed: number; cut: boolean };
    }[];
  } | null;
  signalMs?: number;
  readonly printerHealth = new Map<string, import('./readiness').Health>();
  printerKey(o: Outlet, route: string) {
    const row = this.profile?.routes.find((v) => v.outletId === o.id && v.route === route);
    return [
      route,
      o.id,
      ...(row
        ? [
            row.address,
            row.backup,
            row.model,
            String(row.silent),
            ...(row.calibration
              ? [
                  row.calibration.dots,
                  row.calibration.density,
                  row.calibration.feed,
                  row.calibration.cut,
                ]
              : []),
          ]
        : []),
    ].join('|');
  }
  closed = false;
  unread = new Set<string>();
  private queues = new QueueReads();
  queue(o: Outlet, path: string, tick: number) {
    const roles = scope(this.user, o).roles.map((r) => [r.role, r.outletId, r.propertyId]);
    return this.queues.get(
      JSON.stringify([o.id, roles, this.assignmentKey(o), tick]),
      path,
      (url) => this.api(url),
    );
  }
  assignmentKey(o: Outlet) {
    const scope = accessKey(this.user, o);
    return this.profile?.lockStation ? scope + '#' + this.profile.station : scope;
  }
  cached(o: Outlet, path: string) {
    if (this.closed || Date.now() >= this.deadline) return;
    const kind = cacheKind(this.user, o, path);
    if (!kind) return;
    const entry = this.read(o, 'feed:' + kind);
    if (
      entry?.key !== this.assignmentKey(o) ||
      Date.now() < entry.at ||
      Date.now() - entry.at >= (kind === 'menu' ? (this.profile?.cash ? 24 : 8) * 3600000 : 1800000)
    )
      return;
    return entry.data;
  }
  hotelZone(o: Outlet): string {
    const cached = this.read(o, 'hotel-zone');
    return cached?.key === this.assignmentKey(o) && Date.now() - cached.at < 8 * 3600000
      ? cached.zone
      : '';
  }
  private storeFeed(path: string, result: any) {
    if (path.startsWith('/staff/hotel-information/') && result?.displayName) {
      for (const o of this.outlets)
        if (path === '/staff/hotel-information/' + o.propertyId)
          this.save(o, 'offline-hotel', { displayName: result.displayName });
      return;
    }
    if (path.startsWith('/staff/mobile/activity/')) {
      const o = this.outlets.find((v) => path === '/staff/mobile/activity/' + v.id);
      if (o && result?.zone)
        this.save(o, 'hotel-zone', {
          key: this.assignmentKey(o),
          zone: result.zone,
          at: Date.now(),
        });
      return;
    }
    for (const o of this.outlets) {
      const kind = cacheKind(this.user, o, path);
      if (!kind) continue;
      this.save(o, 'feed:' + kind, { at: Date.now(), key: this.assignmentKey(o), data: result });
      break;
    }
  }
  menus = new Map<string, any>();
  deadline = Date.now() + 60000;
  onClose = () => {};
  onChange = () => {};
  stepUp: () => Promise<string> = async () => '';
  private refreshing?: Promise<void>;
  private syncing = false;
  readonly localOnly: boolean;
  touchOffline = () => {};
  constructor(session: any) {
    this.localOnly = session.localOnly === true && !session.accessToken;
    this.user = session.user;
    this.token = session.accessToken;
    if ((!this.localOnly && !this.token) || !this.user?.roles?.length)
      throw Error('No staff assignment. Contact your administrator.');
    store ??= open();
    store.runSync(
      "DELETE FROM records WHERE (ref GLOB 'local-order:*' OR ref GLOB 'local-print:*' OR ref GLOB 'finance-archive:*') AND created<?",
      Date.now() - 30 * 86400000,
    );
    // Honour each operator's configured receipt retention on restart.
    store.runSync(
      `DELETE FROM records WHERE instr(ref,'pdf:')=1 AND created<=? - 3600000 *
      coalesce((SELECT CASE WHEN json_extract(policy.payload,'$.hours') IN (1,4,8,12,24)
        THEN json_extract(policy.payload,'$.hours') ELSE 8 END FROM records policy
        WHERE policy.actor=records.actor AND policy.outlet=records.outlet AND policy.ref='cache-policy'),8)`,
      Date.now(),
    );
    // Age ordinary drafts and checkout links out without discarding unresolved submissions.
    store.runSync(
      `DELETE FROM records WHERE created < ? AND (
      instr(ref,'feed:')=1 OR instr(ref,'printed:')=1 OR ref = 'receipt' OR ref = 'history' OR instr(ref,'checkout:') = 1 OR instr(ref,'pending-card:') = 1
      OR (ref = 'draft' AND NOT EXISTS (
        SELECT 1 FROM records AS pending WHERE pending.actor=records.actor
          AND pending.outlet=records.outlet AND pending.ref='placing'
      ))
    )`,
      Date.now() - 8 * 3600000,
    );
  }
  lockSession() {
    if (this.localOnly || remembered() !== 'none') this.close(true);
    else this.close();
  }
  close(keep = false, switchStaff = false) {
    push.enable(false);
    if (this.closed) return;
    this.closed = true;
    if (!keep) forget(this.user.id, switchStaff);
    NativeModules.HotelPrinter?.queueWake?.(false);
    const token = this.token;
    this.token = '';
    this.menus.clear();
    this.queues.clear();
    this.onClose();
    if (!keep && !this.localOnly) void send('/auth/logout', token, {}).catch(() => {});
  }
  realtime(o: Outlet, invalidate: () => void) {
    const socket = io(origin + '/realtime', {
      transports: ['websocket'],
      withCredentials: true,
      auth: (cb) => cb({ token: this.token }),
      reconnectionDelayMax: 5000,
    });
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (!debounce)
        debounce = setTimeout(() => {
          debounce = undefined;
          if (!closed && !this.closed) invalidate();
        }, 350);
    };
    socket.on('connect', update);
    socket.on('auth.revoked', () => {
      this.close();
      // Preserve financial submissions and actions awaiting reconciliation.
      store.runSync(
        "DELETE FROM records WHERE actor=? AND (instr(ref,'feed:')=1 OR instr(ref,'pdf:')=1 OR instr(ref,'checkout:')=1 OR ref IN ('receipt','history'))",
        this.user.id,
      );
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect' && !closed && !this.closed)
        retry = setTimeout(() => {
          void this.clock()
            .then(() => {
              if (!closed && !this.closed) socket.connect();
            })
            .catch(() => {});
        }, 3500);
    });
    for (const event of [
      'order.new',
      'order.updated',
      'order.cancelled',
      'order.ready',
      'ticket.ready',
      'ticket.claimed',
      'ticket.revoked',
      'allergy.message',
    ]) {
      socket.on(event, (payload: any) => {
        if (event === 'allergy.message' && payload?.orderId && payload.senderType !== 'kitchen')
          this.unread.add(payload.orderId);
        update();
      });
    }
    return () => {
      closed = true;
      clearTimeout(retry);
      clearTimeout(debounce);
      socket.disconnect();
    };
  }
  async clock(active = false) {
    const start = Date.now();
    const r = await this.api(
      '/auth/session/' + (active ? 'activity' : 'clock'),
      active ? {} : undefined,
    );
    this.signalMs = Math.max(0, Math.min(120000, Date.now() - start));
    if (!r.idleUntil || !r.expiresAt) throw Error('Session limits unavailable');
    this.deadline = Math.min(r.idleUntil, r.expiresAt);
  }
  private grantSequence = 0;
  async refreshGrants() {
    if (this.localOnly || this.closed) return;
    const sequence = ++this.grantSequence;
    const data = await this.api('/staff/my-page-access').catch(() => null);
    if (sequence !== this.grantSequence || this.closed) return;
    const grants = Array.isArray(data?.grants) ? data.grants : [];
    if (JSON.stringify(this.user.grants ?? []) === JSON.stringify(grants)) return;
    this.user = { ...this.user, grants };
    this.queues.clear();
    this.menus.clear();
    this.onChange();
  }
  get receptionHotel() {
    return frontDeskHome(this.user, !!this.profile?.lockStation);
  }
  async access() {
    if (this.profile === undefined) {
      const config = await this.api('/staff/mobile/profile');
      if (!config || !('profile' in config)) throw Error('Check device approval');
      this.profile = config.profile;
    }
    await this.refreshGrants();
    if (this.receptionHotel) {
      this.outlets = [];
      this.onChange();
      return;
    }
    const list: Outlet[] = await this.api('/staff/outlets');
    this.outlets = list.filter(
      (o) =>
        (!this.profile?.outletId || o.id === this.profile.outletId) &&
        scope(this.user, o).roles.length,
    );
    this.onChange();
  }
  private async renew() {
    const s = await send('/auth/refresh', '', {});
    if (this.closed || s.user?.id !== this.user.id || !s.accessToken)
      throw new Failure(401, 'Sign in again');
    this.token = s.accessToken;
    this.queues.clear();
    this.menus.clear();
    this.user = { ...s.user, grants: this.user.grants };
    this.outlets = this.outlets.filter((o) => scope(this.user, o).roles.length);
    this.onChange();
  }
  records(o: Outlet, prefix: string) {
    return store
      .getAllSync<{ ref: string; payload: string; created: number }>(
        'SELECT * FROM records WHERE actor=? AND outlet=? AND instr(ref,?)=1 ORDER BY created',
        this.user.id,
        o.id,
        prefix,
      )
      .map((r) => ({ ...r, value: JSON.parse(r.payload) }));
  }
  read(o: Outlet, key: string) {
    const row = store.getFirstSync<{ payload: string }>(
      'SELECT payload FROM records WHERE actor=? AND outlet=? AND ref=?',
      this.user.id,
      o.id,
      key,
    );
    return row ? JSON.parse(row.payload) : undefined;
  }
  save(o: Outlet, key: string, value?: any) {
    if (value == null)
      store.runSync(
        'DELETE FROM records WHERE actor=? AND outlet=? AND ref=?',
        this.user.id,
        o.id,
        key,
      );
    else
      store.runSync(
        'INSERT OR REPLACE INTO records VALUES (?,?,?,?,?)',
        this.user.id,
        o.id,
        key,
        JSON.stringify(value),
        Date.now(),
      );
  }
  async checkCollection(o: Outlet, ref: string) {
    const v = this.read(o, ref);
    if (!v || !scope(this.user, o).has('cashier') || intentKey(v.path, v.payload) !== ref)
      throw Error('Refresh the payment queue.');
    const base = '/staff/outlets/' + o.id;
    const manual = v.path.startsWith(base + '/manual-payments/') && v.path.endsWith('/confirm');
    if (!manual && v.path !== base + '/till/collect') throw Error('Review the original outlet.');
    const orderId = manual ? v.path.split('/').at(-2) : v.payload.orderId;
    const result = await this.api(base + '/till/verify', {
      ...v.payload,
      orderId,
      kind: manual ? 'manual' : 'cash',
    });
    if (result.confirmed && this.read(o, ref)?.id === v.id) {
      this.save(o, ref);
      if (manual) this.save(o, 'terminal:' + orderId);
      this.queues.clear();
      this.onChange();
      result.warning = await this.automaticReceipt(
        o,
        result.number,
        manual ? 'manual:' + orderId : 'cash:' + result.id,
      );
    }
    return result;
  }
  async submit(o: Outlet, path: string, payload: any, method: string, id: string, title: string) {
    // Persist before the request. A lost response must never enable a second debit.
    const terminal = path.match(/^\/staff\/outlets\/([^/]+)\/equipment\/([^/]+)\/terminal$/);
    if (terminal && terminal[1] === o.id) {
      const ref = 'terminal:' + terminal[2];
      if (this.read(o, ref)) throw Error('Check the original terminal transaction first.');
      this.save(o, ref, Date.now());
      this.onChange();
      try {
        return await this.api(path, payload, method, false, id);
      } catch (err) {
        if (err instanceof Failure && [400, 401, 403, 404, 422].includes(err.status))
          this.save(o, ref);
        throw err;
      } finally {
        this.onChange();
      }
    }
    const key = intentKey(path, payload);
    if (!key) return this.api(path, payload, method);
    const previous = this.read(o, key);
    if (
      previous &&
      (!sameIntent(previous.payload, payload) ||
        previous.path !== path ||
        previous.method !== method ||
        this.records(o, key).some(
          (r) =>
            r.ref === key &&
            (Date.now() < r.created ||
              Date.now() - r.created > this.operations.orderHours * 3600000),
        ))
    )
      throw Error(
        'Unconfirmed transaction. Review the original in Home before changing the amount or method.',
      );
    const intent = previous ?? { path, payload, id, method, title };
    if (
      previous &&
      id !== previous.id &&
      (key.startsWith('manual:') || path.endsWith('/till/collect'))
    )
      throw Error('Check collection first in the payment queue.');
    if (!previous) this.save(o, key, intent);
    this.event(o, 'payment', previous ? 'Retry original request' : 'Request started');
    this.onChange();
    try {
      const result = await this.api(path, intent.payload, method, false, intent.id);
      if (result?.checkoutUrl?.startsWith('https://'))
        this.save(o, 'checkout:' + path, { url: result.checkoutUrl, title });
      this.save(o, key);
      this.event(o, 'payment', 'Server responded');
      return result;
    } catch (e) {
      this.event(o, 'payment', 'Review original');
      if (!previous && e instanceof Failure && [400, 403, 404, 422].includes(e.status))
        this.save(o, key);
      throw e;
    } finally {
      this.onChange();
    }
  }
  private nextRecovery = new Map<string, number>();
  finishTerminal(o: Outlet, ref: string, stamp: number, status: string, number: string) {
    if (this.closed || this.read(o, ref) !== stamp) return false;
    this.save(
      o,
      'pos-log',
      [{ number, status, at: Date.now() }, ...(this.read(o, 'pos-log') ?? [])].slice(0, 20),
    );
    this.save(o, ref);
    this.event(o, 'payment', 'Terminal response');
    this.save(o, 'recovery:' + ref);
    this.onChange();
    return true;
  }
  async recoverTerminal(o: Outlet, ref: string, stamp: number, verify = false) {
    if (
      this.closed ||
      !scope(this.user, o).has('cashier') ||
      this.read(o, ref) !== stamp ||
      !ref.startsWith('terminal:')
    )
      return;
    const url = '/staff/outlets/' + o.id + '/manual-payments/' + encodeURIComponent(ref.slice(9));
    const r = await this.api(url + '/recovery');
    if (this.closed || this.read(o, ref) !== stamp) return;
    if (r.settled) {
      this.finishTerminal(o, ref, stamp, 'Paid', r.number);
      return 'Payment already recorded';
    }
    this.save(o, 'recovery:' + ref, {
      number: r.number,
      due: r.dueMinor,
      currency: r.currency,
      checked: Date.now(),
      closed: r.closed,
    });
    if (r.closed && r.reviewed) {
      this.finishTerminal(o, ref, stamp, 'Closed · supervisor reviewed', r.number);
      return 'Closed · supervisor reviewed';
    }
    if (r.closed)
      return 'Closed without settlement. Ask a supervisor to check the original transaction.';
    if (verify && r.canVerify) {
      const result = await this.api(url + '/terminal-status', {});
      if (result.paymentId) {
        if (this.finishTerminal(o, ref, stamp, 'Paid', r.number))
          return (
            (await this.automaticReceipt(o, r.number, 'manual:' + ref.slice(9))) ||
            'Payment recorded'
          );
      } else if (['declined', 'expired'].includes(result.final)) {
        this.finishTerminal(o, ref, stamp, result.final, r.number);
        return result.final;
      }
    }
    return r.number + ' · Check the original transaction. Do not send the amount again.';
  }
  async reconcileTerminals(o: Outlet) {
    if (!scope(this.user, o).has('cashier') || Date.now() < (this.nextRecovery.get(o.id) ?? 0))
      return;
    this.nextRecovery.set(o.id, Date.now() + 30000);
    for (const { ref, value } of this.records(o, 'terminal:')) {
      const key = 'recovery:' + ref,
        old = this.read(o, key);
      if (Date.now() - value < 120000 || old?.next > Date.now()) continue;
      try {
        await this.recoverTerminal(o, ref, value);
      } catch {
        if (this.closed) return;
        const attempts = (old?.attempts ?? 0) + 1;
        if (this.read(o, ref) === value)
          this.save(o, key, { ...old, attempts, next: retryTime(attempts) });
        continue;
      }
    }
  }
  hasReplay() {
    if (
      this.profile?.cash &&
      this.outlets.some((o) => {
        const r = this.read(o, 'finance-shift');
        return r?.batch?.closed && !r.sent && scope(this.user, o).has('cashier');
      })
    )
      return true;
    return !!store.getFirstSync(
      "SELECT 1 FROM jobs WHERE actor=? AND problem IS NULL UNION ALL SELECT 1 FROM records WHERE actor=? AND (ref GLOB 'proof:*' OR ref GLOB 'kds:*' OR ref GLOB 'delivery:*' OR ref GLOB 'seen-pending:*' OR (ref='print-results' AND payload<>'[]')) LIMIT 1",
      this.user.id,
      this.user.id,
    );
  }
  async syncPhotos(o: Outlet) {
    if (!scope(this.user, o).has('runner', 'manager')) return;
    for (const { ref, value, created } of this.records(o, 'proof:')) {
      if (value.problem) continue;
      try {
        const list = await this.api('/staff/outlet/' + o.id + '/ready-queue');
        const ticket = list.find(
          (t: any) => t.id === value.ticket && t.claimedByStaff === this.user.id,
        );
        if (ticket?.deliveryProof?.status === 'confirmed') {
          this.save(o, ref);
          continue;
        }
        if (!ticket || Date.now() - created > 1800000) {
          this.save(o, ref, {
            ticket: value.ticket,
            number: value.number,
            problem: 'Assignment changed or photo expired. Check delivery before continuing.',
          });
          continue;
        }
        const root = '/staff/orders/' + value.ticket + '/delivery-proof/';
        if (!value.proofId) {
          const r = await this.api(root + 'upload', {
            sizeBytes: value.size,
            contentType: value.type,
          });
          if (!r.uploadUrl.startsWith('https://')) throw Error('Invalid upload destination');
          const response = await fetch(r.uploadUrl, {
            method: 'PUT',
            headers: r.requiredHeaders,
            body: new Uint8Array(toByteArray(value.data)).buffer,
            credentials: 'omit',
          });
          if (!response.ok) throw Error('Photo upload failed');
          value.proofId = r.proofId;
          this.save(o, ref, { ...value, data: undefined });
        }
        await this.api(root + 'confirm', { proofId: value.proofId });
        this.save(o, ref);
      } catch {
        if (this.closed) return;
        continue;
      }
    }
  }
  async syncDeliveries(o: Outlet) {
    const rights = scope(this.user, o);
    if (!(rights.basic('/runner') || rights.task('runner.deliver'))) return;
    await this.syncPhotos(o);
    for (const { ref, value, created } of this.records(o, 'delivery:')) {
      if (this.read(o, 'proof:' + value.ticket)) continue;
      if (value.problem) continue;
      try {
        const rows = await this.api('/staff/outlet/' + o.id + '/ready-queue');
        if (Date.now() - created > 1800000 || !deliveryMatch(value, rows, this.user.id)) {
          this.save(o, ref, {
            ...value,
            problem: 'Delivery changed or expired. Review the current assignment before retrying.',
          });
        } else {
          await this.api(value.path, {}, 'POST');
          this.save(o, ref);
          this.save(o, 'feed:delivery');
          this.save(o, 'last-confirmed', Date.now());
        }
      } catch (e) {
        if (!(e instanceof Failure) || e.status >= 500 || e.status === 429) break;
        this.save(o, ref, { ...value, problem: message(e) });
      }
      this.onChange();
    }
  }
  async syncKitchen(o: Outlet) {
    const pending = this.records(o, 'kds:').filter((r) => !r.value.problem);
    const { has, task } = scope(this.user, o);
    if (
      !pending.length ||
      !(has('kitchen', 'bar', 'manager') || task('kitchen.items', 'kitchen.advance'))
    )
      return;
    for (const { ref, value, created } of pending) {
      try {
        const rows = await this.api('/staff/outlet/' + o.id + '/kds');
        if (
          Date.now() - created > 30 * 60000 ||
          !kitchenMatch(
            value,
            rows,
            !has('kitchen', 'manager') && !task('kitchen.items', 'kitchen.advance'),
          )
        ) {
          this.save(o, ref, {
            ...value,
            problem: 'Ticket changed or action expired. Review the live queue.',
          });
        } else {
          await this.api(value.path, value.body, value.method);
          this.save(o, ref);
          this.save(o, 'last-confirmed', Date.now());
        }
      } catch (e) {
        if (!(e instanceof Failure) || e.status >= 500 || e.status === 429) break;
        this.save(o, ref, { ...value, problem: message(e) });
      }
      this.onChange();
    }
  }
  async api(
    path: string,
    data?: unknown,
    method?: string,
    file = false,
    key?: string,
    receptionSearch?: string,
  ): Promise<any> {
    if (this.localOnly) throw Error('Sign in online to sync');
    const run = async (proof?: string) => {
      if (this.closed || Date.now() >= this.deadline) {
        this.lockSession();
        throw new Failure(401, 'Sign in again');
      }
      const result = await send(path, this.token, data, method, file, proof, key, receptionSearch);
      if (this.closed) throw Error('Signed out');
      if (data != null) this.queues.clear();
      if (!file && !data && !path.startsWith('/staff/reception/')) this.storeFeed(path, result);
      if (path.startsWith(orders + '/outlets/') && !file && !data) this.menus.set(path, result);
      return result;
    };
    const initial = this.token;
    try {
      return await run();
    } catch (e) {
      if (e instanceof Failure && (e.code === 'UPDATE_REQUIRED' || e.code === 'DEVICE_APPROVAL')) {
        this.close();
        store.runSync(
          "DELETE FROM records WHERE actor=? AND (instr(ref,'feed:')=1 OR instr(ref,'pdf:')=1 OR instr(ref,'checkout:')=1 OR ref IN ('receipt','history'))",
          this.user.id,
        );
      }
      if (e instanceof Failure && e.status === 401) {
        try {
          if (initial === this.token)
            await (this.refreshing ??= this.renew().finally(() => {
              this.refreshing = undefined;
            }));
          return await run();
        } catch (err) {
          if (err instanceof Failure && err.code === 'STEP_UP_REQUIRED') return this.verify(run);
          if (err instanceof Failure && [401, 403].includes(err.status)) {
            if (Date.now() >= this.deadline) this.lockSession();
            else this.close();
          }
          throw err;
        }
      }
      if (e instanceof Failure && e.code === 'STEP_UP_REQUIRED') {
        return this.verify(run);
      }
      throw e;
    }
  }
  async saveTasks(o: Outlet, change: unknown) {
    if (
      this.localOnly ||
      this.closed ||
      Date.now() >= this.deadline ||
      this.profile?.lockStation ||
      !this.user.roles.some(
        (r) => r.role === 'group_admin' && r.propertyId === o.propertyId && !r.outletId,
      )
    )
      throw Error('Hotel owner access required');
    return this.verify((proof) => {
      if (this.closed || Date.now() >= this.deadline) throw Error('Sign in again');
      return send(
        '/admin/properties/' + o.propertyId + '/page-access',
        this.token,
        change,
        'PUT',
        false,
        proof,
      );
    });
  }
  private async verify(run: (proof: string) => Promise<any>) {
    let proof;
    try {
      proof = await send('/auth/mfa/step-up', this.token, {});
    } catch (error) {
      if (!(error instanceof Failure) || error.code !== 'MFA_CODE_REQUIRED') throw error;
      const code = await this.stepUp();
      if (!code) throw Error('Verification cancelled', { cause: error });
      proof = await send('/auth/mfa/step-up', this.token, { code });
    }
    if (!proof.stepUpToken) throw Error('Sign in again');
    return run(proof.stepUpToken);
  }
  async print(o: Outlet, action: () => Promise<unknown>) {
    let failed = true;
    try {
      await action();
      failed = false;
    } finally {
      this.save(o, 'print-status', { at: Date.now(), failed });
      this.onChange();
    }
  }
  cachePolicy(o: Outlet) {
    return cacheSettings(this.read(o, 'cache-policy'));
  }
  trimCopies(o: Outlet) {
    const { limit, hours } = this.cachePolicy(o);
    const stale = store.getAllSync<{ ref: string }>(
      "SELECT ref FROM records WHERE actor=? AND outlet=? AND instr(ref,'pdf:')=1 ORDER BY created DESC,rowid DESC LIMIT -1 OFFSET ?",
      this.user.id,
      o.id,
      limit,
    );
    for (const row of stale) this.save(o, row.ref);
    store.runSync(
      "DELETE FROM records WHERE actor=? AND outlet=? AND instr(ref,'pdf:')=1 AND created<=?",
      this.user.id,
      o.id,
      Date.now() - hours * 3600000,
    );
  }
  savedCopies(o: Outlet) {
    if (
      this.closed ||
      this.paused ||
      Date.now() >= this.deadline ||
      !scope(this.user, o).pages.some((p) => p.to === '/assisted-orders')
    )
      return [];
    this.trimCopies(o);
    return store.getAllSync<{ ref: string; created: number }>(
      "SELECT ref,created FROM records WHERE actor=? AND outlet=? AND instr(ref,'pdf:')=1 AND json_extract(payload,'$.key')=? ORDER BY created DESC",
      this.user.id,
      o.id,
      this.assignmentKey(o),
    );
  }
  invalidateOrderCopies(o: Outlet, id: string) {
    // An amendment invalidates every page size and reference alias on this device.
    store.runSync(
      "DELETE FROM records WHERE outlet=? AND instr(ref,'pdf:')=1 AND json_extract(payload,'$.orderId')=?",
      o.id,
      id,
    );
  }
  cachedPdf(o: Outlet, path: string) {
    if (
      this.closed ||
      Date.now() >= this.deadline ||
      !scope(this.user, o).pages.some((p) => p.to === '/assisted-orders')
    )
      return;
    const row = this.read(o, 'pdf:' + path);
    if (
      row?.key === this.assignmentKey(o) &&
      this.cachePolicy(o).limit > 0 &&
      Date.now() - row.at < this.cachePolicy(o).hours * 3600000
    )
      return row;
  }
  private starting = new Set<string>();
  async automaticReceipt(o: Outlet, number: string, key: string, retry = false) {
    const id = 'receipt-queue:' + key;
    const lock = o.id + ':' + key;
    if (
      !scope(this.user, o).has('cashier') ||
      !this.read(o, 'auto-print') ||
      this.read(o, 'printed:' + key) ||
      this.starting.has(lock) ||
      (!retry && this.read(o, id))
    )
      return;
    this.starting.add(lock);
    try {
      this.save(o, id, { number, key });
      const policy = await this.api('/staff/mobile/printing/' + o.id);
      if (policy.automatic.sales !== true) {
        this.save(o, id);
        return;
      }
      await this.print(o, () =>
        this.document(
          orders + '/outlets/' + o.id + '/print/' + encodeURIComponent(number),
          false,
          'pdf',
          false,
          key,
        ),
      );
    } catch {
      return 'Payment recorded. Check the print queue before reprinting ' + number + '.';
    } finally {
      this.starting.delete(lock);
      this.onChange();
    }
  }
  async acknowledge(o: Outlet, order: string) {
    if (this.closed || !scope(this.user, o).pages.some((p) => p.to === '/assisted-orders'))
      throw Error('Check your access.');
    try {
      await this.api('/staff/mobile/inbox/incoming/' + o.propertyId + '/' + order + '/seen', {});
    } catch (e) {
      if (!(e instanceof Failure && e.status === 404)) throw e;
    }
    this.save(o, 'seen-pending:' + order);
    this.onChange();
  }
  async printIncoming(o: Outlet, order: string, number: string) {
    if (this.read(o, 'seen-pending:' + order))
      throw Error('Already submitted. Retry Mark seen without printing again.');
    const result = await this.issue(o, number, 'auto', 'print', { incoming: order });
    if (result !== 'Sent to printer' && result !== 'Android job completed') return result;
    try {
      await this.acknowledge(o, order);
    } catch {
      throw Error('Print submitted. Retry Mark seen without printing again.');
    }
    return result;
  }
  resolvePrint(o: Outlet, id: string, confirmed: boolean) {
    if (this.printing || this.closed) throw Error('Wait for printing to finish.');
    const key = 'review-print:' + id;
    const job: Job = this.read(o, key);
    if (!job) return;
    job.resolution = confirmed ? 'Output confirmed' : 'No output · prepare marked copy';
    store.withTransactionSync(() => {
      this.save(
        o,
        'print-journal',
        this.history(o).map((j) => (j.id === id ? job : j)),
      );
      this.save(o, key);
      this.feedback(
        o,
        job.tracked ? job : { ...job, id: Crypto.randomUUID() },
        confirmed ? 'confirmed' : 'missing',
      );
    });
    void this.flushResults(o);
    this.onChange();
  }
  // Check all local profiles without disclosing any other operator's records.
  updateHolds() {
    const has = (sql: string) => !!store.getFirstSync(sql);
    return {
      pending:
        this.syncing ||
        has('SELECT 1 FROM jobs LIMIT 1') ||
        has(
          `SELECT 1 FROM records WHERE ref='finance-shift' OR ref='placing' OR (ref='held' AND payload<>'[]') OR ref='draft' OR ref GLOB 'kds:*' OR ref GLOB 'delivery:*' OR ref GLOB 'proof:*'
       OR ref GLOB 'manual:*' OR ref GLOB 'cash:*' OR ref GLOB 'split:*' OR ref GLOB 'correction:*'
       OR ref GLOB 'checkout:*' OR ref GLOB 'pending-card:*' OR ref GLOB 'terminal:*' LIMIT 1`,
        ),
      printing:
        this.printing ||
        this.reporting.size > 0 ||
        has(
          "SELECT 1 FROM records WHERE ref GLOB 'split-output:*' OR ref GLOB 'spool:*' OR ref GLOB 'review-print:*' OR ref GLOB 'receipt-queue:*' OR ref GLOB 'seen-pending:*' LIMIT 1",
        ) ||
        has("SELECT 1 FROM records WHERE ref='print-results'  AND payload <> '[]' LIMIT 1"),
    };
  }
  private spool = new Spool(true);
  confirmPaper(o: Outlet, ref: string, attempt: { at: number; attempt?: number }) {
    const current = this.read(o, ref);
    if (!current || current.at !== attempt.at || current.attempt !== attempt.attempt) return;
    if (ref.startsWith('split-output:')) this.save(o, ref);
    if (ref.startsWith('local-print:') && /unconfirmed|Check paper/i.test(current.result))
      this.save(o, ref, { ...current, checkedAt: Date.now() });
  }
  cachedTemplates(o: Outlet) {
    const saved = this.read(o, 'print-templates');
    if (
      saved?.key === this.assignmentKey(o) &&
      saved.data?.propertyId === o.propertyId &&
      saved.data?.outletId === o.id
    )
      return saved as { key: string; at: number; data: import('./templates').Templates };
  }
  async syncTemplates(o: Outlet, offlineAllowed = false) {
    const key = this.assignmentKey(o);
    if (!this.localOnly) {
      try {
        const data = await this.api('/staff/mobile/printing/' + o.id + '/templates');
        if (
          data?.version !== 1 ||
          data.outletId !== o.id ||
          data.propertyId !== o.propertyId ||
          !Array.isArray(data.documents) ||
          this.closed ||
          this.assignmentKey(o) !== key ||
          !this.outlets.some((x) => x.id === o.id && x.propertyId === o.propertyId)
        )
          throw Error('Check outlet print templates');
        this.save(o, 'print-templates', { key, at: Date.now(), data });
        return data as import('./templates').Templates;
      } catch (e) {
        if (e instanceof Failure && [401, 403, 404].includes(e.status))
          this.save(o, 'print-templates');
        if (
          !offlineAllowed ||
          !(e instanceof TypeError || (e instanceof Error && e.name === 'AbortError'))
        )
          throw e;
      }
    }
    const saved = this.cachedTemplates(o);
    if (!offlineAllowed || !saved)
      throw Error('Reconnect to sync the QR Admin print template for this outlet.');
    return saved.data;
  }
  private async systemFor(o: Outlet, route: string, paper?: string) {
    if (!paper) return false;
    if (sheets.includes(paper)) return true;
    const width = await NativeModules.HotelPrinter?.rollWidth?.(this.printerKey(o, route));
    return !!width && width + 'mm' !== paper;
  }
  async stationOutput(
    o: Outlet,
    route: import('./printing').Route,
    ref: string,
    render: (width: number, copy: boolean) => Promise<string>,
    system = false,
    paper?: string,
  ) {
    return this.spool.enqueue(route, o.id + ':' + ref + ':' + route, async () => {
      const key = 'local-print:' + ref + ':' + route;
      const old = this.read(o, key);
      system = system || (await this.systemFor(o, route, paper));
      const width = system
        ? 0
        : (await NativeModules.HotelPrinter?.rollWidth?.(this.printerKey(o, route))) || 0;
      const uri = await render(width, !!old);
      if (
        this.closed ||
        this.paused ||
        Date.now() >= this.deadline ||
        !this.outlets.some((v) => v.id === o.id)
      )
        throw Error('Check outlet and station printer');
      const item = {
        ref,
        at: Date.now(),
        route,
        width,
        attempt: (old?.attempt || 0) + 1,
        result: 'Check paper before reprinting',
      };
      this.save(o, key, item);
      const result = await this.output(uri, false, 'pdf', route, system, o);
      this.save(o, key, { ...item, result });
      if (result.startsWith('Output unconfirmed')) throw Error(result);
      return result;
    });
  }
  async templateOutput(
    o: Outlet,
    route: import('./printing').Route,
    ref: string,
    kind: 'sales' | 'check' | 'bot' | 'kot' | 'summary',
    data: (
      copy: boolean,
      zone: string,
    ) => Promise<Parameters<typeof import('./templates').localPdf>[3]>,
  ) {
    const { templateFor, localPdf } = await import('./templates');
    const t = await this.syncTemplates(o, true);
    const style = templateFor(t, o, kind);
    const key = this.assignmentKey(o);
    return this.stationOutput(
      o,
      route,
      ref,
      async (_width, copy) => {
        if (this.assignmentKey(o) !== key) throw Error('Check your outlet and sign in again.');
        const input = await data(copy, t.zone);
        if (input.kind !== kind) throw Error('Unexpected print template');
        return localPdf(t, o, this.user.name, input);
      },
      false,
      style.paper,
    );
  }
  private localSite(o: Outlet) {
    return {
      operator: this.user.name,
      terminal: this.profile?.name || 'Android',
      hotel: this.read(o, 'offline-hotel')?.displayName,
      zone: this.read(o, 'finance-cache')?.zone || this.hotelZone(o),
    };
  }
  private reviewing = new Set<string>();
  async archivedTicket(o: Outlet, ref: string, id: string) {
    if (!ref.startsWith('finance-archive:') || !scope(this.user, o).has('cashier'))
      throw Error('Cashier access required');
    const batchId = ref.slice('finance-archive:'.length);
    return this.templateOutput(o, 'receipt', 'Archive ' + batchId + ' ' + id, 'sales', async () => {
      const a = this.read(o, ref);
      if (!a || !scope(this.user, o).has('cashier')) throw Error('Check the archived shift');
      return (await import('./templates')).archive(a, id, batchId);
    });
  }
  async reviewBatch(
    o: Outlet,
    id: string,
    decision?: { checks: unknown[]; reason: string },
    automatic = false,
  ) {
    const shift = this.read(o, 'finance-shift'),
      b: import('./finance34').Batch = shift?.batch;
    const permitted = () =>
      !this.closed &&
      !this.paused &&
      !this.localOnly &&
      Date.now() < this.deadline &&
      this.profile?.cash &&
      (!this.profile.outletId || this.profile.outletId === o.id) &&
      this.outlets.some((r) => r.id === o.id) &&
      scope(this.user, o).has('cashier');
    if (!permitted() || !b?.closed || b.id !== id || (decision && !shift.sent))
      throw Error('Check the closed till and sign in again');
    const pending = new Set(this.jobs(o).map((j) => j.id));
    if (b.entries.some((e) => e.request && pending.has(e.request)))
      throw Error('Sync the linked orders first');
    if (this.reviewing.has(o.id)) throw Error('Review already in progress');
    const last = this.read(o, 'finance-attempt');
    if (
      automatic &&
      last?.id === id &&
      Date.now() >= last.at &&
      Date.now() - last.at < (shift.sent ? 120000 : 30000)
    )
      return;
    this.reviewing.add(o.id);
    try {
      this.save(o, 'finance-attempt', { id, at: Date.now() });
      const root = '/staff/outlets/' + o.id + '/offline-finance';
      // Re-submit the identical frozen batch to retrieve an existing review. Never auto-post payments.
      const result = decision
        ? await this.api(root + '/reconcile', { ...decision, id, checked: true })
        : (await this.api(root + '/submit', b)).result;
      if (!permitted() || JSON.stringify(this.read(o, 'finance-shift')) !== JSON.stringify(shift))
        throw Error('Reopen the shift before continuing');
      store.withTransactionSync(() => {
        this.save(o, 'finance-review', { id, at: Date.now(), failed: false });
        if (!result) {
          this.save(o, 'finance-shift', { ...shift, sent: true });
          return;
        }
        const snapshot = this.read(o, 'finance-cache');
        const expected =
          b.baseline + b.entries.reduce((n, e) => n + (e.tendered !== null ? e.amount : 0), 0);
        const numbers = Object.fromEntries(
          b.entries.map((e) => [
            e.id,
            e.order
              ? snapshot?.orders?.find((v: any) => v.order === e.order)?.number
              : this.read(o, 'local-order:' + e.request)?.number,
          ]),
        );
        this.save(o, 'finance-archive:' + id, {
          date: b.date,
          expected,
          numbers,
          site: this.localSite(o),
          result,
          entries: b.entries.map((e) => ({ ...e, reference: e.reference?.slice(-4) ?? null })),
        });
        this.save(o, 'finance-last', result);
        this.save(o, 'finance-cache');
        this.save(o, 'finance-shift');
        this.save(o, 'finance-attempt');
      });
      this.onChange();
      return result;
    } catch (error) {
      if (this.read(o, 'finance-shift')?.batch?.id === id)
        this.save(o, 'finance-review', { id, at: Date.now(), failed: true });
      this.onChange();
      throw error;
    } finally {
      this.reviewing.delete(o.id);
    }
  }
  async collectionTicket(o: Outlet, id: string) {
    if (!scope(this.user, o).has('cashier')) throw Error('Cashier access required');
    const row = () => this.read(o, 'finance-shift')?.batch?.entries?.find((e: any) => e.id === id);
    const entry = row();
    if (!entry) throw Error('Refresh the till');
    if (entry.request && this.jobs(o).some((j) => j.id === entry.request))
      return this.savedTicket(o, entry.request, 'receipt');
    return this.templateOutput(o, 'receipt', 'Collection ' + id, 'sales', async (copy, zone) => {
      const e = row();
      if (!e) throw Error('Refresh the till');
      const n = e.request
        ? 'Local ' + e.request.slice(0, 8)
        : this.read(o, 'finance-cache')?.orders?.find((v: any) => v.order === e.order)?.number;
      if (!n) throw Error('Check the linked bill');
      return (await import('./templates')).collection(e, n, copy, this.localSite(o).terminal, zone);
    });
  }
  async savedTicket(o: Outlet, id: string, route: import('./printing').Route) {
    return this.templateOutput(
      o,
      route,
      'Saved ' + id,
      route === 'receipt' ? 'check' : route === 'bar' ? 'bot' : 'kot',
      async (copy, zone) => {
        const job = this.jobs(o).find((j) => j.id === id);
        if (
          !job ||
          !replayable(job, this.user, o) ||
          this.read(o, 'replaying:' + id) ||
          this.syncing
        )
          throw Error('Check order status');
        return (await import('./templates')).savedOrder(
          job,
          route,
          copy,
          this.localSite(o).terminal,
          this.pendingCollection(o, id),
          zone,
        );
      },
    );
  }
  async splitPrint(o: Outlet, t: import('./pilot31').SplitTicket, auto = false, reason?: string) {
    const { checkTicket, sendTicket } = await import('./pilot31');
    const route = t.section === 'food' ? 'kitchen' : 'bar',
      key = this.printerKey(o, route);
    return this.spool.enqueue(route, 'split:' + t.id + ':' + t.revision, async () => {
      const valid = () =>
        !this.closed &&
        !this.paused &&
        Date.now() < this.deadline &&
        this.outlets.some((x) => x.id === o.id && x.propertyId === o.propertyId);
      const printer = NativeModules.HotelPrinter;
      const action = checkTicket(t, o.id, auto, reason);
      if (
        !valid() ||
        (auto && (this.read(o, 'print-paused') || !(await printer?.automaticReady(key))))
      )
        throw Error('Check outlet and station printer');
      const { templateFor, localPdf, preparation } = await import('./templates');
      const templates = await this.syncTemplates(o);
      const doc = preparation(t, action === 'reprint');
      const style = templateFor(templates, o, doc.kind);
      const system = await this.systemFor(o, route, style.paper);
      if (auto && (system || !templates.automatic[route]))
        throw Error('Check QR Admin automatic printing and paper');
      const uri = await localPdf(templates, o, this.user.name, doc);
      if (!valid()) throw Error('Check outlet and station printer');
      const send = (op: string) =>
        this.api('/staff/pos-operations/' + o.propertyId + '/tickets/' + t.id, {
          action: op,
          revision: t.revision,
          ...(op === 'reprint' ? { reason: reason?.trim() } : {}),
        });
      const ref = 'split-output:' + t.id;
      await sendTicket(
        () => send(action),
        async () => {
          this.save(o, ref, {
            number: t.number,
            revision: t.revision,
            route,
            at: Date.now(),
            state: 'unconfirmed',
          });
          if (!valid()) return false;
          if (auto) return !!(await printer.directFor(key, uri));
          return ['Sent to printer', 'Android job completed'].includes(
            await this.output(uri, false, 'pdf', route, system, o),
          );
        },
        async (outcome) => {
          await send(outcome);
          if (outcome === 'sent') this.save(o, ref);
        },
      );
    });
  }
  private get printing() {
    return this.spool.busy;
  }
  paused = false;
  get operations() {
    return (
      this.profile?.operations ?? {
        layout: 'auto',
        retrySeconds: 30,
        attempts: 3,
        printMinutes: 5,
        orderHours: 8,
        delayMinutes: 15,
      }
    );
  }
  async setRecovery(o: Outlet, paused: boolean) {
    await this.api('/staff/mobile/print-queue/' + o.id, {
      action: paused ? 'pause' : 'resume',
      route: 'all',
    });
    this.save(o, 'print-paused', paused);
    this.onChange();
    if (!paused) await this.resumePrints(o);
  }
  async reviewWaiting(o: Outlet, id: string, action: 'retry' | 'system' | 'cancel') {
    const original = this.read(o, id);
    const valid = () => {
      const v = this.read(o, id);
      if (
        !id.startsWith('spool:') ||
        this.spool.has(id) ||
        this.closed ||
        this.paused ||
        Date.now() >= this.deadline ||
        !original ||
        !v ||
        original.at !== v.at ||
        original.attempts !== v.attempts ||
        v.key !== this.assignmentKey(o) ||
        !kinds(scope(this.user, o)).includes(v.kind)
      )
        throw Error('Refresh the queue and check your outlet.');
    };
    valid();
    await this.api('/staff/mobile/print-queue/' + o.id, { action, route: original.route });
    valid();
    if (action === 'cancel') return this.cancelWaiting(o, id);
    return this.issue(
      o,
      original.ref,
      original.kind,
      action === 'system' ? 'system' : original.mode,
      original.options,
      id,
    );
  }
  async resumePrints(o: Outlet) {
    for (const { ref, value, created } of this.records(o, 'spool:')) {
      if (this.closed || this.paused || Date.now() >= this.deadline) return;
      if (this.read(o, 'print-paused')) return;
      if (this.spool.has(ref)) continue;
      if (
        value.problem ||
        Date.now() - Math.min(created, value.at) > this.operations.printMinutes * 60000 ||
        (value.attempts ?? 0) >= this.operations.attempts ||
        value.key !== this.assignmentKey(o) ||
        value.next > Date.now()
      )
        continue;
      if (
        value.mode === 'print' &&
        !value.options.offline &&
        !value.options.forceCopy &&
        kinds(scope(this.user, o)).includes(value.kind)
      ) {
        await this.issue(o, value.ref, value.kind, 'print', value.options, ref).catch(() => {});
      }
    }
  }
  waiting(id: string) {
    return this.spool.has(id);
  }
  cancelWaiting(o: Outlet, id: string) {
    if (!id.startsWith('spool:') || this.spool.has(id)) return;
    this.save(o, id);
    this.onChange();
  }
  // Backfill retained Pilot 18 jobs once before the journal can evict them.
  private issued(o: Outlet, id: string, kind: Job['kind']) {
    if (!this.read(o, 'issued-index-v1')) {
      store.withTransactionSync(() => {
        for (const j of this.history(o))
          if (j.route !== 'Share' && isCopy([j], j.orderId, j.kind))
            this.save(o, printKey(j.orderId, j.kind), true);
        this.save(o, 'issued-index-v1', true);
      });
    }
    return !!this.read(o, printKey(id, kind));
  }
  history(o: Outlet): Job[] {
    return this.read(o, 'print-journal') ?? [];
  }
  async orderFile(o: Outlet, path: string, offline: boolean): Promise<FileData> {
    if (offline) {
      const saved = this.cachedPdf(o, path);
      if (!saved) throw Error('Open the bill online before printing a saved copy.');
      return saved;
    }
    const reserve = /[?&]print=1(?:&|$)/.test(path);
    const blob = await this.api(
      reserve ? path + '&output=mobile' : path,
      undefined,
      undefined,
      true,
    );
    if (
      reserve &&
      (!blob.reserved || (blob.orderKind === 'check' && blob.copies !== (blob.marked ? 1 : 2)))
    )
      throw Error('Verify the print service before retrying');
    const uri = await readFile(blob);
    if (!uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
    const file = {
      uri,
      kind: blob.orderKind,
      paper: blob.paper,
      reserved: blob.reserved,
      marked: blob.marked,
      copies: blob.copies,
      orderId: blob.orderId,
      at: Date.now(),
      key: this.assignmentKey(o),
    };
    if (
      !this.closed &&
      this.cachePolicy(o).limit > 0 &&
      uri.length <= 1800000 &&
      !blob.marked &&
      (!blob.copies || (Number.isInteger(blob.copies) && blob.copies >= 1 && blob.copies <= 3)) &&
      !path.includes('reprint=') &&
      !path.includes('document=')
    ) {
      this.save(o, 'pdf:' + path.replace(/[?&]print=1$/, ''), file);
      // Prepare for offline copies without holding up the first print.
      if (!this.hotelZone(o)) void this.api('/staff/mobile/activity/' + o.id).catch(() => {});
      this.trimCopies(o);
    }
    return file;
  }
  async issue(
    o: Outlet,
    ref: string,
    requested: Kind,
    mode: Output,
    options: {
      paper?: string;
      offline?: boolean;
      prep?: boolean;
      event?: string;
      incoming?: string;
      forceCopy?: boolean;
    } = {},
    resume?: string,
  ) {
    const route = routeFor(requested);
    const id = 'spool:' + JSON.stringify([o.id, requested, ref]);
    const persist = mode === 'print' || mode === 'system';
    const current = this.read(o, id);
    if (persist && (this.spool.has(id) || (current && !resume)))
      throw Error('Already queued. Open Sync centre to review.');
    if (resume && (!current || resume !== id || current.key !== this.assignmentKey(o)))
      throw Error('Review the original outlet.');
    if (persist && !resume) {
      if (
        this.closed ||
        this.paused ||
        Date.now() >= this.deadline ||
        !kinds(scope(this.user, o)).includes(requested) ||
        !this.outlets.some((v) => v.id === o.id && v.propertyId === o.propertyId)
      )
        throw Error('Check your outlet and sign in again.');
      this.save(o, id, {
        ref,
        kind: requested,
        mode,
        options,
        route,
        key: this.assignmentKey(o),
        at: Date.now(),
      });
      this.onChange();
    }
    return this.spool.enqueue(route, persist ? id : Crypto.randomUUID(), async () => {
      try {
        const assertAccess = () => {
          if (
            this.closed ||
            this.paused ||
            Date.now() >= this.deadline ||
            !this.outlets.some((v) => v.id === o.id) ||
            !kinds(scope(this.user, o)).includes(requested)
          )
            throw Error('Check your outlet and sign in again.');
        };
        assertAccess();
        const started = Date.now();
        const { offline = false, event } = options;
        const paper = ''; // Ignore manual size overrides from earlier queued jobs.
        const path = printPath(
          o.id,
          ref,
          requested,
          paper,
          !offline && options.forceCopy,
          !offline && (mode === 'print' || mode === 'system'),
        );
        let file = await this.orderFile(o, path, offline);
        const kind = file.kind ?? requested,
          orderId = file.orderId ?? ref;
        if (requested !== 'auto' && file.kind && file.kind !== requested)
          throw Error('Unexpected document returned.');
        assertAccess();
        if (mode === 'preview')
          return offline ? savedCopy(file, this.hotelZone(o), Date.now()) : file.uri;
        let repeat = this.issued(o, orderId, kind);
        if (!offline) {
          if (!file.orderId || !file.kind || file.kind === 'auto')
            throw Error('Confirm the order before printing.');
          const decision = file.reserved
            ? { repeat: file.marked }
            : await this.api('/staff/mobile/printing/' + o.id + '/original', {
                kind,
                id: orderId,
                source: mode === 'save' || mode === 'share' ? mode : 'mobile',
                marked: repeat || !!options.forceCopy,
              });
          if (typeof decision?.repeat !== 'boolean')
            throw Error('Check the printer before continuing.');
          if (options.prep && (repeat || decision.repeat)) {
            this.save(o, id);
            return;
          }
          repeat = repeat || decision.repeat;
          this.save(o, printKey(orderId, kind), true);
          assertAccess();
        }
        let reason = '';
        if (!event && (options.forceCopy || offline || repeat)) {
          reason = await this.copyReason();
          if (!reason) {
            if (persist) this.save(o, id);
            return;
          }
          if (!offline && !file.marked)
            file = await this.orderFile(
              o,
              printPath(o.id, orderId, kind, paper, true, persist),
              false,
            );
        }
        assertAccess();
        if (event && (this.read(o, 'printed:' + event) || repeat)) {
          store.withTransactionSync(() => {
            this.save(o, 'receipt-queue:' + event);
            this.save(o, 'printed:' + event, true);
          });
          this.save(o, id);
          throw Error('Check the previous receipt first.');
        }
        if (mode === 'save' && !offline) {
          const pdf = new File(Paths.cache, 'HotelQR-' + Crypto.randomUUID() + '.pdf');
          const saved: Job = {
            id: Crypto.randomUUID(),
            ref,
            kind,
            orderId,
            reason,
            at: Date.now(),
            route: 'Save',
            state: 'Saving PDF',
          };
          try {
            pdf.create();
            pdf.write(file.uri.split(',')[1]!, { encoding: 'base64' });
            const path = String(await NativeModules.HotelPrinter.savePdf(pdf.uri));
            saved.state = 'PDF saved';
            return path;
          } catch (e) {
            saved.state = 'Save failed';
            throw e;
          } finally {
            store.withTransactionSync(() => {
              this.save(o, 'print-journal', [saved, ...this.history(o).slice(0, 499)]);
              this.feedback(o, saved, saved.state === 'PDF saved' ? 'saved' : 'failed');
            });
            void this.flushResults(o);
            if (pdf.exists) pdf.delete();
          }
        }
        if (mode === 'save') throw Error('Use Share PDF for marked copies.');
        const route = routeFor(kind);
        const system =
          mode === 'system' || forcedA4(kind) || (await this.systemFor(o, route, file.paper));
        const job: Job = {
          id: Crypto.randomUUID(),
          ref,
          kind,
          orderId,
          reason,
          event,
          incoming: options.incoming,
          copies: offline ? 1 : file.copies,
          prepareMs: Date.now() - started,
          at: Date.now(),
          route: mode === 'share' ? 'Share' : system ? 'System' : route,
          state: 'Interrupted · check paper',
        };
        const uri = offline ? await savedCopy(file, this.hotelZone(o), job.at) : file.uri;
        assertAccess();
        return await this.dispatchPrint(
          o,
          job,
          uri,
          mode === 'share',
          route,
          system,
          persist ? id : undefined,
        );
      } catch (error) {
        const row = persist && this.read(o, id);
        if (row) {
          const attempts = (row.attempts ?? 0) + 1;
          const transient =
            error instanceof TypeError ||
            (error instanceof Failure && (error.status >= 500 || error.status === 429));
          this.save(o, id, {
            ...row,
            attempts,
            next: retryTime(attempts, Date.now(), this.operations.retrySeconds),
            problem:
              !transient || attempts >= this.operations.attempts
                ? 'Check document before retrying'
                : undefined,
          });
        }
        throw error;
      } finally {
        this.onChange();
      }
    });
  }
  private copyReason() {
    return new Promise<string>((resolve) =>
      Alert.alert(
        'Print a marked copy',
        'Check the paper first. Choose a reason or go back.',
        [
          { text: 'Printer fault', onPress: () => resolve('Printer fault') },
          { text: 'Guest copy', onPress: () => resolve('Guest copy') },
          { text: 'Supervisor copy', onPress: () => resolve('Supervisor copy') },
        ],
        { cancelable: true, onDismiss: () => resolve('') },
      ),
    );
  }
  async changePrint(
    o: Outlet,
    row: { id: string; station: string; delivery?: string },
    auto: boolean,
  ) {
    const route = row.station === 'bar' ? 'bar' : 'kitchen',
      kind = route === 'bar' ? 'bot' : 'kot';
    const path = orders + '/outlets/' + o.id + '/changes/' + row.id;
    return this.spool.enqueue(route, 'changes:' + row.id, async () => {
      const valid = () =>
        !this.paused &&
        !this.closed &&
        Date.now() < this.deadline &&
        this.outlets.some((v) => v.id === o.id) &&
        kinds(scope(this.user, o)).includes(kind);
      if (!valid()) throw Error('Check outlet access');
      const printer = NativeModules.HotelPrinter,
        key = this.printerKey(o, route);
      if (
        auto &&
        (!printer || this.read(o, 'print-paused') || !(await printer.automaticReady(key)))
      )
        throw Error('Check printer');
      const attempt = Crypto.randomUUID();
      const action = auto || row.delivery === 'waiting' ? 'original' : 'copy';
      const blob = await this.api(path, { attempt, action }, 'POST', true);
      let result = 'uncertain';
      try {
        const uri = await readFile(blob);
        if (!valid() || !uri.split(',')[1]?.startsWith('JVBER')) throw Error('Check ticket');
        if (auto) {
          if ((await this.systemFor(o, route, blob.paper)) || !(await printer.directFor(key, uri)))
            throw Error('Review station printer');
          result = 'submitted';
        } else {
          const output = await this.output(
            uri,
            false,
            'pdf',
            route,
            await this.systemFor(o, route, blob.paper),
            o,
          );
          if (['Sent to printer', 'Android job completed'].includes(output)) result = 'submitted';
          Alert.alert(output, 'Check the paper before repeating a change.');
        }
      } finally {
        if (valid()) await this.api(path, { attempt, action: result });
      }
    });
  }
  async pdf(path: string) {
    const uri = await readFile(await this.api(path, undefined, undefined, true));
    if (!uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
    return uri;
  }
  async previewService(o: Outlet, team: string, id: string) {
    const uri = await readFile(
      await this.api(
        '/staff/outlets/' + o.id + '/departments/print',
        { team, id, preview: true },
        'POST',
        true,
      ),
    );
    if (
      this.closed ||
      this.paused ||
      Date.now() >= this.deadline ||
      !uri.split(',')[1]?.startsWith('JVBER')
    )
      throw Error('Preview unavailable');
    return uri;
  }
  async servicePrint(o: Outlet, team: string, id?: string, auto = false, days = 0, page = 1) {
    const path = '/staff/outlets/' + o.id + '/departments';
    const key = 'dept-' + team,
      ref = id || team + '-' + Date.now();
    const spool = 'spool:' + JSON.stringify([o.id, key, ref]);
    if (this.read(o, spool) || this.spool.has(spool))
      throw Error('Already queued. Open Sync centre to review.');
    return this.spool.enqueue('receipt', spool, async () => {
      const settings = await this.api(path);
      const config = settings.teams.find((t: any) => t.team === team);
      if (!config) throw Error('Check your access.');
      const printer = NativeModules.HotelPrinter;
      const width = await printer?.rollWidth?.(this.printerKey(o, key));
      const system = sheets.includes(config.paper) || !width || !!this.read(o, 'system-' + key);
      if (
        auto &&
        (system ||
          !this.read(o, 'auto-' + key) ||
          !config.automatic ||
          this.read(o, 'print-paused') ||
          !this.profile?.kiosk ||
          this.profile.outletId !== o.id)
      )
        return;
      if (!system) {
        if (auto && !(await printer.automaticReady(this.printerKey(o, key))))
          throw Error('Calibrate and enable silent printing first.');
        if (!width || width + 'mm' !== config.paper)
          throw Error('Set up a matching roll or choose system printing');
      }
      const job: Job = {
        kind: 'dispatch',
        id: Crypto.randomUUID(),
        ref,
        route: key,
        at: Date.now(),
        orderId: ref,
        state: 'Interrupted · check paper',
      };
      const copies = Array.from({ length: serviceCopies(system, config.copies) }, (_, i) =>
        i ? Crypto.randomUUID() : job.id,
      );
      job.tracked = !!id;
      this.save(o, spool, job);
      try {
        const blob = await this.api(
          path + '/print',
          {
            team,
            id,
            auto,
            days,
            page,
            ...(id
              ? {
                  jobs: copies,
                  station: (
                    this.profile?.name?.trim() || (system ? 'Android system' : 'Android')
                  ).slice(0, 80),
                }
              : {}),
          },
          'POST',
          true,
        ).catch((err) => {
          if (
            auto &&
            err instanceof Failure &&
            err.status === 409 &&
            /Already issued|Not eligible for automatic printing/.test(err.message)
          )
            return null;
          if (auto && id && (!(err instanceof Failure) || err.status >= 500)) {
            this.event(
              o,
              'alerts',
              'Check original before reprinting · ' + team + ' · ' + ref.slice(0, 8),
            );
            this.save(o, 'review-print:' + job.id, job);
          }
          throw err;
        });
        if (!blob) return;
        const uri = await readFile(blob);
        if (!uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
        for (let n = 0; n < (system ? 1 : config.copies); n++) {
          await this.dispatchPrint(
            o,
            { ...job, id: copies[n]! },
            n ? await savedCopy({ uri }, this.hotelZone(o)!, Date.now(), false) : uri,
            false,
            key,
            system,
          );
        }
      } finally {
        this.save(o, spool);
        this.onChange();
      }
    });
  }
  async extra(
    o: Outlet,
    kind: Extra,
    ref: string,
    path: string,
    system = false,
    reportZone?: string,
    summaryCopy?: boolean,
  ) {
    const id = 'spool:' + JSON.stringify([o.id, kind, ref]);
    if (
      this.closed ||
      this.paused ||
      Date.now() >= this.deadline ||
      !this.outlets.some((v) => v.id === o.id && v.propertyId === o.propertyId)
    )
      throw Error('Check your outlet and sign in again.');
    if (this.spool.has(id) || this.read(o, id))
      throw Error('Already queued. Open Sync centre to review.');
    // Report data may contain guest details. Store the intent alone; regenerate at the source after a restart.
    this.save(o, id, {
      ref,
      kind,
      at: Date.now(),
      route: 'receipt',
      problem: 'Reopen the original report to print it.',
    });
    this.onChange();
    return this.spool.enqueue('receipt', id, async () => {
      try {
        const policy = await this.api('/staff/mobile/printing/' + o.id);
        const style = policy.documents.find((v: any) => v.kind === kind);
        if (!style) throw Error('Document unavailable for this outlet.');
        const blob = path.startsWith('data:')
          ? undefined
          : await this.api(path, undefined, undefined, true);
        const repeat =
          summaryCopy !== undefined
            ? summaryCopy
            : blob?.issue
              ? blob.issue === 'copy'
              : this.issued(o, ref, kind);
        const reason = repeat ? await this.copyReason() : '';
        if (repeat && !reason) return;
        const uri = blob ? await readFile(blob) : path;
        if (!uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
        const zone = repeat
          ? kind === 'summary'
            ? reportZone
            : (await this.api('/staff/mobile/activity/' + o.id)).zone
          : undefined;
        system = system || (await this.systemFor(o, 'receipt', style.paper));
        if (this.closed || !this.outlets.some((v) => v.id === o.id)) throw Error('Sign in again');
        const job: Job = {
          id: Crypto.randomUUID(),
          ref,
          kind,
          orderId: ref,
          reason,
          at: Date.now(),
          route: system ? 'System' : 'receipt',
          state: 'Interrupted · check paper',
        };
        await this.dispatchPrint(
          o,
          job,
          repeat && !blob?.issue && !summaryCopy
            ? await savedCopy({ uri }, zone, job.at, false)
            : uri,
          false,
          'receipt',
          system,
          id,
        );
      } finally {
        this.save(o, id);
        this.onChange();
      }
    });
  }
  private dispatchPrint = async (
    o: Outlet,
    job: Job,
    uri: string,
    share: boolean,
    route: string,
    system: boolean,
    spoolId?: string,
  ) => {
    if (
      this.closed ||
      this.paused ||
      Date.now() >= this.deadline ||
      !this.outlets.some((v) => v.id === o.id && v.propertyId === o.propertyId)
    )
      throw Error('Check your outlet and sign in again.');
    const log = (state: string, outcome?: string) => {
      job.state = state;
      job.elapsedMs = Date.now() - job.at + (job.prepareMs ?? 0);
      store.withTransactionSync(() => {
        if (spoolId && !outcome) this.save(o, spoolId);
        this.save(o, 'print-journal', [
          job,
          ...this.history(o)
            .filter((x) => x.id !== job.id)
            .slice(0, 499),
        ]);
        if (!share && !outcome) this.save(o, printKey(job.orderId, job.kind), true);
        if (share) {
          if (outcome) this.feedback(o, job, outcome);
          return;
        }
        if (job.event) {
          this.save(o, 'printed:' + job.event, true);
          this.save(o, 'receipt-queue:' + job.event);
        }
        const review = !outcome || outcome === 'unconfirmed' || outcome === 'failed';
        this.save(o, 'review-print:' + job.id, review ? job : undefined);
        if (job.incoming && outcome === 'submitted')
          this.save(o, 'seen-pending:' + job.incoming, { number: job.ref });
        if (outcome) this.feedback(o, job, outcome);
      });
      if (outcome) void this.flushResults(o);
      this.onChange();
    };
    log(job.state);
    let result: string;
    try {
      result = await this.output(uri, share, 'pdf', route, system, o);
    } catch (e: any) {
      log(
        e.code === 'CANCELLED'
          ? 'Cancelled'
          : e.code === 'PRINTER_BLOCKED'
            ? 'Failed · ' + e.message
            : e.code === 'ROLL_WIDTH'
              ? 'Width mismatch'
              : 'Failed · check paper',
        e.code === 'CANCELLED' ? 'cancelled' : 'failed',
      );
      throw e;
    }
    log(
      result,
      share
        ? 'share_opened'
        : ['Sent to printer', 'Android job completed'].includes(result)
          ? 'submitted'
          : 'unconfirmed',
    );
    return result;
  };
  private reporting = new Set<string>();
  private feedback(o: Outlet, job: Job, outcome: string) {
    if (job.kind === 'auto') return;
    const pending = this.read(o, 'print-results') ?? [];
    pending.push({
      job: job.id,
      reference: job.ref,
      ...serviceReceipt(job),
      kind: job.kind,
      reason: job.reason || undefined,
      route: job.route.toLowerCase(),
      outcome,
    });
    this.save(o, 'print-results', pending);
  }
  async flushResults(o: Outlet) {
    if (this.reporting.has(o.id) || this.closed) return;
    this.reporting.add(o.id);
    try {
      while (!this.closed) {
        const next = this.read(o, 'print-results')?.[0];
        if (!next) return;
        try {
          if (next.route?.startsWith('dept-'))
            await this.api('/staff/outlets/' + o.id + '/departments/result', {
              team: next.route.slice(5),
              request: next.request,
              action: next.outcome,
              job: next.job,
            });
          else await this.api('/staff/mobile/printing/' + o.id + '/result', next);
        } catch (e) {
          if (!(e instanceof Failure && [400, 403].includes(e.status))) return;
        }
        this.save(
          o,
          'print-results',
          (this.read(o, 'print-results') ?? []).filter(
            (r: any) => r.job !== next.job || r.outcome !== next.outcome,
          ),
        );
        this.onChange();
      }
    } finally {
      this.reporting.delete(o.id);
    }
  }
  async document(
    path: string,
    share = false,
    ext = 'pdf',
    offline = false,
    event?: string,
    source?: Outlet,
  ) {
    const outlet = this.outlets.find((o) =>
      path.startsWith(orders + '/outlets/' + o.id + '/print/'),
    );
    if (outlet)
      return this.issue(
        outlet,
        decodeURIComponent(path.split('/').pop()!),
        event ? 'sales' : 'auto',
        share ? 'share' : 'print',
        { offline, event },
      );
    const uri = await readFile(await this.api(path, undefined, undefined, true));
    if (ext === 'pdf' && !uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
    return this.output(
      uri,
      share,
      ext,
      'receipt',
      !source && (!!this.receptionHotel || this.outlets.length > 0),
      source,
    );
  }
  async output(
    uri: string,
    share = false,
    ext = 'pdf',
    route: string = 'receipt',
    system = false,
    outlet?: Outlet,
  ) {
    if (this.closed || Date.now() >= this.deadline) throw Error('Sign in again');
    const printer = NativeModules.HotelPrinter;
    if (
      !share &&
      !system &&
      printer &&
      (await (outlet
        ? printer.directFor(this.printerKey(outlet, route), uri)
        : printer.direct(uri)))
    )
      return 'Sent to printer';
    const file = new File(Paths.cache, 'HotelQR-' + Crypto.randomUUID() + '.' + ext);
    try {
      file.create();
      const output =
        share || ext !== 'pdf' ? uri : await (await import('./printing')).rollClearance(uri);
      file.write(output.split(',')[1]!, { encoding: 'base64' });
      if (share) {
        await Sharing.shareAsync(file.uri);
        return 'Share dialog opened';
      }
      const spooler = await systemPrint(file.uri);
      if (spooler === 'completed') return 'Android job completed';
      return 'Output unconfirmed · Check paper before reprinting';
    } finally {
      if (file.exists) file.delete();
    }
  }
  restoreClaim(o: Outlet, cart: unknown[], units = '1') {
    store.withTransactionSync(() => {
      this.save(o, 'draft', { cart, dest: 'pickup', method: '', units });
      this.save(o, 'claim-pending');
    });
  }
  finishOrder(o: Outlet, receipt?: any) {
    store.withTransactionSync(() => {
      if (receipt) {
        this.save(o, 'last-confirmed', Date.now());
        this.save(o, 'receipt', receipt);
        if (receipt.paymentMethod === 'card' && receipt.status === 'cart_pending')
          this.save(o, 'pending-card:' + receipt.id, receipt);
      }
      this.save(o, 'placing');
      this.save(o, 'draft');
    });
  }
  jobs(o: Outlet) {
    return store
      .getAllSync<any>(
        'SELECT * FROM jobs WHERE actor=? AND outlet=? ORDER BY created',
        this.user.id,
        o.id,
      )
      .map((r) => ({
        ...JSON.parse(r.payload),
        id: r.id,
        user: r.actor,
        outlet: r.outlet,
        created: r.created,
        expired:
          Date.now() < r.created || Date.now() - r.created > this.operations.orderHours * 3600000,
        problem:
          Date.now() - r.created > this.operations.orderHours * 3600000
            ? 'Expired. Check service orders before taking a replacement.'
            : r.problem,
      }));
  }
  async reprice(o: Outlet, id: string, draft: any, expectedTotalMinor: number, quoted?: any) {
    const row = this.jobs(o).find((v) => v.id === id);
    if (
      !row?.problem ||
      row.expired ||
      this.syncing ||
      this.paused ||
      this.profile?.cash === false ||
      !replayable(row, this.user, o) ||
      row.body.waiverReason ||
      draft.waiverReason ||
      draft.payment.method !== row.body.payment.method ||
      draft.outletId !== o.id ||
      !Number.isSafeInteger(expectedTotalMinor)
    )
      throw Error('Reopen this order to review changes.');
    const collection = this.pendingCollection(o, id);
    if (collection && collection.amount !== expectedTotalMinor)
      throw Error('Review the provisional collection with Finance before changing this amount.');
    const {
      user,
      outlet,
      created: _created,
      expired: _expired,
      problem: _problem,
      ...original
    } = row;
    if (
      quoted &&
      (Number(quoted.total) !== expectedTotalMinor ||
        draft.items.length !== row.body.items.length ||
        draft.items.some(
          (item: any, i: number) =>
            item.outletMenuItemId !== row.body.items[i].outletMenuItemId ||
            item.quantity !== row.body.items[i].quantity,
        ))
    )
      throw Error('Refresh the price review');
    const payload = {
      ...original,
      ...(quoted
        ? {
            totals: quoted,
            lines: original.lines?.map((l: any, i: number) => ({ ...l, entry: draft.items[i] })),
          }
        : {}),
      body: { ...draft, requestId: id, expectedTotalMinor },
    };
    const change = store.runSync(
      'UPDATE jobs SET payload=?,problem=NULL WHERE id=? AND actor=? AND outlet=? AND problem IS NOT NULL',
      JSON.stringify(payload),
      id,
      user,
      outlet,
    );
    if (!change.changes) throw Error('Reopen the order');
    await this.sync(o, id);
  }
  private pendingCollection(o: Outlet, id: string) {
    return this.read(o, 'finance-shift')?.batch?.entries?.find(
      (e: { request: string | null }) => e.request === id,
    );
  }
  discard(o: Outlet, id: string) {
    if (this.pendingCollection(o, id))
      throw Error('This order has a provisional collection. Review it with Finance.');
    if (this.syncing) throw Error('Wait for synchronization to finish.');
    const dropped = this.jobs(o).find((j) => j.id === id);
    store.withTransactionSync(() => {
      store.runSync('DELETE FROM jobs WHERE id=? AND actor=? AND outlet=?', id, this.user.id, o.id);
      if (dropped) this.recordLocal(o, dropped, 'Discarded');
    });
    this.onChange();
  }
  private recordLocal(o: Outlet, row: any, state: string, number = '') {
    this.save(o, 'local-order:' + row.id, {
      id: row.id,
      at: row.created,
      state,
      number,
      amount: row.body.expectedTotalMinor,
      method: row.body.payment.method,
      location: row.label,
      vat: row.totals?.ofWhichVat,
      service: row.totals?.serviceCharge,
      currency: row.currency,
    });
  }
  enqueue(o: Outlet, row: any) {
    if (
      this.closed ||
      this.paused ||
      Date.now() >= this.deadline ||
      (this.localOnly && (!this.profile?.cash || o.id !== this.profile.outletId))
    )
      throw Error('Sign in again');

    if (this.profile?.cash === false) throw Error('Offline cash orders disabled on this device.');
    if (
      !replayable(
        { ...row, id: row.body.requestId, user: this.user.id, outlet: o.id },
        this.user,
        o,
      )
    )
      throw Error('Cannot save this order');
    store.withTransactionSync(() => {
      store.runSync(
        'INSERT OR IGNORE INTO jobs VALUES (?,?,?,?,NULL,?)',
        row.body.requestId,
        this.user.id,
        o.id,
        JSON.stringify(row),
        Date.now(),
      );
      this.save(o, 'draft');
      this.save(o, 'placing');
    });
    this.onChange();
  }
  async syncOutlets(first: Outlet, valid: () => boolean) {
    for (const o of [first, ...this.outlets.filter((v) => v.id !== first.id)]) {
      if (this.closed || !valid() || Date.now() >= this.deadline) return;
      if (
        o !== first &&
        !this.read(o, 'finance-shift')?.batch?.closed &&
        !this.jobs(o).length &&
        !['service-draft:', 'terminal:', 'proof:', 'delivery:', 'kds:', 'seen-pending:'].some(
          (k) => this.records(o, k).length,
        ) &&
        !this.records(o, 'probe:').length &&
        !this.read(o, 'print-results')?.length
      )
        continue;
      await this.sync(o);
      const closed = this.read(o, 'finance-shift')?.batch;
      if (valid() && closed?.closed && this.profile?.cash)
        await this.reviewBatch(o, closed.id, undefined, true).catch(() => {});
      if (valid() && first.id === o.id) void this.resumePrints(o);
      if (!valid() || this.closed) return;
      for (const row of this.records(o, 'seen-pending:'))
        await this.acknowledge(o, row.ref.slice('seen-pending:'.length)).catch(() => {});
    }
  }
  // Recovery history has a fixed vocabulary and never stores payloads, customer data or error text.
  event(o: Outlet, area: 'orders' | 'payment' | 'alerts', status: string) {
    try {
      const key = 'activity.' + area;
      this.save(o, key, [{ at: Date.now(), status }, ...(this.read(o, key) ?? [])].slice(0, 30));
    } catch {
      /* Recording diagnostics must never change the result of a sale. */
    }
  }
  async acknowledgeProbe(o: Outlet, id: string) {
    const key = 'probe:' + id;
    this.save(o, key, Date.now());
    try {
      await this.api('/staff/mobile/station/' + o.id, { type: 'opened', id });
      this.save(o, key);
      this.save(o, 'test-ack', Date.now());
      this.event(o, 'alerts', 'Test acknowledged');
    } catch (e) {
      this.event(o, 'alerts', 'Acknowledgement pending');
      throw e;
    }
  }
  async sync(o: Outlet, retry?: string) {
    void this.flushResults(o);
    if (this.syncing || this.closed) return;
    this.syncing = true;
    try {
      for (const probe of this.records(o, 'probe:')) {
        if (Date.now() - probe.created > 8 * 3600000) {
          this.save(o, probe.ref);
          this.event(o, 'alerts', 'Expired');
          continue;
        }
        try {
          await this.api('/staff/mobile/station/' + o.id, {
            type: 'opened',
            id: probe.ref.slice(6),
          });
          this.save(o, probe.ref);
          this.save(o, 'test-ack', Date.now());
          this.event(o, 'alerts', 'Test acknowledged');
        } catch {
          break;
        }
      }
      await this.reconcileTerminals(o);
      await this.syncKitchen(o);
      if (scope(this.user, o).pages.some((p) => p.to === '/assisted-orders')) {
        for (const { ref, value, created } of this.records(o, 'service-draft:')) {
          if ((value.problem && retry !== ref) || this.closed || this.paused) continue;
          const original = value.queuedAt ?? created;
          if (!canRetryRequest(original, value.body?.requestId, ref)) {
            this.save(o, ref, {
              ...value,
              queuedAt: original,
              problem: 'Expired · confirm with the guest',
            });
            continue;
          }
          try {
            await this.api(orders + '/outlets/' + o.id + '/service-requests', value.body);
            this.save(o, ref);
          } catch (e) {
            if (!(e instanceof Failure) || e.status >= 500 || e.status === 429) break;
            this.save(o, ref, {
              ...value,
              queuedAt: original,
              problem: 'Check request details and current availability',
            });
          }
        }
      }
      await this.syncDeliveries(o);
      this.save(o, 'sync-checked', Date.now());
      for (const row of this.jobs(o)) {
        if (
          this.profile?.cash === false ||
          row.expired ||
          !replayable(row, this.user, o) ||
          (retry ? row.id !== retry : !!row.problem)
        )
          continue;
        try {
          if (this.paused || this.closed || Date.now() >= this.deadline) break;
          this.save(o, 'replaying:' + row.id, {
            at: Date.now(),
            attempts: (this.read(o, 'replaying:' + row.id)?.attempts ?? 0) + 1,
          });
          const result = await this.api(orders, row.body);
          if (!result?.number) throw Error('Check order status');
          store.withTransactionSync(() => {
            store.runSync(
              'DELETE FROM jobs WHERE id=? AND actor=? AND outlet=?',
              row.id,
              this.user.id,
              o.id,
            );
            this.save(o, 'replaying:' + row.id);
            this.recordLocal(o, row, 'Synced', result.number);
            this.event(o, 'orders', 'Order synced');
          });
          this.save(o, 'last-confirmed', Date.now());
          this.onSynced(o, result.number);
        } catch (e) {
          if (!(e instanceof Failure) || e.status === 401 || e.status >= 500 || e.status === 429)
            break;
          this.event(o, 'orders', 'Review order');
          store.runSync(
            'UPDATE jobs SET problem=? WHERE id=? AND actor=? AND outlet=?',
            message(e),
            row.id,
            this.user.id,
            o.id,
          );
        }
        this.onChange();
      }
    } finally {
      this.syncing = false;
    }
  }
  onSynced = (_o: Outlet, _number: string) => {};
}

function readFile(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('File unavailable'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}
