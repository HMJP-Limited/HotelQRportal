const fs = require('node:fs');
const path = require('node:path');
const pending =
  /^hotelqr\.(?:assisted\.pending|cash\.pending|outbox|check\.part|kds\.offline-actions)\./;
function guardedVault(store, profile) {
  const marker = path.join(profile, 'pending-work');
  const mark = () => fs.writeFileSync(marker, '1');
  function reconcile() {
    if (
      store('keys', 'hotelqr.').some(
        (key) => pending.test(key) && ![null, '', 'null', '[]', '{}'].includes(store('read', key)),
      )
    )
      mark();
    else fs.rmSync(marker, { force: true });
  }
  reconcile();
  return (op, key, value) => {
    if (op !== 'write' || !pending.test(key)) return store(op, key, value);
    mark();
    const result = store(op, key, value);
    reconcile();
    return result;
  };
}
module.exports = { guardedVault };
