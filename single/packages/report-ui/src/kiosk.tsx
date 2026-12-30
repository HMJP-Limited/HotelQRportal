import { useState } from 'react';
type Fields = Record<string, string>;
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
async function keys() {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const req = indexedDB.open('ladylynx-attendance', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  const fresh = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ]);
  return new Promise<CryptoKeyPair>((ok, no) => {
    const tx = db.transaction('keys', 'readwrite'),
      store = tx.objectStore('keys'),
      get = store.get('device');
    get.onsuccess = () => {
      if (!get.result) store.put(fresh, 'device');
    };
    tx.oncomplete = () => {
      db.close();
      ok(get.result || fresh);
    };
    tx.onabort = () => no(tx.error);
  });
}
export function Kiosk({
  employee,
  send,
}: {
  employee: string;
  send: (id: string, fields: Fields) => Promise<void>;
}) {
  const [msg, set] = useState(''),
    [busy, wait] = useState(false);
  const prefix = 'attendance:' + employee + ':';
  const pending=()=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort((a,b)=>Number(JSON.parse(localStorage.getItem(a)!).captured)-Number(JSON.parse(localStorage.getItem(b)!).captured))
 const [queued,refresh]=useState(()=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)).length)
 async function act(action: string) {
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
          const fields = JSON.parse(localStorage.getItem(key)!);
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
      localStorage.setItem(
        prefix + reference,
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
      );
      set(action + ' saved locally. Submit when connected.');
    } catch (e) {
      set((e as Error).message);
    } finally {
      refresh(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).length)
 wait(false);
    }
  }
  return (
    <details>
      <summary>Offline attendance</summary>
      <strong>{queued} punches saved on this device</strong><p>
        Use only on an approved device. Capture stores your location and time on this device until
        submitted. Submit within seven days. HR must confirm working hours.
      </p>
      {Object.entries({
        key: 'Show device key',
        IN: 'Save arrival',
        OUT: 'Save departure',
        sync: 'Submit saved punches',
      }).map(([k, label]) => (
        <button key={k} disabled={busy} type="button" onClick={() => act(k)}>
          {label}
        </button>
      ))}
      <output style={{ overflowWrap: 'anywhere' }}>{msg}</output>
    </details>
  );
}
