# 08 — API Contracts (REST + WebSocket)

> **Doc control** — Status: Draft v1.4 · Owner: Platform lead · Last reviewed: 2026-09-05 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

This is the target contract surface. All DTOs are defined once as **zod schemas in
`packages/contracts`** and reused across guest, staff, and API; `openapi.json` is generated
from them (`06` §1). On an alternative stack the equivalent generated client must be gated
in CI (`NFR-MAINT-002`). Schemas version with an `X-API-Version` header; breaking changes
ship a new major version under a new path prefix.

Conventions:

- **Origin: `https://order.<hotelbrand>.com`** — one per-hotel branded host for everything.
  REST is under **`/api/v1`**; the WebSocket is at **`/realtime`** on the same origin
  (Caddy routes both — `05` §2.1). There is no separate `api.` subdomain; a split origin
  would add a CORS surface and a second certificate for no benefit at this scale.
- **Every path in this document is relative to `/api/v1`** unless written in full.
- Auth: staff → `Authorization: Bearer <jwt>`; guest → cookie `sid` + signed header.
- Idempotency: write endpoints accept `Idempotency-Key` header.
- Errors: `{ "error": { "code": "string", "message": "human", "details": {} } }`,
  consistent HTTP status usage.
- Pagination: `?cursor=&limit=`; responses include `nextCursor`.
- All list/detail order/cart/menu endpoints accept `Accept-Language` and return
  translations accordingly.
- **Money** is integer minor units (kobo for NGN) with an explicit currency, never float
  (`NFR-DESIGN-003`).

## 1. Guest REST

### Session & catalog

| Method | Path                            | Purpose                                                                                                                                          |
| ------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST` | `/session`                      | Exchange QR token for a guest session (issues `sid` cookie). Body `{qrToken}`. Returns `{outletId, roomId?, tableId?, outletName, languages[]}`. |
| `GET`  | `/menu`                         | Outlet menu resolved to guest language + active daypart. `?lang=&filter=allergen&dietary=`. Cached edge response.                                |
| `GET`  | `/menu/item/{outletMenuItemId}` | Dish detail in guest language incl. allergens + modifiers.                                                                                       |

### Cart

| Method   | Path                   | Purpose                                                                                                        |
| -------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/cart/items`          | Add item + modifiers + notes. Returns updated cart with price breakdown + **allergen-conflict warnings**.      |
| `PATCH`  | `/cart/items/{itemId}` | Quantity / notes / modifiers.                                                                                  |
| `DELETE` | `/cart/items/{itemId}` | Remove line.                                                                                                   |
| `GET`    | `/cart`                | Current cart + price breakdown (`itemsSubtotal`, `ofWhichVat`, `serviceCharge`, `gratuity`, `total` — see §7). |
| `POST`   | `/cart/validate`       | Validate against current menu state (86s, daypart, minimum) — cheap pre-flight.                                |
| `DELETE` | `/cart`                | Clear.                                                                                                         |

### Order & payment

| Method | Path                   | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/orders`              | Place order. Body `{cartId, paymentMethod, scheduledFor?, allergenAcknowledgements?, buyer?{tin, name, kind:b2b\|b2g}, roomCharge?{roomNumber, guestName}, notify?}`. `roomCharge` is mandatory only for `paymentMethod=room_charge`; the name is verified through a keyed digest and never stored. `buyer` triggers FIRS B2B/B2G pre-clearance (`FR-FE-002`, `FR-FE-004`); `notify = {smsOptIn: bool, phone?: E.164, consentVersion: string}` (`FR-GS-008`). Requires `Idempotency-Key`; returns `{order, firs, etaSeconds, status}`. Card orders remain `cart_pending` until server-side PSP verification promotes them to `placed`. |
| `GET`  | `/orders/{id}`         | Order status, ETA, items, totals (re-sync anchor for reconnecting WS clients).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `GET`  | `/orders/{id}/receipt` | Receipt data. Returns `409 PAYMENT_PENDING` for an uncaptured card order and `409 AWAITING_FIRS_CLEARANCE` for B2B/B2G until cleared or an audited emergency override exists.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST` | `/orders/{id}/cancel`  | Cancel within grace window/if policy allows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST` | `/orders/{id}/tip`     | Tip post-delivery. Idempotent per `{orderId, attempt}`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `POST` | `/orders/{id}/rating`  | Rating + feedback.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Consent (NDPA — `FR-GS-008`, `NFR-COMP-005`)

| Method   | Path               | Purpose                                                                                                                         |
| -------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/consent`         | Current consent state for this session (`analytics`, `sms`) with the version of the notice presented.                           |
| `POST`   | `/consent`         | Grant or update a consent scope. Body `{scope, granted, version, phone?}`. Writes a `ConsentRecord`.                            |
| `DELETE` | `/consent/{scope}` | Withdraw. For `sms`, also erases the stored phone number immediately rather than waiting for the retention sweep (`FR-GS-009`). |

