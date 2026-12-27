# Staff access and QR Admin administration

Updated 11 November 2026. This applies to the single-hotel deployment.

## Portal ownership

QR Admin is the home of the following groups. Each tool has its own bookmarkable page.

| Group            | Pages                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| Settings         | General Settings, Currency Settings, Allergen Policy, Data Retention, Kitchen Printing, Portal Appearance |
| Payment Settings | Payment Providers, FIRS eInvoicing, Room Charges & PMS                                                    |
| Access & Audit   | Account Security, Badge & PIN / ID Cards, Corporate SSO, Audit History, Privacy & Data Requests           |

The staff portal retains day-to-day operations, outlet/destination/dish/menu management, restaurant setup and guest QR printing. Personal password, passkey, session and card-PIN controls are under **My account security**. Old staff settings/payment/team/audit/privacy URLs display their new QR Admin location without loading or modifying administrative records.

Moved administrative APIs require a hotel `group_admin` assignment covering the property. An outlet-scoped assignment cannot grant hotel ownership. Operational property and catalog reads remain available to their existing roles. Direct staff invitations use the owner’s active MFA-authenticated login session. MCP invitation approvals and other sensitive staff/card/SSO changes require a fresh, actor-bound step-up proof. The QR Admin client collects the authenticator/recovery code in a modal and does not store the proof.

## Personal account security

The staff portal’s **My account security** (`/security`) uses the active staff theme and provides
four sections: Password, Personal passkeys, My staff cards and Active sessions. Focused dialogs
keep password/PIN entries separate from the account overview; entries are not written to local
or session storage. Unsaved changes can be kept or discarded, and offline security writes are
paused rather than queued.

Password and card-PIN changes sign out every device after success. Passkey removal and signing
out all devices require explicit confirmation. Passkey setup uses the browser’s normal WebAuthn
prompt; cancellation preserves the name for retry. Existing passkeys remain visible and removable
when passkey sign-in is disabled. Active, expired and revoked cards remain distinguishable; only
active cards permit a PIN change. Session references and MFA timestamps are shown without
claiming to identify the current device or the account’s overall MFA enrollment.

A rejected current password is shown as a form validation error while expired access credentials
still refresh or sign out normally. MFA/recovery assistance and staff-card issuance remain with
the hotel administrator. Staff Management and QR Code Printing are top-level QR Admin pages.

## Staff lifecycle

Use **Staff Management** to search/filter/page staff records, create one-time invitations, update employment details and portraits, assign property/outlet roles, inspect and revoke sessions, issue password recovery links, reset MFA, suspend and restore access, or deactivate staff. Invitation and reset links appear once for secure manual delivery. Existing sessions are invalidated on role changes and security resets. Owner continuity checks are serialized so concurrent removals cannot remove every hotel owner. Deactivation revokes outstanding cards; suspension prevents their use while the account is suspended.

### Staff awaiting an outlet

In **Staff Management → Invite staff member**, set **Outlet scope** to **Unassigned**. The intended role is a suggestion only. Staff can accept the one-use invitation and choose a password. Sign-in remains blocked until an administrator grants a role. The directory shows **Unassigned** and the intended role. To grant access, open **Roles & scope**, add the role and select the assigned outlet. **Entire property** includes all current and future outlets. Each additional outlet needs its own scoped assignment.

The invitation API uses the literal `unassigned` for `outletId`. Omitted or null still means the entire property. A UUID means one outlet. The MCP invitation tool accepts `unassigned: true` with a null outlet and displays the restriction in the owner review. An unassigned invitation creates zero role assignments. The proposed role in the invitation audit record is never used to authorize requests.

For a staged batch, a signed-in owner reviews the property, recipients, scopes and expiry on **Staff Management**, then selects **Send invitations** and leaves the page open. The portal uses the existing MFA-protected invitation endpoint with `createOnly=true` for each recipient. Reloading omits existing identities. Check **Delivery History** if a provider result is unclear before reissuing an invitation. The validity period begins at issue, independent of how long the batch has been waiting for review.


