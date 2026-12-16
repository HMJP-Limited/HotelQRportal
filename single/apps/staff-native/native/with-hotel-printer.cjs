const { withMainApplication, withAndroidManifest } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');
module.exports = function printer(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const permissions = (manifest['uses-permission'] ??= []);
    for (const name of ['BLUETOOTH', 'BLUETOOTH_CONNECT', 'ACCESS_LOCAL_NETWORK']) {
      if (!permissions.some((p) => p.$['android:name'] === 'android.permission.' + name))
        permissions.push({
          $: {
            'android:name': 'android.permission.' + name,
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
    return mod;
  });
};
