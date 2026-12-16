import { Platform, NativeModules } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Print from 'expo-print';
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
        'User-Agent': 'HotelQRStaff/1.0.0 ' + (Platform.OS === 'android' ? 'Android' : 'iOS'),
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
    if (file) return r.blob();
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
    'CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, actor TEXT, outlet TEXT, payload TEXT, problem TEXT, created INTEGER);',
  );
  return db;
}
let store: SQLite.SQLiteDatabase;
export class Client {
  private token: string;
  user: User;
  outlets: Outlet[] = [];
  closed = false;
  menus = new Map<string, any>();
  deadline = Date.now() + 60000;
  onClose = () => {};
  onChange = () => {};
  stepUp: () => Promise<string> = async () => '';
  private refreshing?: Promise<void>;
  private syncing = false;
  constructor(session: any) {
    this.user = session.user;
    this.token = session.accessToken;
    if (!this.token || !this.user?.roles?.length)
      throw Error('No staff assignment. Contact your administrator.');
    store ??= open();
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    const token = this.token;
    this.token = '';
    this.menus.clear();
    this.onClose();
    void send('/auth/logout', token, {}).catch(() => {});
  }
  async clock(active = false) {
    const r = await this.api(
      '/auth/session/' + (active ? 'activity' : 'clock'),
      active ? {} : undefined,
    );
    if (!r.idleUntil || !r.expiresAt) throw Error('Session limits unavailable');
    this.deadline = Math.min(r.idleUntil, r.expiresAt);
  }
  async access() {
    const list: Outlet[] = await this.api('/staff/outlets');
    this.outlets = list.filter((o) => scope(this.user, o).roles.length);
    this.onChange();
  }
  private async renew() {
    const s = await send('/auth/refresh', '', {});
    if (this.closed || s.user?.id !== this.user.id || !s.accessToken)
      throw new Failure(401, 'Sign in again');
    this.token = s.accessToken;
    this.user = s.user;
    this.outlets = this.outlets.filter((o) => scope(this.user, o).roles.length);
    this.onChange();
  }
  async api(path: string, data?: unknown, method?: string, file = false): Promise<any> {
    const run = async (proof?: string) => {
      if (this.closed || Date.now() >= this.deadline) {
        this.close();
        throw new Failure(401, 'Sign in again');
      }
      const result = await send(path, this.token, data, method, file, proof);
      if (this.closed) throw Error('Signed out');
      if (path.startsWith(orders + '/outlets/') && !file && !data) this.menus.set(path, result);
      return result;
    };
    const initial = this.token;
    try {
      return await run();
    } catch (e) {
      if (e instanceof Failure && e.status === 401) {
        try {
          if (initial === this.token)
            await (this.refreshing ??= this.renew().finally(() => {
              this.refreshing = undefined;
            }));
          return await run();
        } catch (err) {
          if (err instanceof Failure && [401, 403].includes(err.status)) this.close();
          throw err;
        }
      }
      if (e instanceof Failure && e.code === 'STEP_UP_REQUIRED') {
        let proof;
        try {
          proof = await send('/auth/mfa/step-up', this.token, {});
        } catch (error) {
          if (!(error instanceof Failure) || error.code !== 'MFA_CODE_REQUIRED') throw error;
          const code = await this.stepUp();
          if (!code) throw Error('Verification cancelled', { cause: error });
          proof = await send('/auth/mfa/step-up', this.token, { code });
        }
        if (!proof.stepUpToken) throw Error('Sign in again', { cause: e });
        return run(proof.stepUpToken);
      }
      throw e;
    }
  }
  async document(path: string, share = false, ext = 'pdf') {
    const blob: Blob = await this.api(path, undefined, undefined, true);
    const uri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(Error('File unavailable'));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
    if (ext === 'pdf' && !uri.split(',')[1]?.startsWith('JVBER')) throw Error('Expected PDF');
    if (!share && NativeModules.HotelPrinter && (await NativeModules.HotelPrinter.direct(uri)))
      return;
    const file = new File(Paths.cache, 'HotelQR-' + Crypto.randomUUID() + '.' + ext);
    try {
      file.create();
      file.write(uri.split(',')[1]!, { encoding: 'base64' });
      if (share) await Sharing.shareAsync(file.uri);
      else await Print.printAsync({ uri: file.uri });
    } finally {
      if (file.exists) file.delete();
    }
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
        expired: Date.now() - r.created > 8 * 3600000,
        problem:
          Date.now() - r.created > 8 * 3600000
            ? 'Expired. Check service orders before taking a replacement.'
            : r.problem,
      }));
  }
  discard(o: Outlet, id: string) {
    if (this.syncing) throw Error('Wait for synchronization to finish.');
    store.runSync('DELETE FROM jobs WHERE id=? AND actor=? AND outlet=?', id, this.user.id, o.id);
    this.onChange();
  }
  enqueue(o: Outlet, row: any) {
    if (
      !replayable(
        { ...row, id: row.body.requestId, user: this.user.id, outlet: o.id },
        this.user,
        o,
      )
    )
      throw Error('Cannot save this order');
    store.runSync(
      'INSERT OR IGNORE INTO jobs VALUES (?,?,?,?,NULL,?)',
      row.body.requestId,
      this.user.id,
      o.id,
      JSON.stringify(row),
      Date.now(),
    );
    this.onChange();
  }
  async sync(o: Outlet, retry?: string) {
    if (this.syncing || this.closed) return;
    this.syncing = true;
    try {
      for (const row of this.jobs(o)) {
        if (
          row.expired ||
          !replayable(row, this.user, o) ||
          (retry ? row.id !== retry : !!row.problem)
        )
          continue;
        try {
          const result = await this.api(orders, row.body);
          if (!result?.number) throw Error('Check order status');
          store.runSync('DELETE FROM jobs WHERE id=? AND actor=?', row.id, this.user.id);
          this.onSynced(o, result.number);
        } catch (e) {
          if (!(e instanceof Failure) || e.status === 401 || e.status >= 500 || e.status === 429)
            break;
          store.runSync('UPDATE jobs SET problem=? WHERE id=?', message(e), row.id);
        }
        this.onChange();
      }
    } finally {
      this.syncing = false;
    }
  }
  onSynced = (_o: Outlet, _number: string) => {};
}
