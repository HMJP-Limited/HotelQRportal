# 17 — Production Staff Management

> **Doc control** — Status: Implemented · Owner: Hotel operations / Security lead ·
> Last reviewed: 2026-09-06 · Variant: single-tenant per-hotel.

> November 2026 update: administrative staff, badge/ID card, SSO, settings and audit tools now live in QR Admin. See [Staff access administration](../docs/staff-access-administration.md) for current workflows, formats and provider setup.

## 1. Purpose and boundary

The Staff Team workspace is the hotel administrator's control point for the complete local staff
identity lifecycle. It works with password, TOTP, passkey, badge, OIDC, and SCIM authentication;
it does not create a parallel identity store. The Hotel Super Admin uses this same identity store
and remains accountable through the same hotel audit trail.

The Staff Portal calls the `group_admin` role **Hotel Super Admin**. This is the owner-level account:
it can enter every staff workspace, administer hotel configuration and operations, and create,
scope, suspend, recover, or deactivate other staff accounts. It remains constrained to the hotel
group anchored by its property. In the current single-hotel runtime, this is the complete owner
boundary and there is no active tenant-fleet control plane.

Hotel `property_admin` users may manage only properties assigned to them. A Hotel Super Admin may
also manage properties belonging to the same hotel group as their assigned anchor property. The
API recomputes this scope from PostgreSQL on every request. Client-side filtering is never treated
as authorization.

Only `property_admin` and `group_admin` assignments contribute administration scope. An
administrator who also works as a runner, kitchen user, manager, or front-desk user at another
property does not gain staff-management rights there. Shared staff identities with any assignment
outside the administrator's scope are rejected for mutation rather than partially administered.

### 1.1 First Hotel Super Admin

A new deployment exposes `/setup` in the **Super Admin Portal** only while no `group_admin`
assignment exists. The operator
provides the deployment's protected `SUPERADMIN_SETUP_TOKEN`, owner name, email, and a password of at
least ten characters containing uppercase, lowercase, number, and symbol. The API takes a
PostgreSQL advisory transaction lock, rechecks the empty state, creates or anchors the hotel group,
creates the active owner and `group_admin` grant, and appends `staff.super_admin.initialized` in one
transaction. Concurrent claims therefore produce exactly one owner.

The setup code is compared in constant time and is never stored in the database or audit record.
After any Hotel Super Admin exists, setup reports closed and both later browser claims and
unattended bootstrap refuse to create another first account. The new owner must enroll TOTP before
the first privileged session; recovery codes are shown once after confirmation. Additional staff
and any continuity super-admin account are then created from **Team** by an authenticated Hotel
Super Admin.

## 2. Lifecycle

| State       | Authentication behavior                                          | Normal transition                          |
| ----------- | ---------------------------------------------------------------- | ------------------------------------------ |
| `invited`   | No password/session can be used                                  | One-use invitation → `active`              |
| `active`    | Approved methods work subject to role and MFA policy             | Suspend or deactivate with a reason        |
| `suspended` | Password, SSO exchange, passkey, badge, access, and refresh fail | Administrator review → `active`/`inactive` |
| `inactive`  | Access fails; badges and unused credential links are revoked     | Explicit administrator reactivation        |

Suspension immediately revokes every refresh session and outstanding WebAuthn challenge.
Deactivation additionally revokes badges and unused invitation/reset credentials. The JWT guard
loads the current user record and roles on every request, so an already-issued access JWT stops
working as soon as the user is no longer active.

Credential and session-reset operations also increment a per-user authentication version checked
by that guard. This closes the short-access-token grace period: a password change/reset, MFA reset,
or administrator/self session revocation invalidates already-issued access JWTs immediately.

Administrators cannot suspend or deactivate themselves. The service refuses to remove an
administrator's access when that would leave a property without another active property/group
administrator.

## 3. Secure invitation and recovery

Administrators never choose a new staff member's password. An invitation creates an `invited`
identity, validates its initial role/property/outlet scope, and returns an activation URL once.
The URL fragment contains a random 256-bit token, so the browser does not transmit it to
Cloudflare, the origin request log, or referrer destinations. PostgreSQL stores only its SHA-256
digest, purpose, expiry, issuer, and consumption state. Invitation lifetime is bounded to 1–168
hours. QR Admin uses the hotel's invitation timeout.

The QR Admin invitation form creates new records only. For an existing staff member,
use **Resend invitation** for a pending link or **Reissue invitation** for a revoked link. Sensitive auth/admin responses are marked
`Cache-Control: no-store` at the API boundary.