`phone` is the only guest personal datum the platform stores, it is accepted only alongside
a granted `sms` consent, and it is never returned in a response body or emitted to telemetry.

### Notifications

| Method   | Path                                | Purpose                                                                                                |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET`    | `/notifications/push-key`           | Return the property's public VAPID key and whether Web Push is enabled.                                |
| `POST`   | `/notifications/push-subscriptions` | Register or rotate this guest session's browser subscription. The private VAPID key is never returned. |
| `DELETE` | `/notifications/push-subscriptions` | Remove a browser subscription by endpoint.                                                             |

SMS is sent only when the latest `sms` consent record is an active grant and encrypted phone
data still exists. Termii uses the hotel's account-specific HTTPS base URL and transactional
`dnd` route; an unconfigured provider fails closed rather than simulating delivery.

### Payments (card) — server endpoints used with PSP hosted fields

| Method | Path                | Purpose                                                                                                             |
| ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/payments/intent`  | Create a PSP-hosted checkout. Stripe uses a manual-capture PaymentIntent; Paystack/Flutterwave capture immediately. |
| `POST` | `/payments/webhook` | Verify the provider signature and money, then reconcile `authorised`, `captured`, or failed ledger state.           |

A fully authorised Stripe ledger promotes `cart_pending → placed`. The runner's idempotent
`/staff/orders/{id}/delivered` action captures each outstanding authorisation. Repeating delivery
after a provider outage, or submitting the post-delivery tip action, retries only uncaptured
authorisations. Kitchen rejection cancels authorisations; already captured funds follow the refund
path. Stripe uses the `Stripe-Signature` header; the other providers retain their native headers.

### Service

| Method | Path                    | Purpose                               |
| ------ | ----------------------- | ------------------------------------- |
| `POST` | `/service/call`         | Request waiter/service at room/table. |
| `POST` | `/service/bill-request` | Request bill at table.                |

## 2. Staff/Kitchen REST

Auth via JWT with role claims. All scoped by `propertyId`/`outletId` in token.

Before normal staff sign-in, an empty hotel deployment exposes a one-time owner initialization
contract. `GET /auth/setup/status` returns only `setupAvailable`, `setupConfigured`, and the hotel
name; it never discloses the setup code. `POST /auth/setup` atomically creates the first Hotel Super
Admin (`group_admin`) and permanently closes once any such assignment exists. The resulting account
must complete authenticator enrollment before receiving a privileged session.

| Method | Path                 | Purpose                                                               |
| ------ | -------------------- | --------------------------------------------------------------------- |
| `GET`  | `/auth/setup/status` | Report whether protected first-owner initialization remains available |
| `POST` | `/auth/setup`        | Setup-code-gated, atomic creation of the first Hotel Super Admin      |

### Role-bound mobile authentication

| Method | Path                   | Purpose                                                                                           |
| ------ | ---------------------- | ------------------------------------------------------------------------------------------------- |
| `POST` | `/auth/mobile/login`   | Password/MFA sign-in requiring explicit `appRole=waiter                                           | kitchen | bar`; returns refresh in body. |
| `POST` | `/auth/mobile/refresh` | Atomically rotate the mobile refresh token and re-check the account still has the requested role. |

Mobile refresh values belong in the OS secure store. Browser staff authentication continues to use
the Secure HttpOnly refresh cookie and does not expose it to JavaScript.

### Waiter

| Method | Path                                    | Purpose                                                                          |
| ------ | --------------------------------------- | -------------------------------------------------------------------------------- |
| `GET`  | `/staff/outlet/{id}/waiter-board`       | Active table/room orders, payment states, table directory, and open guest calls. |
| `POST` | `/staff/orders/{id}/table-transfer`     | Move an active order to a same-outlet table with reason and immutable history.   |
| `GET`  | `/staff/service-requests?outletId={id}` | List routed guest calls and bill/service requests.                               |
| `POST` | `/staff/service-requests/{id}/claim`    | Atomically claim a guest request.                                                |
| `POST` | `/staff/service-requests/{id}/complete` | Complete the assigned request.                                                   |

