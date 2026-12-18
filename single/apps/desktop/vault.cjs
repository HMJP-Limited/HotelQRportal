// SQLite stores only sealed values. AAD binds each ciphertext to its operator/record key.

const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
function openVault(filename, key) {
  const { DatabaseSync } = require('./package.json').legacy ? require('./legacy.cjs') : require('node:sqlite');
  const db = new DatabaseSync(filename);
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY, payload BLOB NOT NULL)',
  );
  const read = db.prepare('SELECT payload FROM records WHERE k=?');
  const put = db.prepare('INSERT OR REPLACE INTO records VALUES(?,?)');
  const remove = db.prepare('DELETE FROM records WHERE k=?');
  const list = db.prepare('SELECT k FROM records WHERE substr(k,1,length(?))=? ORDER BY k');
  // One SQLite statement is atomic on both SQLite and Legacy's snapshot adapter.
  const printStatements = [2, 3].map((n) =>
    db.prepare('INSERT OR REPLACE INTO records VALUES ' + Array(n).fill('(?,?)').join(',')),
  );
  function seal(k, v) {
    if (typeof v !== 'string' || Buffer.byteLength(v) > 4000000) throw Error('Invalid record');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(k));
    const bytes = Buffer.concat([cipher.update(v), cipher.final()]);
    return [k, Buffer.concat([iv, cipher.getAuthTag(), bytes])];
  }
  return function storage(op, k, v) {
    if (op === 'printBatch') {
      if (!Array.isArray(k) || ![2, 3].includes(k.length)) throw Error('Invalid print batch');
      const values = k.flatMap(([name, value]) => {
        if (typeof name !== 'string' || !/^(?:print|jobs|auto)\.[a-zA-Z0-9-]{1,64}$/.test(name))
          throw Error('Invalid print key');
        return seal(name, value);
      });
      printStatements[k.length - 2].run(...values);
      return true;
    }
    if (typeof k !== 'string' || !/^[a-zA-Z0-9._:-]{1,250}$/.test(k)) throw Error('Invalid key');
    if (op === 'keys') return list.all(k, k).map((r) => r.k);
    if (op === 'read') {
      const row = read.get(k);
      if (!row) return null;
      const b = Buffer.from(row.payload);
      const cipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      cipher.setAAD(Buffer.from(k));
      cipher.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString();
    }
    if (op !== 'write') throw Error('Unsupported operation');
    if (v === null) {
      remove.run(k);
      return true;
    }
    put.run(...seal(k, v));
    return true;
  };
}
module.exports = { openVault };
