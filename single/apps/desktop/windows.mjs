import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createPackage, getRawHeader } from '@electron/asar';
import { flipFuses, FuseVersion, FuseV1Options as options } from '@electron/fuses';
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';
const exePath = 'win/HotelQR POS.exe';
const archive = 'win/resources/app.asar';
await createPackage('app', archive);
const hash = createHash('sha256').update(getRawHeader(archive).headerString).digest('hex');
const exe = NtExecutable.from(fs.readFileSync('win/electron.exe'), { ignoreCert: true });
const res = NtExecutableResource.from(exe);
res.entries.push({
  type: 'INTEGRITY',
  id: 'ELECTRONASAR',
  lang: 1033,
  codepage: 1200,
  bin: Uint8Array.from(
    Buffer.from(JSON.stringify([{ file: 'resources\\app.asar', alg: 'sha256', value: hash }])),
  ).buffer,
});
const icon = Data.IconFile.from(fs.readFileSync('hotel.ico'));
for (const group of Resource.IconGroupEntry.fromEntries(res.entries))
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    icon.icons.map((item) => item.data),
  );
const { version } = JSON.parse(fs.readFileSync('app/package.json', 'utf8'));
const [major, minor, patch] = version.split('-')[0].split('.').map(Number);
// Keep the Windows build sequence monotonic after RC7 (1.0.0.8).
const build = version.includes('-rc.')
  ? parseInt(version.split('-rc.')[1], 10) +
    (parseInt(version.split('-rc.')[1], 10) > 48 || version.includes('-rc.48.10') ? 11 : version.includes('-rc.48.9') ? 10 : version.includes('-rc.48.8') ? 9 : version.includes('-rc.48.7') ? 8 : version.includes('-rc.48.6') ? 7 : version.includes('-rc.48.5') ? 6 : version.includes('-rc.48.4') ? 5 : version.includes('-rc.48.3') ? 4 : version.includes('-rc.48.2') ? 3 : version.includes('-rc.48.1') ? 2 : 1)
  : 65535;
for (const vi of Resource.VersionInfo.fromEntries(res.entries)) {
  vi.setFileVersion(major, minor, patch, build, 1033);
  vi.setProductVersion(major, minor, patch, build, 1033);
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      ProductName: 'HotelQR POS',
      ProductVersion: version,
      CompanyName: 'HotelQR',
      FileDescription: 'HotelQR Staff POS',
      OriginalFilename: 'HotelQR POS.exe',
      InternalName: 'HotelQR POS',
    },
  );
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
fs.unlinkSync('win/electron.exe');
fs.unlinkSync('win/resources/default_app.asar');
await flipFuses(exePath, {
  version: FuseVersion.V1,
  [options.RunAsNode]: false,
  [options.EnableCookieEncryption]: true,
  [options.EnableNodeOptionsEnvironmentVariable]: false,
  [options.EnableNodeCliInspectArguments]: false,
  [options.EnableEmbeddedAsarIntegrityValidation]: true,
  [options.OnlyLoadAppFromAsar]: true,
});
console.log('Packaged ASAR header SHA-256', hash);