The recipient opens `/activate`, reviews the intended account, and sets a password of at least 12
characters. Acceptance uses an atomic one-use claim, revokes sibling credentials, activates the
identity, and sends privileged roles through required authenticator enrollment on first login.

Administrator-assisted password recovery uses the same hardened mechanism with a distinct token
purpose and a maximum 24-hour lifetime; the UI uses two hours. Issuing or completing a reset
revokes existing refresh sessions. The public inspect/complete routes are rate limited and use the
same generic invalid/expired response for unknown, used, revoked, and expired tokens.

### Manage staff email and invitations

In **QR Admin → Staff Management**, select the staff member or find the prepared batch.

- **Before sending**, edit the work email on the form. In a prepared batch choose **Change email**
  and **Save email**, or **Delete invitation** to remove an unsent row. Neither action sends mail.
- **Before activation**, choose **Change email**, check the new address and choose **Change email
  and send**. Pending, expired and revoked invitations are eligible. The address changes on the same
  staff record and earlier links stop working. Roles and outlet assignments stay the same. If the
  provider does not accept the message, check delivery history before resending to the updated address.
- **Delete invitation** permanently removes an unused invitation record and its draft role grants
  after confirmation. This frees the address and invalidates every link. Audit and delivery history
  remain available. Active staff cannot be deleted through this action.
- **After activation**, choose **Change sign-in email**. Enter the new address twice and verify
  with a fresh MFA code. The staff member must sign in again with the new address. Existing sessions,
  MCP grants and reset links are revoked. The password, MFA enrolment and access stay the same.
  No new invitation is sent. Manage linked SSO and SCIM addresses through their identity provider.

For issued invitations, owners with the staff invitations MCP group and property-wide access
can use `prepare_staff_invitation_correct` with `newEmail`, or `prepare_staff_invitation_delete`.
Supply the current `email` or `staffId` and a new idempotency key. Review the proposal in QR Admin
and approve with MFA. Declining an outstanding proposal cancels only that request.

### Resend a pending invitation

In QR Admin, select the invited person under **Staff Management**, choose **Resend invitation**,
check the recipient, then choose **Send new link**. The hotel must have a verified email channel.
The server sends only to the address on file. Resending keeps the staff ID, profile, proposed role
and every outlet assignment. An unassigned user still needs an assignment before signing in.

An owner with property-wide MCP access and the staff invitations group can call
`prepare_staff_invitation_resend` with an exact email or staff ID and a fresh idempotency key.
Open the returned QR Admin confirmation link and approve with MFA within five minutes.
A pending invitation in `get_my_scope` also has a `resendReviewUrl` for direct review in QR Admin.
Opening a review link never sends an email.

The API rejects expired, revoked, used or superseded invitations. Once the link is replaced,
only the new link works, even if the provider fails to confirm delivery. Check Notification
Settings before retrying. Provider acceptance alone does not confirm inbox delivery.
The audit log records `staff.invitation.resent` and the notification ledger tracks the new email.
No activation link is returned by resend or stored in an MCP receipt.

### Reissue a revoked invitation

For an invited staff member whose latest unused link was revoked, open **Staff Management**,
select the person and choose **Reissue invitation**. Check the current email address and
choose **Send new link**. The previous link stays revoked. The account, intended role and
outlet assignments stay the same, including an unassigned outlet.

Owners with property-wide access to the MCP staff invitations group can prepare the same
action with `prepare_staff_invitation_reissue`. Supply either the current email or staff ID
and a fresh idempotency key. Review the proposal in QR Admin and approve with MFA within
five minutes. The `reissueReviewUrl` in the `get_my_scope` invitation sample also opens
the direct owner dialog. Opening either link does not send mail.

The server checks the recipient and invitation version before issuing a new link.
An activated account or an outstanding invitation blocks reissue. Check the
`staff.invitation.reissued` audit event and the new email delivery record. Delivery
evidence marked `previous_address` applies only to the prior recipient.

Set the exact public staff origin used in generated URLs:

```dotenv
STAFF_PUBLIC_ORIGIN=https://staff.example.com
```

It must be an HTTPS origin without a path, query, or fragment. It may equal
`STAFF_WEBAUTHN_ORIGIN`, but remains independently configured because invitations do not require
passkeys. Leave `STAFF_COOKIE_DOMAIN` blank for a host-only staff refresh cookie; set it only after
a reviewed multi-subdomain identity design.

Authenticator enrollment creates ten one-time recovery codes and shows them once. See
`16-staff-authentication.md` for storage, consumption, lockout, and help-desk recovery rules.

## 4. Administrator operations

The `/team` workspace provides:

