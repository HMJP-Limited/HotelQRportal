# HotelQR Native staff pilot

This Expo React Native project installs as `com.hotelqr.staffnative`. The [portal-based app](../staff-mobile/README.md) has its own package, release cycle and device settings. This app renders the sign-in, order screens, workspaces and device settings with native controls. It uses the staff HTTPS API, the shared role definitions and the same order pricing library as the web portal.

## Use

- Sign in with email and password or, when enabled by the hotel, a badge and PIN. You can scan the badge with the camera. Complete any authenticator prompt and save new recovery codes privately. Passkey and corporate SSO sign-in are still web workflows.
- Tap the hotel name to change outlet. **Switch** shows eligible workspaces, the preferred landing screen, notification preferences, device lock and printer settings. The menu shows all permitted pages. Always sign out before handing a device to a colleague.
- **New order → Edit** selects pickup, table or room and the payment method. Scan QR resolves a signed destination online. Tap an item for options and instructions or use + for a quick add. Review quantities, payment and totals before placing an order.
- For an interruption, first sign in and open the menu online. The in-memory menu lasts only for the current session. Only cash orders can be queued. They stay encrypted on the device until the server confirms them or the operator discards them. Open the same outlet under the same account and keep the app active to sync. Review any conflicts. Automatic replay stops after eight hours. Do not clear storage or uninstall with pending orders.
- Receipt documents require a connection. Android supports system printing and the bundled ESC/POS driver for compatible LAN, USB and paired Bluetooth Classic devices. Test paper width and print quality on each actual model. The printer settings are local to the installation.
- Android can post local alerts from foreground polling. To enable server push, configure a hotel-owned Expo project and Android FCM or iOS APNs credentials, set `EAS_PROJECT_ID` and provide an Android `GOOGLE_SERVICES_JSON` file path for Android builds. Configure the API and worker, then test on real devices, including revocation and logout.

## Build and verification

From the repository's `single/` directory, install the locked workspace and run the checks.

```sh
pnpm install --frozen-lockfile
pnpm --filter @hotelqr/staff-native typecheck
pnpm --filter @hotelqr/staff-native lint
pnpm --filter @hotelqr/staff-native test:unit
cd apps/staff-native
export EXPO_PUBLIC_STAFF_ORIGIN=https://staff-test.example.org
pnpm exec expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

Set a real test host before building. The fallback host is the live hotel staff portal. The build needs the Android SDK, NDK, JDK and native dependencies. Expo Go cannot load this project's SQLCipher and printer modules. Use an internal signing key for pilots. For store distribution configure the hotel's release signing credentials and version codes separately. Keep keys, generated projects and service credentials out of Git.

Use the API and worker from the same revision. See [mobile backend prerequisites](../staff-mobile/README.md) for the mobile and operations migrations and the [equipment gateway](../../tools/equipment-gateway/README.md) for terminal setup. The API must enforce roles, scope, session deadlines, prices and idempotency independently.

`index.js` is the shipping entry. `fixture-entry.js` is for isolated Android emulator builds only, with an in-memory waiter API and a sample one-page receipt. To run it, use an isolated checkout with the fixture as the entry point. Copy test meal images to Android app assets as meal0.webp through meal5.webp for the illustrated menu. Never distribute fixture builds. Verify that only Palm Court appears, select Table 04, add two portions, review and place the order, then print to a local test receiver. Repeat in airplane mode, reconnect and check for a single confirmation. Enable notifications and check that the ready alert is delivered once.

The pilot covers the main staff workspaces. Complete parity with advanced portal administration, external payment providers, corporate sign-in and reporting still needs validation. Test with hotel-authorized accounts in each role, an isolated property, a real payment terminal and physical printers before operational use. The Android emulator does not establish iOS compatibility, actual payment settlement or delivery of background push.
