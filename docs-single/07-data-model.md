# 07 — Data Model (Overview)

> **Doc control** — Status: Draft v1.4 · Owner: Platform lead · Last reviewed: 2026-09-05 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

This is a logical data model — the entities, key fields, and relationships — not the final
DDL. Realisation detail (indices, JSONB shapes, enums) is implementation concern.

**Tenancy note (single-tenant variant).** Each hotel customer runs in its own Docker stack
with its own Postgres and Valkey — cross-hotel isolation is at the container/DB boundary.
Within an instance, a hotel group may operate **one or many properties**; nearly every table
carries `propertyId` to scope data to a property. Keeping `propertyId` on rows also makes a
future pivot to the multi-tenant SaaS variant (`../docs-saas/`) a no-op for application code.

## 1. Tenancy & identity

### `Property` (hotel; an instance may hold one or many)

`id`, `name`, `group_id`, `base_currency`, `time_zone`, `locale`, `tax_config`,
`service_charge_policy`, `gratuity_policy`, `branding`, `allergen_standard`
(`eu14|us9|custom`), `allergen_tags[]`, `status`, `created_at`.
`retention_policy` stores independent day counts for guest contact data, delivery proofs,
abandoned carts, push subscriptions, financial records, and audit logs.

### `Outlet` (F&B unit inside a property)

`id`, `property_id`, `name_i18n`, `type` (in_room_dining|restaurant|lobby_bar|pool_bar|spa),
`qr_token`, `daypart_config`, `lead_time_minutes`,
`min_order_amount`, `is_accepting_orders`, `paused_reason`, `status`.

### `Room`

`id`, `property_id`, `number`, `floor`, `section`, `qr_token`.

**QR granularity (`FR-AC-005`).** In-room dining uses a **per-room** token and seated outlets
use a **per-table** token, because `FR-GS-001`/`G-05` require the destination to resolve from
the code without the guest typing anything. Outlet-level tokens are for standing outlets
(pool bar, lobby bar) where no room or table applies. `02` §2 recommends a single QR per
_property_ on the grounds that the menu does not vary room-to-room — true of the menu, but it
would forfeit automatic room detection, so we deliberately depart from it. The operational
cost that recommendation was avoiding (reprinting on re-target) is solved instead by the
stable-identifier rotation scheme in `FR-AC-006`.

### `Table`

`id`, `outlet_id`, `label`, `qr_token`, `section`, `seats`.

### `User` (staff/admin)

`id`, `property_id?` (null = group admin), `email`, `name`, `password_hash?`, `sso_subject?`,
`status`, `mfa_secret`, `created_at`.

### `Role` / `RoleAssignment`

`Role` enum: `group_admin|property_admin|manager|waiter|kitchen|bar|runner|front_desk`.
`RoleAssignment`: `user_id`, `property_id`, `outlet_id?`, `role`, `scope`.

### `GuestSession`

`id`, `outlet_id`, `room_id?`, `table_id?`, `qr_token`, `signed_token_hash`,
`device_language`, `dietary_pref`, `notify_phone_enc?`, `notify_phone_purge_at?`,
`created_at`, `last_seen_at`.

**Personal data.** The session holds **no guest personal data except `notify_phone_enc`** —
a phone number the guest supplies to receive SMS (`FR-GS-007..009`). It is written only
alongside a granted `sms` `ConsentRecord`, stored encrypted at rest, never returned in a
response body, never emitted to telemetry (`11` §4.7), and erased by the retention sweep at
`notify_phone_purge_at` (default 30 days after order completion) or immediately on consent
withdrawal. Earlier revisions of this document asserted "no PII stored" while `14` §5 made
SMS the primary Nigerian notification channel — those cannot both be true, and this is the
resolution. Language and dietary preference are not treated as personal data here, but note
that dietary preference can be health-adjacent: keep it on the session, never in analytics
exports.

## 2. Catalog (shared dish database)

### `MenuItem` (the _dish definition_, shared across outlets of a property)

`id`, `property_id`, `sku`, `base_name_i18n`, `base_desc_i18n`,
`allergen_tags[]` (EU-14/US-9 structured enum), `dietary_tags[]` (vegan|halal|kosher|gf…),
`image_url`, `cost_price_cents`, `is_active`, `created_at`.

### `MenuItemTranslation` (per-language, versioned, human-reviewed)

