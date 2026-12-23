import { it, vi, expect, afterEach } from 'vitest';
import { prepare, unlock, offlineProfiles, clearGrant } from './src/offline32';
import { cachePhotos, productPhoto } from './src/photos34';
import type { Client } from './src/client';
const store = vi.hoisted(() => new Map<string, string>());
const disk = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock('expo-secure-store', () => ({
  setItem: (k: string, v: string) => store.set(k, v),
  getItem: (k: string) => store.get(k),
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => crypto.randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_: string, s: string) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
    ).join(','),
  digest: (k: string, b: BufferSource) => crypto.subtle.digest(k, b),
}));
vi.mock('./src/client', () => ({
  origin: 'https://staff.example',
  Client: class {
    constructor(opts: object) {
      Object.assign(this, opts);
    }
  },
}));
vi.mock('expo-file-system', () => {
  class File {
    constructor(
      public parent: unknown,
      public name: string,
    ) {}
    get uri() {
      return 'file:///cache/' + this.name;
    }
    get size() {
      return disk.get(this.name)?.length ?? 0;
    }
    get exists() {
      return disk.has(this.name);
    }
    create() {
      disk.set(this.name, new Uint8Array());
    }
    write(bytes: Uint8Array) {
      disk.set(this.name, bytes);
    }
    move(f: File) {
      disk.set(f.name, disk.get(this.name)!);
      this.delete();
      this.name = f.name;
    }
    delete() {
      disk.delete(this.name);
    }
  }
  return {
    File,
    Directory: class {
      create() {}
      list() {
        return Array.from(disk.keys(), (n) => new File(this, n));
      }
    },
    Paths: { cache: 'cache', availableDiskSpace: 200000000 },
  };
});
const o = { id: 'pool', nameI18n: { en: 'Pool' }, propertyId: 'p', isAcceptingOrders: true };
const session = (id: string, station = 'station') =>
  ({
    user: { id, name: id, roles: [{ propertyId: 'p', outletId: 'pool', role: 'cashier' }] },
    profile: { cash: true, outletId: o.id, station },
    outlets: [o],
    deadline: Date.now() + 60000,
    save: vi.fn(),
    read: vi.fn(),
    onChange: vi.fn(),
  }) as unknown as Client;
afterEach(() => {
  store.clear();
  disk.clear();
  vi.unstubAllGlobals();
});
it('keeps separate offline PINs through a staff switch, limits failures to the operator and clears stale station assignments', async () => {
  await prepare(session('first'), 'one', '111111');
  await prepare(session('second'), 'two', '222222');
  expect(offlineProfiles()).toHaveLength(2);
  for (let n = 0; n < 5; n++) await expect(unlock('one', '222222')).rejects.toThrow();
  expect(offlineProfiles().map((r) => r.id)).toEqual(['two']);
  expect((await unlock('two', '222222')).outlets).toEqual([o]);
  await prepare(session('third', 'next'), 'three', '333333');
  expect(offlineProfiles().map((r) => r.id)).toEqual(['three']);
  clearGrant('three');
  expect(offlineProfiles()).toHaveLength(0);
});
it('restores an eligible operator on the fifth valid attempt', async () => {
  await prepare(session('first'), 'one', '111111');
  for (let n = 0; n < 4; n++) await expect(unlock('one', '000000')).rejects.toThrow();
  const c = await unlock('one', '111111');
  expect(c.user.id).toEqual('first');
  expect(c.localOnly).toBe(true);
});
it('uses verified hotel images after disconnect and excludes invalid and remote photos', async () => {
  const bytes = new TextEncoder().encode('menu photo');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
  const path = '/api/v1/catalog/images/' + crypto.randomUUID() + '/';
  const ok = path + hash + '.webp',
    bad = path + 'f'.repeat(64) + '.webp';
  const fetch = vi.fn(async () => new Response(bytes));
  vi.stubGlobal('fetch', fetch);
  const c = session('one');
  await cachePhotos(
    c,
    o,
    [ok, ok, bad, 'https://example.org/a.jpg'].map((imageUrl) => ({ imageUrl })),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(disk.size).toBe(1);
  expect(productPhoto(ok, true)).toBe('file:///cache/' + hash + '.webp');
  expect(productPhoto(bad, true)).not.toContain('file:');
  expect(c.save).toHaveBeenLastCalledWith(
    o,
    'photo-cache',
    expect.objectContaining({ done: 2, total: 2, saved: 1 }),
  );
});
