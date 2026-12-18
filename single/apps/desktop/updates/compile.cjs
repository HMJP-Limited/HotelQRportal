const fs = require('node:fs'),
  crypto = require('node:crypto'),
  path = require('node:path');
const dir = process.env.HQR_SIGN_DIR;
const ca = crypto
  .createPublicKey(fs.readFileSync(path.join(dir, 'manifest.pub')))
  .export({ format: 'jwk' });
if (ca.e !== 'AQAB') throw Error('RSA exponent');
const publisher = new crypto.X509Certificate(
  fs.readFileSync(path.join(dir, 'sign.crt')),
).fingerprint256
  .replace(/:/g, '')
  .toLowerCase();
fs.writeFileSync(
  process.argv[2],
  fs
    .readFileSync(path.join(__dirname, 'UpdateService.cs'), 'utf8')
    .replace('__PUBLISHER__', publisher)
    .replace('__MODULUS__', Buffer.from(ca.n, 'base64url').toString('base64')),
);
