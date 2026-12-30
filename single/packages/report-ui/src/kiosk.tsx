import { useEffect, useRef, useState } from 'react';
type Fields = Record<string, string>;
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
async function keys<T = CryptoKeyPair>(name = 'device') {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const req = indexedDB.open('ladylynx-attendance', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  const fresh =
    name === 'queue'
      ? await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
          'encrypt',
          'decrypt',
        ])
      : await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
          'sign',
          'verify',
        ]);
  return new Promise<T>((ok, no) => {
    const tx = db.transaction('keys', 'readwrite'),
      store = tx.objectStore('keys'),
      get = store.get(name);
    get.onsuccess = () => {
      if (!get.result) store.put(fresh, name);
    };
    tx.oncomplete = () => {
      db.close();
      ok(get.result || fresh);
    };
    tx.onabort = () => no(tx.error);
  });
}
export function Kiosk({
  standalone = false,
  employee,
  send,
}: {
  standalone?: boolean;
  employee: string;
  send: (id: string, fields: Fields) => Promise<void>;
}) {
  const [msg, set] = useState(''),
    [busy, wait] = useState(false);
  const prefix = 'attendance:' + employee + ':';
  const pending = () =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .sort(
        (a, b) =>
          Number(JSON.parse(localStorage.getItem(a)!).captured) -
          Number(JSON.parse(localStorage.getItem(b)!).captured),
      );
  const [queued, refresh] = useState(
    () => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).length,
  );
  const locked = useRef(false);
  useEffect(() => {
    if (standalone) return;
    const sync = () => {
      if (pending().length) void act('sync');
    };
    window.addEventListener('online', sync);
    if (navigator.onLine) sync();
    return () => window.removeEventListener('online', sync);
  }, [employee, standalone]);
  async function act(action: string) {
    if (locked.current) return;
    locked.current = true;
    wait(true);
    try {
      const pair = await keys(),
        stationKey = b64(await crypto.subtle.exportKey('spki', pair.publicKey));
      if (action === 'key') {
        set(stationKey);
        return;
      }
      if (action === 'sync') {
        let count = 0;
        for (const key of pending()) {
          const saved = JSON.parse(localStorage.getItem(key)!);
          if (!saved) continue;
          const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
          const fields = saved.cipher
            ? JSON.parse(
                new TextDecoder().decode(
                  await crypto.subtle.decrypt(
                    {
                      name: 'AES-GCM',
                      iv: bytes(saved.iv),
                      additionalData: new TextEncoder().encode(key),
                    },
                    await keys<CryptoKey>('queue'),
                    bytes(saved.cipher),
                  ),
                ),
              )
            : saved;
          await send(fields.reference, fields);
          localStorage.removeItem(key);
          count++;
        }
        set(count + ' submitted for review');
        return;
      }
      const { coords } = await new Promise<GeolocationPosition>((ok, no) =>
        navigator.geolocation.getCurrentPosition(ok, no, {
          enableHighAccuracy: true,
          timeout: 15000,
        }),
      );
      const captured = String(Date.now()),
        latitude = String(coords.latitude),
        longitude = String(coords.longitude),
        accuracy = String(coords.accuracy),
        reference = crypto.randomUUID();
      const payload = JSON.stringify([
        employee,
        captured,
        action,
        latitude,
        longitude,
        accuracy,
        reference,
      ]);
      const proof = b64(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          new TextEncoder().encode(payload),
        ),
      );
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = prefix + reference;
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(key) },
        await keys<CryptoKey>('queue'),
        new TextEncoder().encode(
          JSON.stringify({
            stationKey,
            captured,
            direction: action,
            latitude,
            longitude,
            accuracy,
            reference,
            proof,
          }),
        ),
      );
      localStorage.setItem(
        key,
        JSON.stringify({ captured, iv: b64(iv.buffer), cipher: b64(cipher) }),
      );
      set(action + ' saved locally. Submit when connected.');
    } catch (e) {
      set((e as Error).message);
    } finally {
      refresh(Object.keys(localStorage).filter((k) => k.startsWith(prefix)).length);
      locked.current = false;
      wait(false);
    }
  }
  return (
    <details open={standalone || undefined}>
      <summary>Offline attendance</summary>
      <strong>{queued} punches saved on this device</strong>
      <p>
        Use only on an approved device. Capture stores your location and time on this device until
        submitted. Submit within seven days. HR must confirm working hours.
      </p>
      {!standalone && location.protocol === 'https:' && (
        <a href={'/attendance/index.html#' + employee} target="_blank" rel="noreferrer">
          Set up offline attendance on this device
        </a>
      )}
      {Object.entries({
        key: 'Show device key',
        IN: 'Save arrival',
        OUT: 'Save departure',
        sync: 'Submit saved punches',
      })
        .filter(([k]) =>
          standalone ? k !== 'sync' : location.protocol !== 'https:' || k === 'sync' || k === 'key',
        )
        .map(([k, label]) => (
          <button key={k} disabled={busy} type="button" onClick={() => act(k)}>
            {label}
          </button>
        ))}
      <output style={{ overflowWrap: 'anywhere' }}>{msg}</output>
    </details>
  );
}
