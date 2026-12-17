const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const [previous, candidate, directory] = process.argv.slice(2);
const signing = process.env.HQR_SIGN_DIR;
function artifact(file) {
 const name=path.basename(file);
 const [,version,sequence]=/^HotelQR-POS-(1\.0\.0-rc\.(\d{1,5}))-AllUsers-x64\.exe$/.exec(name);
 const bytes=fs.readFileSync(file);
 return {name,version,sequence:Number(sequence),length:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
}
const target=artifact(candidate), recovery=artifact(previous);
assert.equal(target.version,require('../package.json').version);
assert.ok(target.sequence>recovery.sequence);
const certificate=new crypto.X509Certificate(fs.readFileSync(path.join(signing,'sign.crt')));
const now=Date.now();
const expires=now+14*86400000;
assert.ok(now>=Date.parse(certificate.validFrom)&&expires<Date.parse(certificate.validTo));
const payload=Buffer.from(JSON.stringify({product:'HotelQR POS',platform:'win-x64',channel:'pilot',issued:now,expires,target,recovery}));
const signature=crypto.sign('sha256',payload,{key:fs.readFileSync(path.join(signing,'sign.key')),passphrase:fs.readFileSync(path.join(signing,'passfile'),'utf8').trimEnd()});
assert.ok(crypto.verify('sha256',payload,certificate.publicKey,signature));
fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,'pilot.json'),payload);
fs.writeFileSync(path.join(directory,'pilot.sig'),signature);
fs.writeFileSync(path.join(directory,'Update-HotelQR.ps1'),fs.readFileSync(path.join(__dirname,'Update-HotelQR.ps1'),'utf8').replace('__CERT__',certificate.raw.toString('base64')));