Portrait uploads are limited, decoded and resized to a canonical JPEG on the server. Portraits are available to the administrative directory and card renderer; no remote photo URLs are fetched. Unlink a corporate identity only after verifying the person: the action revokes sessions, removes pending SSO attempts, and is audited.

## Badge and PIN access

1. Enable badge access for the property in **Badge & PIN / ID Cards**.
2. Open an active staff member in **Staff Management** and choose **Issue ID card**.
3. Choose a design, CR80 portrait/landscape orientation, label and future expiry. New cards must expire within five years.
4. Set and confirm a private six-digit PIN. Deliver it separately from the card. PINs are never printed, returned by list/export APIs or retrievable later.
5. Download both sides. Reprints and batch exports require fresh administrative verification and are audited.

The 15 design choices use the hotel QR design catalogue with dedicated staff-ID artwork, an optional portrait, employee reference, department/title, expiry and a unique card reference. Sample previews contain a non-login QR value. Actual credential images are produced only by protected exports.

| Format   | Output                                                                                     |
| -------- | ------------------------------------------------------------------------------------------ |
| CR80 PDF | Exact 54 × 85.6 mm or 85.6 × 54 mm pages; separate front/back pages                        |
| A4 PDF   | Six cards per sheet with crop marks; backs mirror the fronts for long-edge duplex printing |
| PNG      | 300 dpi, opaque background                                                                 |
| JPEG     | 300 dpi, quality 100, 4:4:4 chroma                                                         |
| SVG      | Outlined vector typography and QR modules; an embedded canonical portrait when provided    |
| ZIP      | PNG, JPEG and SVG assets for the selected sides                                            |

Print PDFs at **100% / actual size**. A4 front/back sheets require **long-edge duplex**; check one physical card before a batch. Exports support up to 30 selected cards and are rate limited. Multiple image sides/cards are returned as a ZIP. Keep exported credential images private.

A card QR contains a random 256-bit secret. The database stores its digest for authentication and an AES-GCM envelope for authorized reprinting; the PIN uses an independently salted scrypt hash. Normal listings never contain either value. Legacy hash-only badges remain usable but must be replaced before they can be reprinted.

Staff sign-in supports camera scanning, USB scanners and manual entry. Camera access is opt-in and is released on completion/cancellation. Privileged staff must additionally verify their authenticator or recovery code; first-time badge holders can enroll an authenticator and save recovery codes before entering the workspace. Staff can change their own PIN using the current PIN under My account security.

On loss, use **Replace** or **Revoke** immediately. Replacement atomically revokes the old credential and creates a new one. PIN resets, replacement and revocation invalidate the staff member’s existing access/refresh sessions and close their live dashboard connections after the transaction commits. Disabled or expired cards and inactive users cannot authenticate or be exported. Disabling the property badge policy prevents new badge sign-ins and signs out property staff sessions, including administrative sessions in that scope. Re-enabling does not restore a revoked card.

## Corporate SSO

Choose **Access & Audit → Corporate SSO**. Entra ID, Google Workspace and Okta are built-in options; custom OIDC is also supported. One connection is active per property. The public staff origin is anchored to the configured hotel authentication property (or the active single-hotel owner property).

- **Microsoft Entra ID:** create a single-tenant Web application. Use the directory tenant ID, application client ID, and the client secret **value**. The issuer is `https://login.microsoftonline.com/<tenant-id>/v2.0`; common/organisations issuers are rejected.
- **Google Workspace:** create an OAuth Web application in the organisation project with an Internal consent audience. The issuer is `https://accounts.google.com`. Register the exact redirect URI. The signed `hd` claim and the email domain must both match an approved Workspace domain; personal Gmail accounts are rejected.
- **Okta:** create an OIDC Web Application, register the redirect URI, and assign the application to approved staff. Use the organisation issuer, typically `https://<organisation>.okta.com/oauth2/default`. Custom Okta domains can use Custom OIDC. The token exchange supports Okta’s default `client_secret_basic` authentication as well as providers requiring `client_secret_post`.

