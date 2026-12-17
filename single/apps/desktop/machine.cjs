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
module.exports = { bindComputer };
