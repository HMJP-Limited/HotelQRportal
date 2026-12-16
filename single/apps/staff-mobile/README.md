# HotelQR Staff Mobile

One Expo application for Android and iOS, including tablets. The native shell runs the mobile layout of the HTTPS staff portal. The portal owns credentials, MFA, cookies, role and outlet checks, menus, quotes and payments. The native shell handles camera scans, Expo push registration, device authentication, Android back navigation and system PDF printing. The bridge never accepts a login token, arbitrary URL to load or API request. Other HTTPS links require confirmation and open in a separate browser.

## Use

- Sign in with an existing hotel account. The starting page follows current permissions. Switch opens the full list of available workspaces, the preferred starting page and controls for alerts and device lock. The starting page is a preference on this device. It does not grant access or enforce kiosk mode.
- The bottom bar shows up to four shortcuts for your role. Choosing a different starting page keeps these shortcuts in place. The number on Order counts items in the current draft. Use Switch → All pages and account settings for the rest of the portal.
- For a dedicated station, choose the kitchen, bar or delivery workspace and select an assigned outlet. Always sign out before handing a device to another staff member. A device passcode or enrolled biometric can unlock the device layer, so enable device lock only on individually assigned devices.
- In Place an order, scan a signed table or room card or select an outlet and destination manually. Check the destination and payment method before reviewing. Tap Edit to change the destination. You can also change the payment method in Order summary before review. Selecting a different outlet in Table checks or Till leaves your draft at its original outlet. The API validates the signature, assignment and destination. The camera never follows the scanned link.
- On New order, use the menu search or swipe through the categories. Tap a product to select options and quantity. On a phone, use View order at either end of the menu. On tablets, review the order beside the menu. Review order requests the current totals before you submit.
- For offline cash ordering, sign in and open the outlet and menu while online. During an interruption, review a cash order, check the estimate and choose **Queue cash order**. Leave the ordering workspace open or return to it after reconnecting. The server checks authorization, current stock and prices. Only a confirmation number confirms submission. Failed entries require review and an explicit retry using the same ID. Entries over eight hours old require reconciliation. Resolve entries before signing out or clearing application data. Starting offline, taking electronic payments offline and automatic background sync while the app is closed are unsupported.
- For Android printing open **Switch → Printer settings**. Choose the system dialog, a local IPv4 ESC/POS printer, a paired Bluetooth Classic serial printer or a USB printer-class device. Grant permission and reopen the picker if prompted. Select 384, 512 or 576 dots to match the printable width. Choose a thermal receipt layout in QR Admin. Print a test, then check a sample PDF before enabling silent direct printing. The setting is per device. Use system print for incompatible models. iOS supports selecting an AirPrint printer or asking every time.
- Android supports app pinning when enabled in system settings. A fully locked workstation needs managed-device policy. For iOS use Guided Access or supervised Single App Mode. An installation cookie identifies the mobile session. Clearing cookies creates a new registration. This policy covers the packaged app, leaves browser logins available and does not provide hardware attestation.
- In **QR Admin → Access & Audit → Staff mobile** verify the device code and staff identity before approval. Owners can require approval, block an installation and end sessions with verification. Blocking revokes active session families. Test with one spare device and retain owner access through the browser.
- See the [equipment setup](../../tools/equipment-gateway/README.md) for per-outlet printing, drawer and payment-terminal configuration.

## Local testing without Expo cloud services

Use an isolated database and test property. From the repository's `single/` directory, install the locked workspace and prepare the API and portal builds.

```sh
pnpm install --frozen-lockfile
pnpm --filter @hotelqr/contracts build
pnpm --filter @hotelqr/api exec prisma generate
pnpm --filter @hotelqr/staff-mobile --filter @hotelqr/staff test:unit
pnpm --filter @hotelqr/staff build
pnpm exec playwright test -c staff-workspaces.playwright.config.ts mobile-app order-parity assisted-orders
pnpm --filter @hotelqr/staff-mobile build
```

The browser tests use fixtures. The last command exports Android and iOS JavaScript bundles. It does not produce an installer. For a live test environment apply migrations `20261216090000_staff_mobile` and `20261216110000_staff_operations` via the existing migration process. Release the API, worker, staff portal and QR Admin together to that environment. Keep the QR signing keys server-side.

### Android phone or emulator

Install Android Studio, a supported JDK and Android SDK tools. Review the SDK terms on the build machine. The generated project requests NDK 27.1.12297006. Use Android Studio to install required platform and build components. Start an emulator or enable USB debugging and approve a test phone. Confirm it appears in `adb devices`. Use a trusted HTTPS staff test hostname accessible from the phone. The default origin points to the live hotel, so explicitly override it for testing.

```sh
cd apps/staff-mobile
export EXPO_PUBLIC_STAFF_ORIGIN=https://staff-test.example.org
pnpm exec expo prebuild --platform android --no-install
pnpm exec expo run:android --device
```

Choose the target when prompted. Keep Metro running for debug builds. For a standalone local pilot use `pnpm exec expo run:android --variant release --device`. Local test signing is unsuitable for store release. The custom printer module requires a native build. Expo Go cannot exercise it. On a Mac with Xcode, use `pnpm exec expo run:ios` for the simulator and configure a signing team for a physical device.

## Hotel-owned Expo/EAS setup

1. Create a hotel-owned Expo account or organization and create a project with slug `hotelqr-staff`. Copy its project UUID from project settings. Keep the Android package and iOS bundle identifier `com.hotelqr.staff`. Install the EAS CLI or use the commands below from `single/apps/staff-mobile`. Follow [Expo's EAS setup guide](https://docs.expo.dev/build/setup/) for account and signing prompts.
2. The dynamic app config reads `EAS_PROJECT_ID`. Export it locally and set it alongside `EXPO_PUBLIC_STAFF_ORIGIN` in the matching EAS build environments, including preview and production. Verify the linked project before sending a build. Set the preview origin to your test portal.

```sh
export EAS_PROJECT_ID=replace-with-project-uuid
export EXPO_PUBLIC_STAFF_ORIGIN=https://staff-test.example.org
npx eas-cli@latest login
npx eas-cli@latest project:info
npx eas-cli@latest build --profile preview --platform android
```

3. Use a hotel-controlled Android signing key, or let EAS generate and manage one for the project. The [preview APK](https://docs.expo.dev/build-reference/apk/) can be installed from the private build link. Keep control of the key for future updates. For iOS join the Apple Developer Program, register test devices with `npx eas-cli@latest device:create`, then build with `npx eas-cli@latest build --profile preview --platform ios`.
4. For [remote push notifications](https://docs.expo.dev/push-notifications/push-notifications-setup/), register the Android package in Firebase, supply the matching google-services.json via a file variable named `GOOGLE_SERVICES_JSON`, and provision the FCM v1 service account in EAS credentials. For iOS configure the push capability and an APNs key. Use a server-only `EXPO_ACCESS_TOKEN` when push access security is enabled. Rebuild, grant permission and turn on order alerts. Never commit signing keys or service credentials.
5. Before using the production profile, test every role at two outlets, remote session revocation, expired sessions, MFA, table and room scans, device lock, interruption and reconnect, foreground and background alerts, receipt legibility and drawer behavior. Use provider sandbox transactions to confirm approvals, declines and duplicate handling. Keep unverified devices disabled.
