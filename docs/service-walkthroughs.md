# Service walkthroughs

[Overview and full image gallery](../README.md) · [Capture provenance](../docs-evidence/screenshot-manifest.json)

Captures use running code and disposable PostgreSQL/Valkey data. A rendered screen is not proof of every control, provider or production requirement.

The [customer design guide](guest-ordering-designs.md) covers the ten designs, photo controls and hotel/outlet administration added after the historical captures below.

## Guest web

Scan a signed QR, select language/preferences, browse the contextual menu, open an item, set quantity/modifiers/notes, review the cart and submit checkout. The capture places a real local cash order without a payment provider, then opens its tracker and receipt. Invalid QR recovery is also shown.

| Route | Purpose / screenshot |
|---|---|
| `/r/[ref]` | Signed resolution exercised before menu; redirect, not a standalone page |
| `/menu` | Mobile and desktop menu screenshots |
| `/menu/item/[id]` | Item detail and configuration |
| `/cart` | Server-calculated cart breakdown |
| `/checkout` | Cash fixture checkout; no live settlement claim |
| `/orders/[id]` | Persisted order tracking |
| `/orders/[id]/receipt` | On-screen receipt, not a FIRS-certified invoice |
| `/scan-error` | Invalid/expired QR recovery |

Payment return and external handoff routes require provider-specific acceptance; the local cash journey does not cover them. Food-image placeholders reflect seed data, not completed photography.

## Staff web

Sign in with password and real TOTP enrollment/challenge. The capture helper explicitly grants a scoped manager role only in an isolated, named fixture database; production role guards remain unchanged.

| Route | Responsibility |
|---|---|
| `/login` | Authentication, locale preference and conditional SSO entry |
| `/` | Dashboard and workspace navigation |
| `/catalog` | Properties/outlets, menus, items, QR and administrative controls |
| `/kds` | Kitchen queue, ticket acceptance/progression and availability controls |
| `/runner` | Ready/claimed delivery work and service requests |
| `/manager` | Operations, approvals, staffing and analytics |
| `/privacy` | Consent, DSAR and privacy operations |
| `/audit` | Audit viewer |

The capture asserts successful KDS/ready-queue responses, displays the guest fixture order, and advances it using real kitchen controls before showing runner work. Empty historical registers are fixture states, not evidence that those services are missing. `/sso/callback` is a transitional identity-provider route, not a separate dashboard.

## Rewards application

The source Expo/React Native application is exported to an explicitly labelled documentation web preview. Its login and rewards balance use a real local API membership fixture. A temporary web-only SecureStore alias stores values in volatile memory; it is not included in native builds and never uses persistent localStorage.

These are **not Android/iOS device screenshots**. SecureStore on hardware, installation, signing, platform permissions, distribution and push delivery need device acceptance. Booking/menu controls hand off to configured hotel destinations; they are not an internal reservations engine.

## Headless services

API screenshots show real `/health` and `/openapi.json` responses. REST routing is listed in the [generated inventory](api-route-inventory.md); guards and schemas remain authoritative. Database/cache/processors, contracts, migration and bootstrap have configuration/test evidence, not invented dashboards. Caddy is infrastructure rather than another user portal.

Review images, manifest hashes and the exact capture source revision together. No screenshot proves provider certification, compliance, recovery objectives or a fully passing release gate.