### Kitchen

| Method   | Path                         | Purpose                                                                                                                                 |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/staff/outlet/{id}/kds`     | Active tickets for an outlet. Excludes `is_synthetic` orders (`FR-KT-010`).                                                             |
| `POST`   | `/staff/orders/{id}/accept`  | Accept ticket (or auto-accept).                                                                                                         |
| `POST`   | `/staff/orders/{id}/reject`  | Kitchen cannot fulfil: `placed → cancelled` with mandatory `{reason}`; reverses any authorisation and notifies the guest (`FR-KT-009`). |
| `PATCH`  | `/staff/orders/{id}/status`  | Advance status (preparing/ready). Per-item via `items[].status`.                                                                        |
| `POST`   | `/staff/outlet-menu/{id}/86` | Mark item 86 (broadcasts to menu). Body `{reason, expiresAt?}`.                                                                         |
| `DELETE` | `/staff/outlet-menu/{id}/86` | Re-enable.                                                                                                                              |
| `POST`   | `/staff/outlet/{id}/pause`   | Pause ordering with reason.                                                                                                             |
| `DELETE` | `/staff/outlet/{id}/pause`   | Resume.                                                                                                                                 |

### Runner

| Method | Path                              | Purpose                                                                              |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------ |
| `GET`  | `/staff/outlet/{id}/ready-queue`  | Tickets ready to deliver.                                                            |
| `POST` | `/staff/orders/{id}/claim`        | Runner claims ticket.                                                                |
| `POST` | `/staff/orders/{id}/out`          | Mark "on the way" (fires guest push + SMS).                                          |
| `POST` | `/staff/orders/{id}/delivered`    | Mark delivered, idempotently capture authorised card funds, and fire the tip prompt. |
| `POST` | `/staff/orders/{id}/partial-void` | Mark line missing/substitute.                                                        |

### Manager/ops

| Method | Path                              | Purpose                                                                      |
| ------ | --------------------------------- | ---------------------------------------------------------------------------- |
| `POST` | `/staff/orders/{id}/refund`       | Refund/void with reason. Idempotent. Large comps require approval scope.     |
| `GET`  | `/staff/property/{id}/live`       | Live overview across outlets.                                                |
| `GET`  | `/staff/outlet/{id}/shift-report` | End-of-shift report.                                                         |
| `POST` | `/staff/orders/{id}/print/retry`  | Reset a failed/DLQ thermal print job; automatic dispatch remains idempotent. |

## 3. Admin REST

| Method                | Path                                               | Purpose                                                                                                                                                                                                                     |
| --------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET/POST`            | `/admin/properties`                                | List/create property.                                                                                                                                                                                                       |
| `GET/PUT`             | `/admin/properties/{id}`                           | Update property (currency, tax policy…).                                                                                                                                                                                    |
| `PUT`                 | `/admin/properties/{id}/allergen-policy`           | Select the complete EU-14 or US-9 preset, or a reviewed custom allergen set. Narrowing is rejected while excluded tags remain in dishes or modifiers.                                                                       |
| `GET/PUT`             | `/admin/properties/{id}/retention-policy`          | Read/update independent retention days for guest contacts, delivery proofs, abandoned carts, push subscriptions, financial records, and audit logs.                                                                         |
| `GET`                 | `/admin/properties/{id}/financial-archives`        | List annual archive integrity/retention metadata.                                                                                                                                                                           |
| `POST`                | `/admin/properties/{id}/financial-archives/{year}` | Idempotently create the Object-Locked gzip financial export for a completed calendar year.                                                                                                                                  |
| `GET/POST`            | `/admin/outlets`                                   | Manage outlets.                                                                                                                                                                                                             |
| `GET/POST/PUT`        | `/admin/menu-items`                                | Shared dish database CRUD.                                                                                                                                                                                                  |
| `GET/POST/PUT`        | `/admin/menu-categories`                           | Property category hierarchy with translation, order, cycle protection, and activation lifecycle.                                                                                                                            |
| `GET/POST`            | `/admin/table-merges`                              | List history or atomically merge two or more free same-outlet tables.                                                                                                                                                       |
| `POST`                | `/admin/table-merges/{id}/split`                   | Dissolve an active merge with a retained reason and member exit history.                                                                                                                                                    |
| `POST`                | `/admin/menu-items/{id}/translations`              | Add/review a translation (versioned).                                                                                                                                                                                       |
| `GET/POST/PUT/DELETE` | `/admin/outlet-menu`                               | Bind dishes to outlets + price + availability windows.                                                                                                                                                                      |
| `POST`                | `/admin/qr/generate`                               | Generate batch of dynamic QR + print-ready PDF (per outlet).                                                                                                                                                                |
| `POST`                | `/admin/qr/rotate`                                 | Rotate outlet token (re-targets every printed card at once).                                                                                                                                                                |
| `GET/PUT`             | `/admin/properties/{id}/integrations`              | Configure PMS, PSP, and KDS/printer provider choices, endpoints, and vaulted credential references for one property. Plaintext credentials are rejected and never audited.                                                  |
| `GET/PUT`             | `/admin/properties/{id}/integrations/firs`         | Configure the property's FIRS provider, `live\|sandbox\|disabled` mode, hotel TIN, transmission schedule, and vaulted credential reference. Disabled properties omit FIRS receipt fields and skip queued/new transmissions. |
| `GET`                 | `/admin/firs/records`                              | Query `FirsInvoiceRecord` — filter by status (pending/transmitted/cleared/reported/rejected/failed), provider, property, date range. The manager reconciliation view (`FR-FE-008`) reads from here.                         |
| `POST`                | `/admin/firs/records/{id}/retry`                   | Manually retry a DLQ'd B2C reporting or B2B/B2G transmission after the worker has given up. Idempotent.                                                                                                                     |
| `POST`                | `/admin/firs/records/{id}/clear-blocking`          | The audit-logged manual override that lets a B2B/B2G folio issue without FIRS clearance during a FIRS outage + end-of-shift emergency (`FR-FE-007`). Reason mandatory; manager approval flow as configured.                 |
| `GET/POST`            | `/admin/users`                                     | Compatibility user provisioning; scoped and step-up protected for writes. Human onboarding uses `/admin/staff/invitations`.                                                                                                 |
| `GET`                 | `/admin/staff`                                     | Search/filter the administrator's property-scoped staff directory and lifecycle totals.                                                                                                                                     |
| `POST`                | `/admin/staff/invitations`                         | Step-up protected one-use invitation; the activation URL is disclosed once.                                                                                                                                                 |
| `PATCH`               | `/admin/staff/{id}/profile`                        | Update in-scope employment profile metadata.                                                                                                                                                                                |
| `PATCH`               | `/admin/staff/{id}/status`                         | Step-up protected activation/suspension/deactivation with reason, session revocation, and last-administrator protection.                                                                                                    |
| `POST`                | `/admin/staff/{id}/password-reset`                 | Issue a bounded one-use recovery URL and revoke existing sessions.                                                                                                                                                          |
| `POST`                | `/admin/staff/{id}/mfa-reset`                      | Step-up protected authenticator reset and session revocation.                                                                                                                                                               |
| `GET/DELETE`          | `/admin/staff/{id}/sessions`                       | Inspect secret-free active session metadata or revoke all sessions with step-up and reason.                                                                                                                                 |
| `GET/POST/DELETE`     | `/admin/users/{id}/roles`                          | Step-up protected role assignment, scoped by property/outlet, with group- and last-administrator protection.                                                                                                                |
| `GET`                 | `/admin/analytics/*`                               | Reports (items, AOV, peak, abandonment, delivery time). Excludes `is_synthetic` orders.                                                                                                                                     |
| `GET`                 | `/admin/audit`                                     | Audit log query.                                                                                                                                                                                                            |
| `GET`                 | `/admin/privacy/consents`                          | Consent register — every `ConsentRecord` with version, grant, and withdrawal state (`FR-AC-015`).                                                                                                                           |
| `POST`                | `/admin/privacy/dsar/export`                       | Export all data held for a staff user.                                                                                                                                                                                      |
| `POST`                | `/admin/privacy/dsar/erase`                        | Erase a staff user's mutable personal data, pseudonymise operational identifiers, and append the decision without modifying retained audit evidence.                                                                        |

