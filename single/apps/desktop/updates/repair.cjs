const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// The renderer never supplies a path, argument, URL or checksum.
function repairLauncher({ resources, home, digest, blocked, confirm, launch, close }) {
  const file = path.join(resources, 'HotelQRRepair.exe');
  let running = false;
  async function check() {
    const reason = await blocked();
    if (reason) return reason;
    const markers = ['applying', 'restore.json', 'restore.json.tmp', 'result', 'pending.txt'];
    if (markers.some((name) => fs.existsSync(path.join(home, name))))
      return 'Finish the pending update or recovery before repairing.';
    try {
      if (
        fs.lstatSync(file).isFile() &&
        createHash('sha256').update(fs.readFileSync(file)).digest('hex') === digest
      )
        return '';
    } catch {
      // Use the same recovery advice for missing or unreadable binaries.
    }
    return 'Cannot verify the repair tool. Reinstall the matching signed setup from QR Admin.';
  }
  return async () => {
    if (running) return 'Repair is already starting.';
    running = true;
    try {
      const reason = await check();
      if (reason) return reason;
      if (!(await confirm())) return 'Repair cancelled.';
      const changed = await check();
      if (changed) return changed;
      if (await launch(file)) return 'Windows did not start repair. Check administrator approval.';
      // UAC can take time. Never close a profile that became busy meanwhile.
      const pending = await blocked();
      if (pending) return pending;
      close();
      return 'Starting Windows updater repair…';
    } finally {
      running = false;
    }
  };
}

module.exports = { repairLauncher };
