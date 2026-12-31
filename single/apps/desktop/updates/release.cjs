const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict');
const [folder, channel, notes, dest] = process.argv.slice(2);
const key = process.env.HQR_SIGN_DIR;
const files = fs.readdirSync(folder).filter((n) => n.endsWith('.exe'));
assert.equal(files.length, 1);
const [name, version] = /^HotelQR-POS-([0-9.rc-]+(?:-legacy)?)-AllUsers-x64\.exe$/.exec(files[0]);
assert(
  ['pilot', 'stable', 'emergency'].includes(channel) &&
    (!version.includes('-rc.') || channel === 'pilot'),
);
assert(notes.length && notes.length <= 500);
const file = path.join(folder, name);
const cert = new crypto.X509Certificate(fs.readFileSync(path.join(key, 'sign.crt')));
require('node:child_process').execFileSync('osslsigncode', [
  'verify',
  '-CAfile',
  path.join(key, 'root.crt'),
  '-in',
  file,
]);
const [app, archive, helper] = fs
  .readFileSync(path.join(folder, 'payload.sha256'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.slice(0, 64));
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const issued = Math.floor(Date.now() / 1000);
const bytes = Buffer.from(
  JSON.stringify({
    version,
    channel,
    notes,
    product: 'HotelQR POS',
    platform: version.endsWith('-legacy') ? 'win7-x64' : 'win-x64',
    sha256,
    size: fs.statSync(file).size,
    app,
    archive,
    helper,
    issued,
    expires: Math.min(issued + 365 * 86400, Date.parse(cert.validTo) / 1000),
    publisher: cert.fingerprint256.replaceAll(':', '').toLowerCase(),
  }),
);
const signature = crypto.sign('sha256', bytes, {
  key: fs.readFileSync(path.join(key, 'manifest.key')),
  passphrase: fs.readFileSync(path.join(key, 'manifest.pw'), 'utf8').trim(),
});
assert(crypto.verify('sha256', bytes, fs.readFileSync(path.join(key, 'manifest.pub')), signature));
fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
fs.copyFileSync(file, path.join(dest, sha256 + '.tmp'));
fs.chmodSync(path.join(dest, sha256 + '.tmp'), 0o644);
fs.renameSync(path.join(dest, sha256 + '.tmp'), path.join(dest, sha256 + '.exe'));
fs.writeFileSync(path.join(dest, sha256 + '.name'), require('./origin.cjs').downloadName(version), { mode: 0o644 });
fs.chmodSync(path.join(dest, sha256 + '.name'), 0o644);
fs.writeFileSync(
  path.join(folder, 'release.json'),
  JSON.stringify({ data: bytes.toString('base64'), signature: signature.toString('base64') }),
);
console.log(version, sha256);