- search by name, email, employee number, title, or department;
- property, lifecycle-state, and role filters;
- employee/contractor/temporary/agency profiles;
- property- and outlet-scoped role assignment;
- visible passkey, badge, active-session, and last-authentication posture;
- profile maintenance, password recovery, TOTP reset, session revocation, suspension,
  reactivation, and deactivation;
- one-time invitation/reset link transfer notices.

Invitation, direct legacy user creation, role changes, status changes, password recovery, MFA
reset, administrator session revocation, and badge issuance/revocation require a fresh five-minute
step-up proof. Every mutation appends an audit event containing scope and operational reason but
never a password, token, QR secret, PIN, TOTP secret, public key, or refresh-token hash. The staff
client requests that proof in an accessible modal that accepts either a six-digit TOTP or formatted
one-time recovery code; it does not use a browser-native prompt or retain the proof.

The older `POST /api/v1/admin/users` endpoint remains for controlled automation compatibility. It
is now property-scoped and step-up protected. Human onboarding should use invitations.

## 5. API surface

| Method   | Route                                    | Access / effect                                      |
| -------- | ---------------------------------------- | ---------------------------------------------------- |
| `GET`    | `/api/v1/auth/setup/status`              | Public; report one-time owner setup state            |
| `POST`   | `/api/v1/auth/setup`                     | Public + setup code; atomically create first owner   |
| `GET`    | `/api/v1/admin/staff`                    | Scoped, filterable staff directory                   |
| `POST`   | `/api/v1/admin/staff/invitations`        | Step-up; return activation URL once                  |
| `PATCH`  | `/api/v1/admin/staff/:id/profile`        | Scoped employment-profile update                     |
| `PATCH`  | `/api/v1/admin/staff/:id/status`         | Step-up; activate/suspend/deactivate with reason     |
| `POST`   | `/api/v1/admin/staff/:id/password-reset` | Step-up; issue reset and revoke sessions             |
| `POST`   | `/api/v1/admin/staff/:id/mfa-reset`      | Step-up; remove TOTP and revoke sessions             |
| `GET`    | `/api/v1/admin/staff/:id/sessions`       | Active refresh-session metadata without secrets      |
| `DELETE` | `/api/v1/admin/staff/:id/sessions`       | Step-up; revoke all active refresh sessions          |
| `POST`   | `/api/v1/auth/credentials/inspect`       | Rate-limited invitation/reset inspection             |
| `POST`   | `/api/v1/auth/credentials/complete`      | Rate-limited atomic activation/reset                 |
| `POST`   | `/api/v1/auth/password/change`           | Verify current password, change it, revoke sessions  |
| `GET`    | `/api/v1/auth/sessions`                  | Current user's active refresh-session metadata       |
| `DELETE` | `/api/v1/auth/sessions`                  | Revoke all own sessions and clear the refresh cookie |

Badge and passkey lifecycle routes remain documented in `16-staff-authentication.md`. OIDC and
SCIM continue to converge on the same `User.status` enforcement.

## 6. Production operating procedure

1. Configure a random 32+ character `SUPERADMIN_SETUP_TOKEN`, `STAFF_PUBLIC_ORIGIN`, the staff TLS
   hostname, MFA encryption key, JWT secret, and the selected passkey/badge options before startup.
   Leave `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` blank for browser initialization.
2. Apply migrations `20260905233000_staff_management` and
   `20260906001000_staff_auth_hardening` and `20260906002000_staff_auth_version` before serving the
   Team/activation routes.
3. Open the Super Admin Portal `/setup`, create the first Hotel Super Admin, complete authenticator enrollment, and then
   remove `SUPERADMIN_SETUP_TOKEN` from the runtime secret set. Confirm at least two active
   administrators per property before onboarding operational staff.
4. Verify identity out of band before transferring an activation/reset link or resetting TOTP.
5. Assign the smallest role and outlet scope required. Review temporary/agency accounts weekly.
6. Suspend access immediately during an investigation; deactivate after the employment decision.
7. Review `staff.*`, `admin.role.*`, `auth.*`, and `scim.*` audit events during the daily security
   check and after every help-desk credential action.
8. Exercise invitation acceptance, replay rejection, session revocation, suspension, last-admin
   protection, TOTP enrollment, passkey login, badge revocation, and SCIM deactivation in the
   hotel's pre-production environment.

## 7. Remaining external assurance

Production-ready code does not replace the hotel's operational controls. Before a real launch the
hotel must approve the workforce identity-verification procedure, nominate access reviewers,
connect and certify its OIDC/SCIM provider where used, perform browser/authenticator
interoperability tests, complete the annual third-party penetration test required by
`NFR-SEC-012`, and retain evidence of access reviews and offboarding drills.