`id`, `menu_item_id`, `language`, `name`, `description`, `allergen_disclosure`,
`reviewed_by`, `reviewed_at`, `version`, `status`.
Separating translations from auto-translation is deliberate: allergen accuracy across
languages must be human-vetted, never silently machine-translated.

### `ModifierGroup`

`id`, `menu_item_id`, `name_i18n`, `type` (single|multi), `min`, `max`.

### `ModifierOption`

`id`, `modifier_group_id`, `name_i18n`, `price_delta_cents`, `allergen_tags[]`.

### `MenuCategory`

`id`, `property_id`, `parent_id?`, `code`, `name_i18n`, `description_i18n?`, `sort_order`,
`is_active`, timestamps. A property code is unique; the service prevents hierarchy cycles and
deactivating a category with active children. `MenuItem.category_id?` assigns a dish to one
navigation category while preserving an explicit uncategorised state.

### `OutletMenuItems` (the cross-table: which dishes an outlet serves + at what price)

`id`, `outlet_id`, `menu_item_id`, `price_cents`, `currency`, `is_available`,
`availability_windows[]` (daypart JSONB), `sort_order`, `featured`.

### `Availability86` (sold-out)

`id`, `outlet_menu_item_id`, `reason`, `created_by`, `created_at`, `expires_at?`.
When present → item hidden/disabled on that outlet's menu, broadcast via WS.

## 3. Cart & order

### `Cart`

`id`, `guest_session_id`, `outlet_id`, `scheduled_for?`, `status`
(open|placed|abandoned), `updated_at`.

### `CartItem`

`id`, `cart_id`, `outlet_menu_item_id`, `quantity`, `selected_modifiers[]` (JSONB:
`{group_id, option_id, qty}`), `notes`, `unit_price_cents` (snapshot), `line_price_cents`.

### `Order`

`id`, `property_id`, `outlet_id`, `guest_session_id`, `room_id?`, `table_id?`,
`number` (human-readable per outlet/day sequence), `status` (enum, see `04` state machine),
`is_synthetic` (bool, default false — monitoring orders, excluded from KDS/folio/analytics
per `FR-KT-010`), `placed_at`, `accepted_at?`, `ready_at?`, `out_at?`, `delivered_at?`,
`cancelled_at?`, `cancel_reason?`, `subtotal_cents`, `tax_cents`, `service_charge_cents`,
`tip_cents?`, `total_cents`, `currency`, `delivery_eta_seconds`, `revision` (monotonic),
`payment_method` (room_charge|card), `created_by_staff?`, `notes`.

### `OrderItem`

`id`, `order_id`, `outlet_menu_item_id`, `menu_item_snapshot` (JSONB: name in guest's
language, allergen tags, modifiers, price), `quantity`, `unit_price_cents`,
`line_price_cents`, `status` (pending|preparing|ready|void), `void_reason?`.

### `OrderEvent` (append-only audit/lifecycle log)

`id`, `order_id`, `from_status`, `to_status`, `actor_type` (guest|kitchen|runner|manager|
system), `actor_id?`, `note?`, `revision`, `created_at`. Drives status history,
SLA/analytics, and the client re-sync protocol.

### `PrintJob` (durable thermal fallback)

`id`, `property_id`, `outlet_id`, `order_id` (unique), `provider`, `endpoint`, `payload`
(immutable ESC/POS bytes), `payload_hash`, `status` (pending|printing|failed|printed|dlq),
`attempts`, `next_attempt_at?`, `last_error?`, `printed_at?`, timestamps. Synthetic and
unreleased scheduled orders never create jobs. Retries reuse the same bytes and idempotency key.

### `Payment`

`id`, `order_id`, `method` (room_charge|card), `provider` (pms|paystack|flutterwave|stripe|adyen|…),
`provider_ref`, `provider_transaction_id?`, `amount_cents`, `currency`, `status`
(pending|authorised|captured|refunded|voided|failed), `idempotency_key`, `authorised_at?`,
`captured_at?`, `refunded_amount_cents`,
`created_at`.

### `PmsPosting`

`id`, `order_id`, `pms_vendor`, `pms_folio_ref`, `amount_cents`, `status`
(pending|posted|failed|reversed), `attempts`, `last_error?`, `vendor_raw_response?`,
`idempotency_key`, `created_at`, `updated_at`.

### `FirsInvoiceRecord` (FIRS e-invoicing — Domain FE, `12` §3.2.12)