### Restaurant finance and closeout

All routes begin `/admin/finance`. Manager access is read/entry scoped; property/group
administrators configure reference data and make approval/close decisions.

| Method         | Path                                    | Purpose                                                                    |
| -------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| `GET/POST/PUT` | `/expense-categories`                   | Expense category lifecycle.                                                |
| `GET/POST/PUT` | `/suppliers`                            | Supplier/payee lifecycle.                                                  |
| `GET/POST/PUT` | `/expenses`                             | Date-range query and draft entry/edit.                                     |
| `POST`         | `/expenses/{id}/submit`                 | Submit a draft/rejected expense.                                           |
| `POST`         | `/expenses/{id}/decision`               | Approve, reject, or void with reason; creators cannot self-approve.        |
| `GET/POST/PUT` | `/recurring-expenses`                   | Recurring schedule lifecycle.                                              |
| `POST`         | `/recurring-expenses/generate/{date}`   | Idempotently materialise due schedules as expense drafts.                  |
| `GET/POST/PUT` | `/budgets`                              | Property/outlet/category period budgets.                                   |
| `GET`          | `/report`                               | Revenue, COGS, margin, approved expense, contribution and budget variance. |
| `GET/POST`     | `/business-days`, `/business-days/open` | List or open an outlet day with float.                                     |
| `POST`         | `/business-days/{id}/movements`         | Append paid-in/out or adjustment.                                          |
| `GET`          | `/business-days/{id}/close-preview`     | Calculate sales, signed movements and expected closing cash.               |
| `POST`         | `/business-days/{id}/close`             | Persist counted cash and variance under optimistic locking.                |

