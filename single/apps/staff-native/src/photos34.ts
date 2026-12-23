import { Directory, File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { origin, type Client } from './client';
import type { Outlet } from './policy';
import { productImageUrl } from '../../staff/src/features/management/product-image-url';

const folder = () => new Directory(Paths.cache, 'menu34');
const pathFor = (value?: string) => {
  const url = productImageUrl(value);
  return url && /^\/api\/v1\/catalog\/images\/[a-f0-9-]{36}\/[a-f0-9]{64}\.webp$/.test(url)
    ? url
    : undefined;
};
const filename = (path: string) => path.slice(-69);
const working = new Map<string, Promise<void>>();
const cap = 128 * 1024 * 1024;
export function productPhoto(value: string | undefined, offline: boolean) {
  const path = pathFor(value);
  if (path && offline) {
    try {
      const file = new File(folder(), filename(path));
      if (file.exists) return file.uri;
    } catch {
      /* optional cache */
    }
  }
  return value?.startsWith('/') ? origin + value : value;
}
export function cachePhotos(c: Client, o: Outlet, items: { imageUrl?: string }[], force = false) {
  const key = c.user.id + ':' + o.id;
  const active = working.get(key);
  if (active) return active;
  const urls = [...new Set(items.map((i) => pathFor(i.imageUrl)).filter((p): p is string => !!p))];
  const prior = c.read(o, 'photo-cache');
  const signature = urls
    .map((p) => filename(p))
    .sort()
    .join(',');
  if (
    !force &&
    prior?.signature === signature &&
    Date.now() - prior.at < 600000 &&
    Date.now() >= prior.at
  )
    return;
  const task = async () => {
    const dir = folder();
    dir.create({ intermediates: true, idempotent: true });
    const live = () =>
      !c.closed && !c.paused && Date.now() < c.deadline && c.outlets.some((v) => v.id === o.id);
    const wanted = new Set(urls.map(filename));
    let used = 0,
      done = 0,
      saved = 0,
      index = 0;
    const old: File[] = [];
    for (const file of dir.list()) {
      if (!(file instanceof File)) continue;
      if (file.name.endsWith('.tmp')) {
        if (Date.now() - (file.modificationTime ?? 0) > 3600000) file.delete();
        continue;
      }
      if (!wanted.has(file.name)) old.push(file);
      used += file.size;
    }
    old.sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
    const report = () =>
      c.save(o, 'photo-cache', {
        at: Date.now(),
        done,
        saved,
        total: urls.length,
        signature: done === urls.length ? signature : '',
      });
    report();
    const worker = async () => {
      while (index < urls.length && live()) {
        const url = urls[index++]!,
          file = new File(dir, filename(url)),
          temp = new File(dir, Crypto.randomUUID() + '.tmp');
        try {
          if (file.exists && file.size) {
            saved++;
            continue;
          }
          if (Paths.availableDiskSpace < 100 * 1024 * 1024) break;
          const controller = new AbortController(),
            timer = setTimeout(() => controller.abort(), 12000);
          let bytes: Uint8Array<ArrayBuffer>;
          try {
            const r = await fetch(origin + url, {
              signal: controller.signal,
              credentials: 'omit',
              redirect: 'error',
            });
            if (!r.ok || Number(r.headers.get('content-length')) > 3000000) continue;
            bytes = new Uint8Array(await r.arrayBuffer());
          } finally {
            clearTimeout(timer);
          }
          if (!bytes.length || bytes.length > 3000000) continue;
          const digest = Array.from(
            new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)),
          )
            .map((x) => x.toString(16).padStart(2, '0'))
            .join('');
          if (!live() || digest + '.webp' !== file.name) continue;
          while (used + bytes.length > cap && old.length) {
            const stale = old.pop()!;
            used -= stale.size;
            stale.delete();
          }
          if (used + bytes.length > cap) continue;
          temp.create();
          temp.write(bytes);
          temp.move(file);
          used += bytes.length;
          saved++;
        } catch {
          /* optional images never block sales */
        } finally {
          if (temp.uri.endsWith('.tmp') && temp.exists) temp.delete();
          done++;
          if (live() && done % 12 === 0) report();
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (live()) {
      report();
      c.onChange();
    }
  };
  const run = task()
    .catch(() => {})
    .finally(() => working.delete(key));
  working.set(key, run);
  return run;
}