Copy the redirect URI shown by QR Admin; it is derived from the configured HTTPS staff origin, never from a browser-supplied host. Add exact email domains, optionally enable automatic account creation with an operational starting role, and save the connection. Automatic provisioning cannot grant manager or administrator access. Existing users must be active and assigned to the hotel. Email changes never silently replace an already linked issuer/subject.

**Test saved connection** checks discovery and signing-key availability. It does not claim that client credentials, provider assignment, consent or MFA policy have been accepted. Complete a real staff sign-in in the hotel’s identity provider before enabling it for the team. No provider has been registered or enabled on the hotel’s behalf by this implementation.

The authorization-code flow uses PKCE S256, a nonce, hashed one-use state, a browser-bound HttpOnly/Secure/SameSite=Lax cookie, and a short-lived one-use exchange code. ID tokens are verified against public signing keys with issuer, audience, authorised-party, signature, expiry, issuance-age and nonce checks. Discovery/key/token calls reject private networks and redirects, pin a verified DNS address, enforce HTTPS and bound response sizes/timeouts. No raw provider token is returned to the staff browser or stored in the audit log.

Provider MFA is accepted for privileged staff only when its signed assurance is recent. Otherwise HotelQR requests its own authenticator/recovery code on a separate form. SSO-only privileged staff can enroll locally, receive recovery codes once, and acknowledge saving them before entering the workspace. A connection revision or account authentication-version change invalidates pending sign-ins. Keep a Hotel Super Admin password/authenticator recovery path available independently of company SSO.

Client secrets are encrypted with the deployment MFA encryption key and are never returned to the browser. A new secret is required when switching issuer/client/provider. Use unique deployment JWT and MFA encryption keys. Keep `AUTH_LOOKUP_SECRET` stable when rotating signing keys so existing recovery-code digests remain valid. Preserve the encryption key across deployments; rotating it requires re-encrypting the stored MFA, badge and SSO envelopes.

## Release and verification

Apply the additive `20261103100000_staff_access_administration` and `20261103100500_staff_access_session_notifications` migrations before the new API. The second migration sends commit-delayed PostgreSQL notifications to all API instances; each instance closes the affected live staff sockets, rejects stale authentication versions, and renews expired access tokens through the normal refresh flow. A failed listener closes staff live connections until it recovers. It adds optional portraits, badge print metadata/encrypted credential envelopes, SSO attempt bindings and property access settings. It does not activate a provider, issue cards or change the active authentication theme. Keep the pre-release database dump and API/edge images available for rollback; an old application can run against these additive columns.

Relevant checks are the API unit suite, `staff-cards.integration.spec.ts`, staff lifecycle/MFA integration tests, compiled `apps/api/scripts/staff-access-http-acceptance.mjs` against the isolated test database, ID-artwork scan/dimension/format tests, QR Admin workflow tests, staff workspace regressions, and corporate-SSO/badge responsive authentication journeys. Unit/fixture tests do not substitute for the hotel’s own physical printer check and identity-provider sign-in with its real client credentials.

## Deployment verification — 3 November 2026

The staff-access API and QR Admin pages are live. Both services passed health checks, and the active Hospitality Sand authentication theme was preserved. Production checks covered desktop, 390 px and 320 px staff badge/owner sign-in pages, script errors, overflow, public capabilities, the OpenAPI additions, and rejection of unauthenticated administration updates through the firewall. Fixture-backed badge and corporate MFA journeys also passed across all 12 authentication themes at six viewport sizes.

Persistent staff JWT and MFA encryption keys are configured. The owner's existing authenticator seed and recovery-code lookup were preserved. One pre-existing test-account MFA envelope was already unreadable under the old key; it was explicitly retained unchanged and still needs administrative review. The operator rotation script defaults to a transaction rollback for any unreadable record and requires an explicit user-ID allowlist to retain a reviewed exception.

Protected database/environment backups and compatible API/edge rollback images were saved before rollout. After encryption rotation, keep the new encryption key with an application-only rollback. Restore an earlier environment only together with its matching database backup.

Entra ID, Google Workspace and Okta configuration options are available; no provider was activated. Each hotel must supply its application credentials and complete an actual provider sign-in. Check a physical card at actual size before bulk printing.
