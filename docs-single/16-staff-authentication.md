# 16 — Staff Authentication Themes and Modern Credentials

> **Doc control** — Status: Implemented · Owner: Security lead / Product design · Last reviewed:
> 2026-09-06 · Variant: single-tenant per-hotel.

> November 2026 update: administrative staff, badge/ID card, SSO, settings and audit tools now live in QR Admin. See [Staff access administration](../docs/staff-access-administration.md) for current workflows, formats and provider setup.

## 1. Theme selection

All four staff sign-in themes are production components around the same authentication service.
They do not fork credentials, sessions, authorization, MFA rules, or audit behavior.

On an unclaimed deployment, `/login` first routes to `/setup`. The Staff route transfers the
browser to the Super Admin Portal, whose one-time screen creates the Hotel Super Admin described
in `17-staff-management.md`. Normal staff authentication themes appear after the owner identity
exists. This hotel owner is stored as `group_admin`; no vendor platform identity is active here.

| Value       | Concept             | Intended environment                                      |
| ----------- | ------------------- | --------------------------------------------------------- |
| `aura`      | A — Passkey Aura    | Personal phones, laptops, and password-manager users      |
| `scan`      | B — Shift Scan      | Shared front-desk, kitchen, and service terminals         |
| `prompt`    | C — Single Prompt   | Minimal, progressive account identification               |
| `workspace` | D — Workspace Ready | Hotels that want a role-aware operational destination cue |

Set `STAFF_AUTH_THEME` in the per-hotel runtime environment. The public auth-status response
delivers the selected value to the static staff application, so one edge image supports every
hotel without rebuilding it. A valid `?theme=aura|scan|prompt|workspace` query temporarily
overrides the configured theme for review. Add `previewThemes=1` to show the A–D review switcher;
the switcher is never shown during ordinary production sign-in.

Every theme keeps email/password, authenticator enrollment, TOTP/recovery challenges, and
configured OIDC SSO functional. A capability is shown only when the API reports that it is
configured.

Password login is protected in two independent layers: the edge/API source limiter and a durable
normalized-account failure counter. Five failed password or second-factor attempts in a rolling
15-minute window lock that account for 15 minutes. Badge failures use the same policy keyed to the
badge identity, preventing distributed PIN guessing. The throttle table stores only SHA-256
principal digests, never email addresses, badge secrets, passwords, PINs, or submitted MFA codes.
Unknown emails still execute the password derivation path and receive the same generic response,
but do not create unbounded database rows. Successful authentication clears the counter;
reactivation, MFA reset, and completed invitation/password recovery provide administrator-assisted
unlock paths. The lock transition emits a structured `security.staff_credential_locked` warning
with credential kind, failure count, expiry, and only the hashed principal for security monitoring.

## 2. Passkeys

Enable passkeys with the exact HTTPS staff origin and WebAuthn relying-party ID:

```dotenv
STAFF_PUBLIC_ORIGIN=https://staff.example.com
STAFF_WEBAUTHN_RP_ID=staff.example.com
STAFF_WEBAUTHN_ORIGIN=https://staff.example.com
```

`STAFF_PUBLIC_ORIGIN` is also used for the one-use workforce invitation and password-recovery
links documented in `17-staff-management.md`.

Staff first sign in with an existing approved method and register a passkey under **Security**.
Registration creates a discoverable credential with user verification required. Subsequent login
can use the passkey without entering an email. Face/fingerprint data and private keys remain inside
the authenticator; HotelQR stores only the credential ID, public key, counter, transports, backup
state, and operational timestamps.

Security invariants:

- The API generates every challenge, stores only its SHA-256 digest, expires it after five minutes,
  and atomically consumes it once.
- Registration and authentication verify the exact staff origin and RP ID and require the
  authenticator's user-verification flag.
- Successful passkey verification satisfies privileged-role MFA for the issued session.
- Signature counters are persisted after authentication. Disabled users cannot use retained
  credentials. Staff can list and remove only their own passkeys.
- Registration uses no attestation statement; HotelQR does not inventory personal device models.

Passkeys require a secure browser context. Do not configure internal HTTP origins, wildcard origins,
or a relying-party ID broader than the staff domain policy approved for the hotel.

## 3. Shared-terminal staff badges

Badge authentication is opt-in:

```dotenv
STAFF_BADGE_AUTH_ENABLED=true
```

A property or group administrator issues a badge from **Security**, selecting the staff member,
label, separate six-digit PIN, and optional expiry. The API returns the QR credential once. Print or
save it immediately and deliver the PIN through a different channel. Never print the PIN on the
badge.

The QR value contains a random 256-bit bearer secret. PostgreSQL stores only its SHA-256 digest;
the PIN is independently salted and scrypt-hashed. Login requires both factors. Badges can be
listed without their credential material and revoked immediately. Issuance and revocation require
a fresh five-minute step-up proof. Privileged roles must also enter a valid authenticator or
one-use recovery code, so a badge and PIN do not bypass administrator MFA.

The staff origin permits camera access only to itself. Camera scanning starts only after a user
action and stops after capture, cancellation, navigation, or failure. A USB scanner or manual badge
entry remains available where `BarcodeDetector` or a camera is unavailable. The guest and platform
origins continue to deny camera access.