When a property's printer integration is enabled, every eligible newly placed or released
ticket is rendered to immutable ESC/POS bytes and dispatched through the configured HTTPS
printer gateway. The database outbox retries five times before DLQ; the KDS exposes retry
status and a browser-print fallback.

## 4. Hotel Super Admin

The owner portal uses the normal hotel bearer token and requires the `group_admin` role. It is a
whole-hotel view over the current installation, not a cross-customer platform identity.

| Method | Path                   | Purpose                                                                 |
| ------ | ---------------------- | ----------------------------------------------------------------------- |
| `GET`  | `/superadmin/overview` | Hotel-wide operating metrics, properties, orders, alerts and audit feed |
| `GET`  | `/auth/setup/status`   | One-time first-owner availability and Super Admin public origin         |
| `POST` | `/auth/setup`          | Atomically create the first Hotel Super Admin, then permanently close   |

Owner mutations intentionally reuse the audited `/admin`, `/manager`, and `/staff` hotel APIs.
No `/platform/*` route is registered in the active single-hotel runtime. Future vendor fleet
administration belongs to the optional design in `../docs-saas/`.

## 5. Public webhooks (group integrations, v1)

| Event                                                                       | When                                    |
| --------------------------------------------------------------------------- | --------------------------------------- |
| `order.placed`                                                              | Order created.                          |
| `order.status_changed`                                                      | Lifecycle transition (with `revision`). |
| `order.delivered`                                                           | Includes tip + totals for capture.      |
| `payment.captured` / `payment.refunded`                                     | Money events.                           |
| `pms.posted` / `pms.failed`                                                 | Folio events.                           |
| Delivery with signature (HMAC) + retry + DLQ; subscribers verify signature. |

The v1 envelope is `{ version, id, type, occurredAt, propertyId, data }`. Delivery includes
`webhook-id`, `webhook-timestamp`, and `webhook-signature`; the latter is
`v1=<base64url(HMAC-SHA256(secret, "<id>.<timestamp>.<raw-body>"))>`. Consumers must reject stale
timestamps, compare signatures in constant time, and deduplicate on `webhook-id` before applying a
side effect. A non-2xx response or network timeout is retried exponentially up to eight attempts;
the final failure remains visible as `dead_letter` until an administrator replays it.

Property administrators manage endpoints under `/api/v1/admin/properties/{propertyId}/webhooks`.
The signing secret is returned only on create or explicit rotation. Targets must use HTTPS and must
resolve exclusively to public addresses; redirects are not followed.

## 6. WebSocket events

Connection: `wss://order.<hotelbrand>.com/realtime` — the **same origin as REST** — with an
`auth` payload (staff JWT or guest session token). Server places the socket into
role-appropriate rooms (see `05` §3).

### Server → Guest (`guest:{sessionId}`)

