const fs = require('node:fs');
const path = require('node:path');
const pending =
  /^hotelqr\.(?:assisted\.pending|cash\.pending|finance|outbox|check\.part|kds\.offline-actions)\./;
function guardedVault(store, profile) {
  const marker = path.join(profile, 'pending-work');
  const mark = () => fs.writeFileSync(marker, '1');
  function reconcile() {
    const review = store('keys', 'jobs.').some(
      (key) =>
        key.startsWith('jobs.') &&
        JSON.parse(store('read', key) || '[]').some((j) => j.state === 'check output'),
    );
    if (
      review ||
      store('keys', 'hotelqr.').some((key) => {
        if (!pending.test(key)) return false;
        const data = store('read', key);
        if ([null, '', 'null', '[]', '{}'].includes(data)) return false;
        if (key.startsWith('hotelqr.finance.')) {
          try {
            const result = JSON.parse(data)?.result;
            return !result?.shiftId && result?.resolved !== true;
          } catch {
            return true;
          }
        }
        if (key.startsWith('hotelqr.outbox.')) {
          try {
            const row = JSON.parse(data);
            if (typeof row?.number === 'string' && row.number.trim() && !row.failure) return false;
          } catch {
            /* Keep the update hold for damaged records. */
          }
        }
        return true;
      })
    )
      mark();
    else fs.rmSync(marker, { force: true });
  }
  reconcile();
  return (op, key, value) => {
    if (op !== 'printBatch' && (op !== 'write' || !(pending.test(key) || key.startsWith('jobs.'))))
      return store(op, key, value);
    mark();
    const result = store(op, key, value);
    reconcile();
    return result;
  };
}
module.exports = { guardedVault };
