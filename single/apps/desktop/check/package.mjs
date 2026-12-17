// Run in a clean staging folder with the verified installer extracted to win/.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createPackage, getRawHeader, extractAll } from '@electron/asar';
import { NtExecutable, NtExecutableResource } from 'resedit';
const archive = 'win/resources/app.asar';
const exePath = 'win/HotelQR POS.exe';
const hash = () => createHash('sha256').update(getRawHeader(archive).headerString).digest('hex');
const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = NtExecutableResource.from(exe);
const entry = res.entries.find((e) => e.id === 'ELECTRONASAR');
const integrity = JSON.parse(Buffer.from(entry.bin).toString());
if (integrity[0].value !== hash()) throw Error('Release integrity check failed');
extractAll(archive, 'app');
fs.copyFileSync('run.cjs', 'app/run.cjs');
let code = fs.readFileSync('app/main.cjs', 'utf8');
function replace(needle, replacement) {
  if (code.split(needle).length !== 2) throw Error('Unexpected POS entry point');
  code = code.replace(needle, replacement);
}
replace("const practice = process.argv.includes('--practice');", 'const practice = true;');
replace(
  "if (practice) app.setPath('userData', path.join(app.getPath('appData'), 'HotelQR Practice'));",
  `const profile=fs.mkdtempSync(path.join(app.getPath('temp'),'HotelQR-Check-'));
app.setPath('userData',profile);
if(process.platform==='linux' && !app.isPackaged) process.env.HQR_TEST_PROFILE=profile;
app.on('quit',()=>{try{fs.rmSync(profile,{recursive:true,force:true})}catch{}});`,
);
replace(
  "  await win.loadURL(origin + '/login');\n}",
  "  await win.loadURL(origin + '/login');\n  await require('./run.cjs').run(win);\n}",
);
const marker = '    .catch((err) => {';
if (!code.includes(marker)) throw Error('Unexpected startup handler');
code =
  code.slice(0, code.indexOf(marker)) +
  "    .catch(() => require('./run.cjs').finish(win,'Starting the protected workspace'));\n}\n";
fs.writeFileSync('app/main.cjs', code);
await createPackage('app', archive);
integrity[0].value = hash();
entry.bin = Uint8Array.from(Buffer.from(JSON.stringify(integrity))).buffer;
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('Practice only', hash());
