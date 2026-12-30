import { capturedTime, syncPunches } from './commission-tools';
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
      .sort((a, b) => capturedTime(a) - capturedTime(b));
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
        const { submitted, held } = await syncPunches(pending(), async (key) => {
          const saved = JSON.parse(localStorage.getItem(key)!);
          if (!saved) throw Error('Missing punch');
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
        });
        set(
          submitted +
            ' submitted for review' +
            (held
              ? ' · ' + held + ' retained. Retry online or ask a supervisor to reconcile.'
              : ''),
        );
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
      {queued > 0 && (
        <section role="status">
          <p>
            Keep this device and browser data until submission is confirmed. Open People &amp;
            Payroll on the same device to sync.
          </p>
          {pending().map((key) => {
            const captured = capturedTime(key);
            const hours = Math.floor((Date.now() - captured) / 3600000);
            return (
              <p key={key}>
                {captured ? new Date(captured).toLocaleString() : 'Unreadable record'} ·{' '}
                {hours >= 168
                  ? 'Expired · ask your supervisor to reconcile'
                  : hours >= 144
                    ? 'Submit within 24 hours'
                    : 'Awaiting submission'}
              </p>
            );
          })}
        </section>
      )}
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

export function StationCode() {
  const [pin, setPin] = useState('');
  const [error, show] = useState('');
  type Scanner = new (options: { formats: string[] }) => {
    detect: (image: ImageBitmap) => Promise<{ rawValue: string }[]>;
  };
  const Detector = (globalThis as typeof globalThis & { BarcodeDetector?: Scanner })
    .BarcodeDetector;
  return (
    <>
      <label>
        Station PIN (when required)
        <input
          name="station"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          inputMode="numeric"
          pattern="[0-9]{8}"
        />
      </label>
      {Detector && (
        <label>
          Scan station QR
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setPin('');
              show('');
              try {
                if (file.size > 12000000) throw Error();
                const image = await createImageBitmap(file);
                try {
                  const codes = await new Detector({ formats: ['qr_code'] }).detect(image);
                  if (codes.length !== 1 || !/^\d{8}$/.test(codes[0]!.rawValue)) throw Error();
                  setPin(codes[0]!.rawValue);
                } finally {
                  image.close();
                }
              } catch {
                show('Could not read a station QR. Enter the eight-digit PIN.');
              }
            }}
          />
        </label>
      )}
      {error && <span role="alert">{error}</span>}
    </>
  );
}