`id`, `order_id`, `provider` (the FIRS-licensed integration service the hotel selected),
`invoice_type` (b2c|b2b|b2g), `merchant_tin` (the hotel's TIN), `buyer_tin?`, `buyer_name?`
(required for b2b/b2g), `invoice_number` (FIRS-compliant number, often derived from order
number), `payload_hash` (for idempotency), `status` (pending|transmitted|cleared|reported|
rejected|failed), `firs_reference?` (the clearance/reporting token returned by MBS),
`firs_qr?` (the QR FIRS returns for the receipt), `transmitted_at?`, `cleared_at?`,
`reported_at?`, `error_code?`, `error_message?`, `provider_raw_response?` (JSONB),
`idempotency_key` (derived from `{order_id, invoice_revision}`), `sandbox` (bool —
`FR-FE-013`), `created_at`, `updated_at`.

Append-only — a re-transmission or a status change writes a new row (or a new
`FirsInvoiceEvent` child), never mutates the prior record. The order's FIRS state is the
latest row's status; `Order.receipt_issuable` is `true` only when this status is `cleared`
(B2B/B2G, `FR-FE-004`) or `reported` (B2C, `FR-FE-003`); `FR-FE-006` governs what the
receipt renders from this row.

### `FirsProviderConfig` (per-property, admin-managed)

`id`, `property_id`, `provider` (matches `FIRS_PROVIDER` env), `mode` (live|sandbox|disabled),
`merchant_tin`, `credentials_ref` (vault reference — secrets never persisted as plaintext),
`transmission_schedule` (e.g. "24h" for B2C reporting), `created_at`, `updated_at`.

### `PropertyIntegrationConfig` (per-property, admin-managed)

`id`, `property_id`, `pms_provider`, `pms_credentials_ref?`, `psp_provider`,
`psp_credentials_ref?`, `printer_provider`, `printer_endpoint?`,
`printer_credentials_ref?`, `created_at`, `updated_at`. Credential fields accept only
vault/managed-secret references; plaintext secrets are rejected and audit events record only
whether a reference is configured.

### `TableMerge` / `TableMergeMember` / `OrderLocationEvent`

`TableMerge` records outlet, combined label, active/dissolved state, creator and dissolution
evidence. `TableMergeMember` records join/leave timestamps; a partial unique index permits only one
active membership per table. `OrderLocationEvent` records from/to table, actor, reason and time in
an append-only table protected by database triggers.

### Restaurant finance

- `ExpenseCategory` and `Supplier` are property-scoped reference data.
- `Expense` stores outlet/category/supplier/schedule/business-day references, incurred date,
  integer-minor amount, ISO currency, payment method, reference, remarks, and the complete
  draft/submission/decision evidence.
- `RecurringExpense` stores frequency, interval, due window and next occurrence. The pair
  `(recurring_expense_id, recurring_occurrence_on)` is unique.
- `Budget` stores an inclusive period and optional outlet/category scope.
- `BusinessDay` stores opening float and actor, immutable close figures, counted cash, variance and
  closer. A partial unique index permits one open day per outlet.
- `CashMovement` is append-only and stores signed paid-in/out, adjustment, or cash-expense movement
  with actor/reason/reference. Database triggers reject update/delete.

## 4. QR & outlets

### `QrToken` (issued/dynamic)

`id`, `outlet_id?`, `room_id?`, `table_id?`, `public_ref` (**stable**, printed), `token_hash`,
`issued_at`, `rotated_from?`, `rotated_at?`, `revoked_at?`, `status`.

**Rotation without reprinting (`FR-AC-006`).** The printed URL carries `public_ref`, which
never changes for the life of the physical card. Rotation mints a new signing secret and a
new `token_hash` row linked by `rotated_from`; resolution is a server-side lookup on
`public_ref` that walks to the current active row. There is deliberately **no `expires_at`**
on the printed component — a time-limited signature in a laminated card would invalidate
every card in the hotel at expiry, which is the contradiction earlier revisions carried
(`04` §2 called the token "short-lived" while `FR-AC-006` required printed cards to stay
valid). Revocation is `revoked_at` on the row, which takes effect immediately and is what a
compromised or replaced card uses.

## 5. Realtime subscription state

Stateful transient state lives in Valkey; persistent state in Postgres:

### `OrderRevision` (Valkey, hot)

`{order_id → revision}` for dedupe, and `guest:{sessionId}` last-known status for fast
re-sync on reconnect.

### `IdleKdsState` / runner claim locks (Valkey)

Per-ticket locks for `claimed_by_runner_id` with TTL to survive drops + auto-release.

## 6. Audit & compliance

### `AuditLog`

`id`, `actor_id`, `actor_type`, `property_id`, `action`, `target_type`, `target_id`,
`before` (JSONB), `after` (JSONB), `reason?`, `ip`, `user_agent`, `created_at`.

### `ConsentRecord` (NDPA / GDPR)

`id`, `guest_session_id?`, `user_id?`, `scope` (analytics|marketing|**sms**), `granted`,
`version` (of the notice presented), `created_at`, `withdrawn_at?`.
An `sms` record with `granted = true` and no `withdrawn_at` is the **only** lawful basis for
writing `GuestSession.notify_phone_enc` or dispatching a Termii message (`FR-GS-008`).

### `FinancialArchive`

Immutable annual-export metadata: `id`, `property_id`, `calendar_year`, `object_key`,
`sha256`, `size_bytes`, `record_count`, `retained_until`, `created_at`. The referenced
gzip JSON object contains the completed year's non-synthetic orders and related line items,
events, payments, PMS postings, FIRS invoice records/raw responses, manager actions, and
delivery exceptions. The S3-compatible bucket must enforce server-side encryption and
Object Lock through `retained_until`.

## 7. Reporting/analytics (derived)

Materialised/aggregated rather than fully normalised; refresh on a schedule:

- `daily_outlet_summary` (orders, revenue, void%, comp%, AOV, p50/p95 delivery time).
- `item_popularity` per outlet/day.
- `abandonment_funnel` (scans → menu viewed → cart started → order placed).
- `peak_hour_heatmap`.

## 8. Key relationships (ER summary)

```
Group ──< Property ──< Outlet ──< OutletMenuItems >── MenuItem ──< Translation
                       Outlet ──< Table                   │
                       Outlet ──< QrToken                  ├──< ModifierGroup ──< ModifierOption
                  Property ──< Room                              │
                                                                 │
GuestSession ──< Cart ──< CartItem >── OutletMenuItems           │ allergen/dietary tags inherit
     │                                                           │
     └─────< Order ──< OrderItem >── OutletMenuItems ────────────┘
                 │
                 ├──< OrderEvent          (append-only lifecycle)
                 ├──< Payment             (1..n: split/refunds)
                 ├──< PmsPosting           (0..n: retries)
                 ├──< FirsInvoiceRecord    (0..n: transmissions + status changes — `12` Domain FE)
                 └─ revision drives WS dedupe

User ──< RoleAssignment ──> Property/Outlet
Property ──< FirsProviderConfig   (per-property: provider, mode, TIN, credentials vault ref)
AuditLog, ConsentRecord cut across all the above.
```

## 9. Storage & scaling notes

- All money fields are integer **minor units** (the Nigerian deployment stores Naira as
  integer **kobo**) with an explicit `currency` — never float. Field names use the `_minor`
  suffix rather than `_cents`, since "cents" is wrong for NGN.
- **Analytics aggregates and the reporting views in §7 must filter `Order.is_synthetic =
false`.** A monitoring order that reaches a revenue report is a data-integrity bug, not a
  cosmetic one.
- **`FirsInvoiceRecord` is never exported to the central telemetry sink and never carries
  guest PII beyond what the receipt itself shows.** It is part of the ~6-year financial
  record set covered by `NFR-COMP-006` / `FR-FE-012` and is included in the annual archival
  export (`11` §4.7). Provider credentials live only in the vault ref on
  `FirsProviderConfig.credentials_ref` — never as plaintext in the DB or in app config.
- Translations stored as **rows, not JSON columns** to keep fidelity, audit, and search.
- `OrderItem.menu_item_snapshot` (JSONB) freezes the menu at order time — later menu
  edits never retroactively change a past order.
- `revision` on `Order`/`OrderEvent` is monotonic per order → idempotent client re-sync.
- Within an instance, indexes lead with `property_id`; cross-hotel isolation is at the
  container/DB boundary (one Postgres per hotel). Keeping `property_id` on rows makes a
  future multi-tenant pivot a no-op.
- One logical DB per hotel stack means each hotel's data, backups, and restore drills are
  independent — a per-hotel restore never touches another hotel.
