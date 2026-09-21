# Rewards application

Expo 57 / React Native 0.86 membership client. Supports member sign-in, balance/ledger display and configured hotel handoffs. Native session storage uses SecureStore. Booking handoff is not an internal reservations engine.

![Rewards web preview — not Android/iOS device evidence](../../../docs/images/screenshots/mobile-rewards-web-preview.png)

From `single/`: `pnpm --filter @hotelqr/mobile build`. The build exports a native bundle; it is not an installed APK, signed iOS release or app-store approval. There are currently no native unit tests.

The documentation harness exports the real application to a visibly labelled web preview, substituting volatile memory for SecureStore only in that temporary web build. Native code is unchanged. Device storage, installation, permissions, push and distribution still require real Android/iOS evidence.

[Setup](../../../docs/getting-started.md) · [Capture method](../../../docs/testing-and-evidence.md) · [All features/progress](../../../README.md)
