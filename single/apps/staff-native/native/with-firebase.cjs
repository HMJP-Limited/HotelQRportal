const {
  withAndroidManifest,
  withAppBuildGradle,
  withMainApplication,
} = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');
module.exports = function firebase(config) {
  config = withAndroidManifest(config, (mod) => {
    const m = mod.modResults.manifest;
    const permissions = (m['uses-permission'] ??= []);
    if (!permissions.some((p) => p.$['android:name'] === 'android.permission.VIBRATE'))
      permissions.push({ $: { 'android:name': 'android.permission.VIBRATE' } });
    if (!permissions.some((p) => p.$['android:name'] === 'android.permission.POST_NOTIFICATIONS'))
      permissions.push({ $: { 'android:name': 'android.permission.POST_NOTIFICATIONS' } });
    const app = m.application[0];
    const services = (app.service ??= []);
    if (!services.some((s) => s.$['android:name'] === '.StaffMessagingService'))
      services.push({
        $: { 'android:name': '.StaffMessagingService', 'android:exported': 'false' },
        'intent-filter': [
          { action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }] },
        ],
      });
    const meta = (app['meta-data'] ??= []);
    for (const name of [
      'firebase_messaging_auto_init_enabled',
      'firebase_analytics_collection_enabled',
    ])
      if (!meta.some((item) => item.$['android:name'] === name))
        meta.push({ $: { 'android:name': name, 'android:value': 'false' } });
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    const file = mod.modResults;
    if (!file.contents.includes('com.google.firebase:firebase-messaging:'))
      file.contents +=
        "\ndependencies { implementation 'com.google.firebase:firebase-messaging:25.0.1' }\n";
    return mod;
  });
  return withMainApplication(config, (mod) => {
    const file = mod.modResults;
    for (const name of ['StaffMessagingService.java', 'StaffPush.java'])
      fs.copyFileSync(path.join(__dirname, name), path.join(path.dirname(file.path), name));
    const drawable = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/drawable');
    fs.mkdirSync(drawable, { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, 'staff_alert.xml'),
      path.join(drawable, 'staff_alert.xml'),
    );
    const anchor = 'PackageList(this).packages.apply {';
    if (!file.contents.includes(anchor)) throw Error('Check Android package registration');
    if (!file.contents.includes('add(StaffPush.Package())'))
      file.contents = file.contents.replace(
        anchor,
        anchor + '\n          add(StaffPush.Package())',
      );
    return mod;
  });
};