| Event            | Payload                            |
| ---------------- | ---------------------------------- |
| `order.status`   | `{orderId, status, revision, at}`  |
| `order.eta`      | `{orderId, etaSeconds, revisedAt}` |
| `runner.at_door` | `{orderId, runnerName?}`           |
| `menu.86`        | `{outletId, outletMenuItemIds[]}`  |
| `outlet.paused`  | `{outletId, paused, reason}`       |

### Server → Kitchen (`kitchen:{outletId}`)

| Event             | Payload                                                |
| ----------------- | ------------------------------------------------------ |
| `order.new`       | full order ticket (incl. allergen flags, instructions) |
| `order.updated`   | `{orderId, revision, partial…}`                        |
| `order.cancelled` | `{orderId, reason}`                                    |
| `menu.ack`        | ack for 86 toggle the client requested                 |

### Server → Runner (`runner:{outletId}`)

| Event            | Payload                                             |
| ---------------- | --------------------------------------------------- |
| `ticket.ready`   | `{orderId, room/table, items[], notes, ageSeconds}` |
| `ticket.claimed` | `{orderId, runnerId}` (so others drop it)           |
| `ticket.revoked` | `{orderId, reason}`                                 |

### Server → Manager (`manager:{propertyId}`)

| Event                       | Payload                          |
| --------------------------- | -------------------------------- |
| `order.new`, `order.status` | summary across outlets           |
| `sla.breach`                | `{orderId, breachType}`          |
| `void.request`              | `{orderId, requestedBy, amount}` |
| `payment.event`             | `{orderId, type, status}`        |

### Client → Server

| Event             | From    | Purpose                                                 |
| ----------------- | ------- | ------------------------------------------------------- |
| `order.subscribe` | guest   | `{orderId}` — re-establish subscription after reconnect |
| `kds.heartbeat`   | kitchen | keep-alive + last-seen revision                         |
| `runner.claim`    | runner  | same as REST `/claim` over WS for latency               |

## 6. Reconnect & consistency protocol

1. Client always tracks the highest `revision` it has seen per order.
2. On reconnect, client issues `order.subscribe {orderId, sinceRevision}`.
3. Server replays all `OrderEvent`s with `revision > sinceRevision` and re-enters the room.
4. New live events resume normally. No missed updates, no duplicates (client dedupes by
   `revision`).

## 7. Sample request/response (illustrative)

```http
POST /api/v1/orders
Idempotency-Key: 7f3e...
Content-Type: application/json
Accept-Language: en-NG
Cookie: sid=...

{
  "cartId": "crt_01HX...",
  "paymentMethod": "room_charge",
  "allergenAcknowledgements": [],
  "notify": { "smsOptIn": true, "phone": "+2348012345678", "consentVersion": "2026-06-01" }
}
```

```json
{
  "order": {
    "id": "ord_01HX...",
    "number": "IRD-0142",
    "status": "placed",
    "revision": 1,
    "currency": "NGN",
    "items": [
      {
        "name": "Jollof rice with grilled chicken",
        "qty": 1,
        "lineMinor": 1200000
      }
    ],
    "totalsMinor": {
      "itemsSubtotal": 1200000,
      "ofWhichVat": 83721,
      "serviceCharge": 111628,
      "gratuity": 0,
      "total": 1311628
    }
  },
  "etaSeconds": 1320,
  "status": "placed"
}
```

### v2 split tender and loyalty

For a split online payment, `POST /api/v1/payments/intent` accepts an optional positive
`amountMinor`. The server caps each part at the order's current outstanding balance and promotes a
card order from `cart_pending` to `placed` only after the sum of captured, net-of-refund ledger
entries covers the immutable order total. At most ten payment rows may be attached to one order;
only one hosted checkout may remain pending at a time.

`POST /api/v1/orders` may include a loyalty redemption:

```json
{
  "loyalty": {
    "memberCode": "MEM-00042",
    "pin": "guest-secret-pin",
    "redeemPoints": 500
  }
}
```

The PIN is verified server-side and never returned or stored by the guest app. Points are reserved
in the serializable order transaction and recorded as an immutable captured tender, not as a
price discount. The order response exposes `payment.capturedMinor`, `payment.outstandingMinor`,
and `payment.partCount`; a fully points-funded card order bypasses the PSP. Property admins manage
accounts and reasoned, idempotent adjustments under
`/api/v1/admin/properties/{id}/loyalty`; guests can verify a balance at
`POST /api/v1/loyalty/balance`. Point value and earn rate are integer minor-unit deployment
settings (`LOYALTY_POINT_VALUE_MINOR`, `LOYALTY_EARN_MINOR_PER_POINT`).

