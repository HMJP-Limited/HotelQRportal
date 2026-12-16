# HotelQR Native · Background notifications

Pilot 4 supports the in-app inbox and foreground sound. Background delivery requires an Android build linked to a hotel-owned Expo project and Firebase app. The existing pilot has no Firebase configuration. Changing an API environment variable alone cannot activate it.

The hotel API sends generic notifications through Expo to Firebase Cloud Messaging (FCM) on Android. The signed-in app fetches the actual queue after unlocking. No guest names, amounts or order numbers are sent in the push. Read status syncs by staff member, outlet, event type and order. The bell counts the selected outlet's unread work.

## 1. Prepare the release

Use a clean checkout of the mobile release, a hotel-managed Expo account and an approved test environment. Install Node and pnpm at the versions pinned by the workspace. From the repository root run

```sh
cd single
pnpm install --frozen-lockfile
cd apps/staff-native
npx eas-cli@latest login
npx eas-cli@latest whoami
```

Create or select the project **hotelqr-native** under the hotel's organization on [Expo](https://expo.dev/). Copy its owner slug and project UUID from project settings. Set the following values locally, replacing each example.

```sh
export EXPO_OWNER='your-expo-organization'
export EAS_PROJECT_ID='your-expo-project-uuid'
export EXPO_PUBLIC_STAFF_ORIGIN='https://your-staging-staff-host.example.org'
npx eas-cli@latest project:info
```

Check the output for the expected owner and project ID. The Expo UUID is different from the Firebase project ID. The staff origin must point to a working HTTPS staff site. Omitting it uses the live hotel by default.

## 2. Register Android with Firebase

1. Open [Firebase Console](https://console.firebase.google.com/) and create or select the hotel's project. In project settings add an Android app with the exact package **com.hotelqr.staffnative**.
2. Download its Android client configuration **google-services.json**. Keep the local file outside Git. Set `GOOGLE_SERVICES_JSON` to its absolute path for local configuration and builds.
3. In the linked Google Cloud project, enable the Firebase Cloud Messaging API (HTTP v1). Create a dedicated service account with the Firebase Cloud Messaging API Admin role for this Firebase project. Generate its private JSON key in a controlled environment. If organization policy blocks key creation, involve the organization's cloud administrator.
4. From the native app directory run `npx eas-cli@latest credentials -p android`. Select the build profile, **Google Service Account**, then the option for managing the **Push Notifications (FCM V1)** key. Upload the service account private key. Check that the selected app identifier and Firebase project match. Verify both profiles before release.

Use the private key only in the EAS credentials manager. Never embed it in an app, paste it into chat or set it as GOOGLE_SERVICES_JSON. Store any recovery copy in the hotel's secrets vault and remove temporary copies securely. See [Expo's FCM v1 guide](https://docs.expo.dev/push-notifications/fcm-credentials/).

## 3. Configure the EAS build environments

In Expo project settings, open **Environment variables**. Set the values in both **preview** and **production**. The build profiles in eas.json explicitly select these environments.

| Variable | Type | Value |
| --- | --- | --- |
| EXPO_OWNER | Plain text | Expo organization slug |
| EAS_PROJECT_ID | Plain text | Expo project's UUID |
| GOOGLE_SERVICES_JSON | File, secret | Android client google-services.json for this package |
| EXPO_PUBLIC_STAFF_ORIGIN | Plain text | Staging staff HTTPS origin for preview, approved live staff origin for production |

For local configuration run the following with the actual client file path. Check the owner, project ID, package, Android client file and staff origin before building. Avoid local shell values that override the intended build environment.

```sh
export GOOGLE_SERVICES_JSON='/secure/path/google-services.json'
pnpm exec expo config --type public
```

Expo supplies a temporary file path to the remote builder. Keep Android and iOS generated directories out of the clean checkout so Expo prebuild applies the plugins. See [EAS environment variables](https://docs.expo.dev/eas/environment-variables/manage/).

## 4. Release the matching API

Back up the target database. Review pending migrations, including **20261216150000_mobile_inbox**, and follow the hotel's release process. From single/apps/api with the correct deployment credentials, apply `pnpm exec prisma migrate deploy`. Generate the Prisma client during the API build and release the matching API. Confirm the new inbox endpoint and paged payment feed work before rollout. Earlier servers may keep reads local and limit payment results.

Allow outbound HTTPS from the API to exp.host. If using Expo enhanced push security, put the Expo access token in the **API runtime secret** EXPO_ACCESS_TOKEN, restart API workers and enable the matching security setting in Expo. Never use an EXPO_PUBLIC variable for this token. Keep provider credentials out of client logs. See [Expo push delivery](https://docs.expo.dev/push-notifications/sending-notifications/).

## 5. Build and install

Use a hotel-controlled Android signing key, keep its backup secure and record the build number. From single/apps/staff-native run

```sh
npx eas-cli@latest build --platform android --profile preview
```

Install the internal APK on a Google Play services Android phone. A different signing key prevents an in-place upgrade over the local pilot. Use a separate test phone or sync all pending work, verify the server has received it and sign out before replacing the local installation. Uninstalling erases unsynced data.

After acceptance, verify the production origin and credentials, then run `npx eas-cli@latest build --platform android --profile production` for the store bundle. For iOS, configure Apple Developer signing and an APNs key in EAS for the same bundle identifier and test a separate iOS build. See [Expo setup](https://docs.expo.dev/push-notifications/push-notifications-setup/).

## 6. Verify on two phones

1. Sign in with an authorized account. Open the bell, switch on **Order alerts** and allow notifications. Expect a sound check, then **Push enabled**. The sound check alone confirms only local playback.
2. Background the app with Home and lock the phone. Keep its staff session valid. Use a separate test account to place an order at the assigned test outlet. Verify a generic new-order alert on the eligible kitchen phone. Test a bar item separately for bar staff.
3. Mark an order ready and check the assigned runner. Place a manual POS or transfer order and check the cashier. Tap a notification, unlock and confirm that the relevant authorized queue opens. Do not collect real money.
4. Sign in on a second device with the same account and outlet. Mark an alert read on one phone and refresh both. Confirm the other phone updates and another staff member's unread count stays independent.
5. Check an unassigned outlet, a role without permission, sign-out and revoked sessions. New events must not alert these devices. Test permission denial, enabling it again, device restart, network loss and reconnection.
6. If the screen says **Sound while the app is open**, check the installed build, project ID, notification permission, Play services and device registration. If it says **Push enabled** but alerts are silent, check channel sound, Do Not Disturb, battery restrictions, network, FCM key and API logs. Reopen after Android force-stop. Push registration does not prove receipt. Use the inbox as the source of current work.

Keep acceptance evidence by role, outlet, phone model, OS version, build and test time. Redact tokens and staff or guest details.
