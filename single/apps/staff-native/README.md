# HotelQR Native staff pilot

See [Pilot 24 operations and release recovery](PILOT-24.md) for the current Android pilot.

This Expo React Native project installs as `com.hotelqr.staffnative`. The [portal-based app](../staff-mobile/README.md) has its own package, release cycle and device settings. This app renders the sign-in, order screens, workspaces and device settings with native controls. It uses the staff HTTPS API, the shared role definitions and the same order pricing library as the web portal.

## Use

- Sign in with email and password or, when enabled by the hotel, a badge and PIN. You can scan the badge with the camera. Complete any authenticator prompt and save new recovery codes privately. When the matching API and staff site are installed, use the browser sign-in button for company sign-in or passkeys. Confirm the transfer in the browser to return to the native app. Passkey registration uses the browser. Use **Activate account or reset password** to paste an invitation or reset link. Review pasted staff MCP links in **My account security**.
- Tap the hotel name to change outlet. **Switch** shows eligible workspaces, the preferred landing screen, notification preferences, device lock and printer settings. The menu shows all permitted pages. Always sign out before handing a device to a colleague.
- **New order → Edit** selects pickup, table or room and the payment method. Scan QR resolves a signed destination online. Tap an item for options and instructions or use + for a quick add. Review quantities, payment and totals before placing an order.
- For an interruption, first sign in and open the menu online. The in-memory menu lasts only for the current session. The app saves baskets in encrypted storage per staff member and outlet. A fresh login removes ordinary drafts older than eight hours. Only cash orders can be queued. They stay encrypted on the device until the server confirms them or the operator discards them. Open the same outlet under the same account and keep the app active to sync. Review any conflicts. Automatic replay stops after eight hours. Do not clear storage or uninstall with pending orders.
- Before repeating an interrupted order, use **Check original request**. Verify the register before clearing any unresolved attempt. Check **Home** for uncertain cash, correction and split payment requests. The checkout link is a shortcut to the payment provider. Always check actual payment status.
- Offline kitchen changes require a loaded ticket. Reconnection checks the original state, item, station and ticket revision. Resolve conflicts in the kitchen queue. Offline edits are held for review after 30 minutes.
- Receipt documents require a connection. Android supports system printing and the bundled ESC/POS driver for compatible LAN, USB and paired Bluetooth Classic devices. Test paper width and print quality on each actual model. The printer settings are local to the installation.
- Use the header bell to review unread work and enable Order alerts. The profile includes account, outlet, device and language preferences. See [Background notifications](BACKGROUND-NOTIFICATIONS.md) for Expo, FCM, API rollout and two-phone checks.
- Home brings together role-specific tasks, pending sync, payment checks and printer configuration. In New order, use compact rows, favourites, recent items or repeat the last item. Review prices and choices before confirming.

## Build and verification

From the repository's `single/` directory, install the locked workspace and run the checks.

```sh
pnpm install --frozen-lockfile
pnpm --filter @hotelqr/staff-native typecheck
pnpm --filter @hotelqr/staff-native lint
pnpm --filter @hotelqr/staff-native test:unit
cd apps/staff-native
export GOOGLE_SERVICES_JSON=/secure/path/google-services.json
export EXPO_PUBLIC_STAFF_ORIGIN=https://staff-test.example.org
pnpm exec expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

Set a real test host before building. The fallback host is the live hotel staff portal. The build needs the Android SDK, NDK, JDK and native dependencies. Expo Go cannot load this project's SQLCipher and printer modules. Use an internal signing key for pilots. For store distribution configure the hotel's release signing credentials and version codes separately. Keep keys, generated projects and service credentials out of Git.

Use the API and worker from the same revision. See [mobile backend prerequisites](../staff-mobile/README.md) for the mobile and operations migrations and the [equipment gateway](../../tools/equipment-gateway/README.md) for terminal setup. The API must enforce roles, scope, session deadlines, prices and idempotency independently.

`index.js` is the shipping entry. `fixture-entry.js` is for isolated Android emulator builds only, with an in-memory role-based test API and a sample one-page receipt. To run it, use an isolated checkout with the fixture as the entry point. Copy test meal images to Android app assets as meal0.webp through meal5.webp for the illustrated menu. Never distribute fixture builds. Verify that only Palm Court appears, select Table 04, add two portions, review and place the order, then print to a local test receiver. Repeat in airplane mode, reconnect and check for a single confirmation. Enable notifications and check that the ready alert is delivered once.

See [pilot coverage and release procedure](PILOT.md) for role verification, equipment checks, monitoring and rollback. Test with hotel-authorized accounts in each role, an isolated property, a real payment terminal and physical printers before operational use. The Android emulator does not establish iOS compatibility, actual payment settlement or delivery of background push.

See [direct Android Firebase delivery](BACKGROUND-NOTIFICATIONS.md) for build configuration, server credentials and verification.