### v2 warehouse export

Property administrators can page the versioned datasets `order_events`, `payments`,
`service_requests`, and `loyalty_entries` from
`GET /api/v1/admin/properties/{id}/warehouse-export`. Pass the returned opaque `cursor` back as
`cursor` on the next request and merge records by their dataset ID under at-least-once semantics.
Payment updates may reappear later with a newer `updatedAt`. The export deliberately excludes guest
session IDs, room/table labels, service-request free text, buyer identity, membership codes/names,
PIN hashes, idempotency keys, staff IDs, and PSP references/raw responses. Every page is audited.

**Reading the totals (`FR-CO-003`).** Amounts are in **kobo**; ₦12,000.00 = `1200000`.

- `itemsSubtotal` is **tax-inclusive** — it is what the guest saw on the menu.
- `ofWhichVat` **discloses** the 7.5% VAT already contained in that subtotal
  (`1200000 − 1200000 ÷ 1.075 = 83721`). It is **not added to the total**; adding it would
  charge VAT twice, which is the bug this contract exists to prevent.
- `serviceCharge` is added once per nonempty order. Percentage fees use the **tax-exclusive**
  base (in this example, `1116279 × 0.10 = 111628`). A fixed fee applies once regardless of quantity.
- For a room destination, pricing uses the hotel's active in-room dining outlet when exactly
  one has a configured policy. Its fee or disabled setting replaces the selling outlet's fee
  across payment methods. Otherwise pricing uses the selling outlet, as it does for table service
  and pickup. The order stays with the selling outlet.
- Manage the Rooms policy in QR Admin → Payment Settings → VAT & Service Charges.
  Assisted menus supply `roomPricing` for room deliveries and `pricing` for other destinations.
  Refresh old menus before quoting rooms offline. Checkout verifies the expected total again.
- `total = itemsSubtotal + serviceCharge + gratuity`.

Rounding is half-up to the nearest minor unit, applied once per line and once per charge
component — never to a running total.

**FIRS fields (Nigeria, `FR-FE-006`, `14` §1.1).** The order response carries a `firs`
object once a transmission has run:

```json
{
  "order": {/* …as above… */},
  "firs": {
    "provider": "<the hotel's selected FIRS provider>",
    "invoiceType": "b2c",
    "status": "reported", // b2c → reported; b2b/b2g → cleared before folio can issue
    "invoiceNumber": "IRD-0142",
    "merchantTin": "20312345678-0001",
    "buyer": null, // b2c: null; b2b/b2g: { tin, name }
    "firsReference": "FIRSR-…",
    "firsQr": "data:image/png;base64,…",
    "transmittedAt": "2026-08-10T11:02:00Z",
    "clearedAt": null, // b2c: null
    "reportedAt": "2026-08-10T11:02:03Z"
  },
  "etaSeconds": 1320,
  "status": "placed"
}
```

For **B2B/B2G** (`buyer` populated), `POST /orders` returns `status: "placed"` and
`firs.status: "pending"`; the folio/receipt endpoint returns a 409 `awaiting_firs_clearance`
until `firs.status: "cleared"` — (**`FR-FE-004`**, `14` §1.1). A B2C order's folio is
issuable immediately (the receipt is bound to `firs.status: "reported"`).

## 8. OpenAPI generation

The full contract is generated to `openapi.json` at build time from the zod schemas in
`packages/contracts` (`zod-to-openapi`). On the recommended TypeScript stack the guest and
staff apps import those schemas **directly**, so there is no generated client to drift and
no CI gate needed to keep it honest — the type system is the gate.

On an alternative stack (Scribe for Laravel, pydantic for FastAPI) the spec is generated
from backend definitions and a TypeScript client is generated from the spec. That client
**must** be regenerated and diffed in CI, failing the build on drift; otherwise the contract
guarantee in `NFR-MAINT-002` is aspirational rather than enforced.

Either way, a versioned spec is published to the internal developer portal and is the
reference for `03` §6 N-03 public webhooks.

The guest receipt surface exposes both `GET /orders/{id}/receipt` (JSON/HTML rendering data) and
`GET /orders/{id}/receipt.pdf` (`application/pdf`). Both enforce guest ownership, captured-payment,
and B2B/B2G FIRS clearance before issuing a receipt; neither response is cacheable.
