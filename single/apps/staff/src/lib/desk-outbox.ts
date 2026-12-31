import type { Outbox } from './use-desk-continuity.js';
type Parcel = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; body: ArrayBuffer; id: string };
async function storage(scope: string, parcel?: Parcel, remove?: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('hotelqr-reception', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('pending');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<Parcel | undefined>((resolve, reject) => {
      const tx = db.transaction('pending', 'readwrite');
      const box = tx.objectStore('pending');
      const read = box.get(scope);
      read.onsuccess = () => {
        if (parcel) box.add(parcel, scope);
        else if (remove && read.result?.id === remove) box.delete(scope);
      };
      tx.onabort = () =>
        reject(new Error('Protected storage unavailable or another record is pending.'));
      tx.oncomplete = () => resolve(read.result);
    });
  } finally {
    db.close();
  }
}
const bytes = (v: string) => new TextEncoder().encode(v);
export const deskOutbox: Outbox = {
  async station() {
    const id = localStorage.getItem('desk.station') || crypto.randomUUID();
    localStorage.setItem('desk.station', id);
    return {
      proof: id,
      station: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(id))), (x) =>
        x.toString(16).padStart(2, '0'),
      ).join(''),
    };
  },
  async put(scope, text) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: bytes(scope) },
      key,
      bytes(text),
    );
    await storage(scope, { key, iv, body, id: JSON.parse(text).id });
  },
  async read(scope) {
    const item = await storage(scope);
    if (!item) return null;
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: item.iv, additionalData: bytes(scope) },
        item.key,
        item.body,
      ),
    );
  },
  async remove(scope, id) {
    await storage(scope, undefined, id);
  },
};
