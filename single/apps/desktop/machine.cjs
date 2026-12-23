const { execFileSync } = require('node:child_process');
const path = require('node:path');

function windowsIdentity() {
  return execFileSync(path.join(process.resourcesPath, 'HotelQRDevice.exe'), ['read'], {
    windowsHide: true,
    timeout: 15000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

// Share only the server's device identifier. Never copy a profile's cookie store.
async function bindComputer(cookies, origin, read = windowsIdentity) {
  const bytes = read();
  if (!Buffer.isBuffer(bytes) || bytes.length !== 32) throw Error('Invalid machine registration');
  try {
    await cookies.set({
      url: origin,
      name: '__Host-hqr_staff_device',
      value: bytes.toString('base64url'),
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
    });
  } finally {
    bytes.fill(0);
  }
}
// The refresh cookie may be cleared at sign-out. Restore only the machine
// identity if the device cookie was lost, never a staff session.
async function ensureComputer(cookies, origin, expected, read = windowsIdentity) {
  const current = async () => {
    const [device] = await cookies.get({ url: origin, name: '__Host-hqr_staff_device' });
    return device?.value;
  };
  if (expected && (await current()) === expected) return;
  await bindComputer(cookies, origin, read);
  if (!expected || (await current()) !== expected) throw Error('Terminal registration changed');
}
module.exports = { bindComputer, ensureComputer };