Operational rules:

1. Use a different badge per person; do not issue a team badge.
2. Set expiries for contractors and temporary staff.
3. Revoke immediately on loss, role change, termination, or suspected PIN disclosure.
4. Treat copied QR images as lost badges. Rotate by revoking and issuing a new credential.
5. Keep shared terminals managed, auto-locking, and physically placed inside staff-only areas.

## 4. MFA recovery codes

Successful first-time authenticator confirmation creates ten 12-character recovery codes. The
staff browser shows them once, with copy and text-file download actions, before opening the
workspace. Each code provides the second factor for one login or step-up and is atomically consumed.
Codes use an ambiguity-reduced alphabet, are bound to the staff identity, and are persisted only as
SHA-256 digests. They are never returned by a later API response.

Staff should store codes in an approved password manager and never on a shared terminal. If every
code is used or unavailable, an administrator must verify identity out of band and use the audited
MFA-reset operation. Reset deletes the old authenticator enrollment and all unused recovery codes,
revokes every session, clears an account lock, and requires fresh enrollment on the next privileged
login.

## 5. API surface

| Method   | Route                                          | Access                           |
| -------- | ---------------------------------------------- | -------------------------------- |
| `POST`   | `/api/v1/auth/passkeys/authentication/options` | Public, rate limited             |
| `POST`   | `/api/v1/auth/passkeys/authentication/verify`  | Public, rate limited             |
| `POST`   | `/api/v1/auth/passkeys/registration/options`   | Authenticated staff              |
| `POST`   | `/api/v1/auth/passkeys/registration/verify`    | Authenticated staff              |
| `GET`    | `/api/v1/auth/passkeys`                        | Authenticated staff              |
| `DELETE` | `/api/v1/auth/passkeys/:id`                    | Credential owner                 |
| `POST`   | `/api/v1/auth/badge/login`                     | Public, rate limited             |
| `POST`   | `/api/v1/admin/users/:id/badges`               | Property/group administrator     |
| `GET`    | `/api/v1/admin/users/:id/badges`               | Property/group administrator     |
| `DELETE` | `/api/v1/admin/badges/:id`                     | Property/group administrator     |
| `GET`    | `/api/v1/auth/sessions`                        | Authenticated credential owner   |
| `DELETE` | `/api/v1/auth/sessions`                        | Revoke all own sessions          |
| `POST`   | `/api/v1/auth/password/change`                 | Verify password; revoke sessions |

All successful modern-auth logins issue the existing ten-minute access token and rotating,
single-use refresh family. The refresh credential is delivered only as a `Secure`, `HttpOnly`,
`SameSite=Strict`, staff-origin cookie and is never returned to or persisted by staff JavaScript.
The short-lived access JWT is held in tab-scoped session storage; a non-secret session hint lets a
new tab attempt cookie refresh without exposing the credential. Registration, login, issuance,
removal, and revocation append audit events. OpenAPI is generated from the shared Zod contracts.

Every staff access JWT also carries the user's current authentication version. The JWT guard loads
the user and compares that version on every protected request. Password change/reset, MFA reset,
suspension/deactivation, administrator session revocation, and self-service **Sign out all
devices** atomically increment it while revoking refresh families. Consequently, access JWTs are
invalid immediately rather than remaining usable for the balance of their ten-minute lifetime.
All authentication, hotel-administration, and super-administration API responses carry
`Cache-Control: no-store`, including the responses that disclose enrollment secrets, recovery
codes, or one-time staff links.

## 6. Deployment checklist

1. Apply migrations `20260905223000_staff_modern_auth`, `20260905233000_staff_management`, and
   `20260906001000_staff_auth_hardening` and `20260906002000_staff_auth_version` before serving the
   new staff bundle.
2. Confirm the browser-visible staff URL exactly matches `STAFF_WEBAUTHN_ORIGIN`.
3. Confirm the RP ID is the staff host or an explicitly approved parent domain.
4. Test registration and sign-in with at least one platform authenticator and one roaming key.
5. If badges are enabled, test camera and USB-scanner capture, account/badge lockout, expiry,
   step-up revocation, and privileged-role TOTP/recovery.
6. Enroll MFA, confirm the ten recovery codes appear only once, consume one, reject its replay,
   and complete the documented administrator-reset recovery drill.
7. Run `pnpm --filter @hotelqr/contracts openapi`, unit tests, integration tests, staff build, and
   the authenticated accessibility journeys before promotion.

The development stack runs all applications through Turborepo. Its `dev` task deliberately passes
the container environment through to the child applications because authentication capabilities
are runtime settings. Restart the `apps` service after changing any `STAFF_*` setting, then verify
`/api/v1/auth/sso/status` through the `hotelqrportal-api` internal origin. Cached build and test
tasks retain Turborepo's strict environment handling.

## 7. Deliberate boundaries

- Passkey enrollment is never available to an unauthenticated browser.
- Badges are not guest ordering QR codes and cannot resolve rooms, tables, or menus.
- The design themes do not change RBAC or create implied access to a workspace.
- OIDC remains the preferred centrally managed method for hotels with an identity provider; SCIM
  deactivation disables password, passkey, badge, and refresh access through the same user status.
