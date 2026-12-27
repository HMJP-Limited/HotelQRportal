const {
  withAppBuildGradle,
  withMainApplication,
  withAndroidManifest,
} = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');
module.exports = function printer(config) {
  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('com.sunmi:printerlibrary:'))
      mod.modResults.contents +=
        "\ndependencies { implementation 'com.sunmi:printerlibrary:1.0.24' }\n";
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const queries = (manifest.queries ??= [{}]);
    const packages = (queries[0].package ??= []);
    if (!packages.some((q) => q.$['android:name'] === 'com.hotelqr.station'))
      packages.push({ $: { 'android:name': 'com.hotelqr.station' } });
    const permissions = (manifest['uses-permission'] ??= []);
    const services = (manifest.application[0].service ??= []);
    if (!services.some((s) => s.$['android:name'] === 'com.hotelqr.staffnative.QueueWorker'))
      services.push({
        $: {
          'android:name': 'com.hotelqr.staffnative.QueueWorker',
          'android:permission': 'android.permission.BIND_JOB_SERVICE',
          'android:exported': 'false',
        },
      });
    for (const name of [
      'RECEIVE_BOOT_COMPLETED',
      'com.hotelqr.station.MAINTAIN',
      'BLUETOOTH',
      'BLUETOOTH_CONNECT',
      'ACCESS_LOCAL_NETWORK',
    ]) {
      if (
        !permissions.some(
          (p) => p.$['android:name'] === (name.includes('.') ? name : 'android.permission.' + name),
        )
      )
        permissions.push({
          $: {
            'android:name': name.includes('.') ? name : 'android.permission.' + name,
            ...(name === 'BLUETOOTH' ? { 'android:maxSdkVersion': '30' } : {}),
          },
        });
    }
    return mod;
  });
  return withMainApplication(config, (mod) => {
    const app = mod.modResults;
    const anchor = 'PackageList(this).packages.apply {';
    if (!app.contents.includes(anchor))
      throw new Error('Review React package registration for this Android template');
    if (!app.contents.includes('add(HotelPackage())'))
      app.contents = app.contents.replace(anchor, anchor + '\n          add(HotelPackage())');
    fs.copyFileSync(
      path.join(__dirname, 'HotelPrinter.kt'),
      path.join(path.dirname(app.path), 'HotelPrinter.kt'),
    );
    const tones = path.resolve(__dirname, '../../staff/src/desktop/tones');
    const dest = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/assets/tones');
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(tones).filter((v) => v.endsWith('.wav')))
      fs.copyFileSync(path.join(tones, f), path.join(dest, Number(f.slice(0, 2)) + '.wav'));
    fs.copyFileSync(path.join(tones, 'credits.txt'), path.join(dest, 'credits.txt'));
    return mod;
  });
};
