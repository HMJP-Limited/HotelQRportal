# HotelQR Rewards mobile app

Native Expo/React Native loyalty surface for iOS and Android. It signs in with a property's public
mobile code plus loyalty credentials, stores only the revocable bearer token in the platform secure
store, shows the current balance and recent ledger entries, and hands ordering to the property's
guest web experience. When configured, it also records an aggregate-only click and opens the
property's HTTPS PMS or booking-engine reservation flow.

## Local development

Use Node 22.13 or later in the supported Node 22 line, then from `single/`:

```sh
pnpm install
EXPO_PUBLIC_API_URL=http://localhost:3001 pnpm --filter @hotelqr/mobile dev
```

For a physical device, use the API host's LAN address rather than `localhost`. Configure a property's
`mobileCode` through `PUT /api/v1/admin/properties/{id}` before signing in.

`pnpm --filter @hotelqr/mobile build` produces a deterministic Android JavaScript bundle. Signed
iOS/Android binaries use the checked-in `eas.json` profiles and still require the hotel operator's
Expo, Apple, and Google credentials.
