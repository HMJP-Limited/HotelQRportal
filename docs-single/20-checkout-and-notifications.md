# Checkout and notification settings

## Hotel-wide allergen switch

QR Admin → Settings → Allergen Policy → **Enable the hotel allergen feature**.

The switch defaults to enabled for existing hotels. Disabled means no allergen menu filtering, guest disclosures, option tags, conflict checks, cart/checkout acknowledgements, allergy chat, operational ticket flags, printer warnings or substitution acknowledgements. Dietary preferences remain available. Saved dish tags, guest exclusions, existing acknowledgements and historic order records are retained for reactivation. Historical exports are not rewritten. Re-enable the switch to restore enforcement using saved preferences.

Changing jurisdiction or tags still requires a valid complete preset or reviewed custom selection; disabling the feature does not erase this configuration. Legacy API clients that omit `enabled` preserve the current switch.

## Checkout

All ten guest designs share a responsive checkout with hosted payment, room charge verification, cash, billing, optional SMS consent, scheduling, loyalty and authoritative totals. Display-currency estimates remain separate from charge currency; split payments use the base currency. No card details are collected by HotelQR.

Ambiguous order/payment requests retain their idempotency key and lock the associated fields. Retrying a saved order resumes payment without creating another order. A definitive payment validation error allows correction; a saved-order link remains available. Browser storage is optional.

## Notification Settings

All notification pages use the portal's existing surfaces, colours and inherited typography. The overview reads saved email, SMS and webhook state; unavailable channels show an error state instead of a configured status. Email and SMS use Connect → Verify → Enable progress, provider-specific credentials, saved-secret retention, explicit save/discard controls and guarded navigation. A pending save blocks navigation; unsaved connection drafts block test sends until saved or discarded. Receipt verification is required before activation.

Webhook endpoints support name/URL/event search and status filters, with a table on desktop and stacked cards on smaller screens. The endpoint drawer organizes destination, status and selected events. Delivery history distinguishes loading, errors and empty results, and offers explicit replay for active endpoints' dead-letter deliveries. Signing secrets can be copied when first issued and are never loaded from saved endpoints. Connection-page interface changes require no provider activation; the notification centre schema is described below.

- **Notification Channels:** connections overview and links to each channel.
- **Email Settings:** SMTP with TLS (465/587/2525), Resend API and Brevo API, encrypted credentials, per-provider retention, signed inbound delivery events and a separate test/receipt verification form. Tests go only to the signed-in owner's account email. Custom subject and message are supported; the verification code is always appended. Verify sender domain and provider approval before enabling.
- **SMS Settings:** Termii, Twilio and Africa's Talking; per-hotel encrypted and provider-bound credentials, optimistic revisions, disabled until a receipt test is confirmed. Saved blank credentials retain that provider's key. Tests require a phone you control in E.164 format, may incur charges, and are limited to one per minute. Codes expire after 15 minutes with five attempts and are bound to the requesting owner. Provider acceptance is distinct from delivery. Transient/ambiguous sends are not silently retried. Guest messages still require the latest active SMS consent.
- **Webhook Settings:** named HTTPS endpoints, seven selectable hotel events, active/disabled status, generated signing secrets shown once, rotation, delivery history and explicit dead-letter replay. Endpoints start disabled in the UI so the receiver can install the secret first. Existing integrations retain their status. Requests use existing SSRF protection, pinned HTTPS resolution, signed raw bodies, durable outbox and backoff. Receivers must validate signatures, reject stale timestamps and deduplicate event IDs. Inbound email delivery callbacks are configured separately in Email Settings.

No saved SMS row means the existing deployment configuration continues to apply. Reading settings never adopts or changes deployment credentials. Saving the first managed SMS connection disables it until verified; complete setup before relying on that connection. Production startup's existing legacy SMS configuration validation remains in force; `SMS_PROVIDER=none` can be used for installations that exclusively use managed connections.

Provider references:

- [Termii Messaging API](https://developer.termii.com/messaging-api): use the account-specific HTTPS base URL and approved sender; DND is required here for transactional order messages and verification.
- [Twilio Message resource](https://www.twilio.com/docs/messaging/api/message-resource): Account SID, Auth Token and approved sender number/ID.
- [Africa's Talking official SMS SDK](https://github.com/AfricasTalkingLtd/africastalking-node.js/blob/master/lib/sms.js): production username, API key and approved sender ID.

## Deployment

Apply `20261116070000_notification_channels_and_allergen_switch` before starting the new API. It adds the enabled-by-default property switch and encrypted SMS configuration table. Rebuild generated Prisma client, contracts, API, guest, staff and QR Admin. The migration is additive; rollback can retain its columns/table. Back up the database and freeze all actual service images/environment/mounts before release. Never run migration/tests against production implicitly.

Validate provider transport using local mocks. Live tests must not send email/SMS, dispatch webhook events, create paid orders or change active hotel settings without explicit authorization for that action and recipient. Live guest checkout validation can use an isolated session/cart and must clear it afterward.

## Notification templates, event rules and shared history

QR Admin → **Notification Settings** now includes **Templates**, **Event Rules** and **Delivery History**, alongside the four connection pages. Each uses the active portal's surfaces, typography and colours, responsive cards and drawers. The catalogue covers order acceptance/cancellation/readiness, runner dispatch, delivery completion, missing-item resolution, substitution, and report readiness.

Templates are plain text, with allowlisted variables, fictional server-rendered previews, English/Pidgin/French variants, optimistic publish revisions, audited changes and restore-to-default. Queued operational deliveries retain an encrypted rendered snapshot and template revision. Verification codes are protected system messages: they cannot be customized or routed through event rules, and their contents are never retained in history.

Operational **email goes to selected staff**, as configured in Event Rules. Recipients must first have a verified email and operations access in Reports → Report Recipients. At send time, HotelQR rechecks the current user status, email, pack/outlet scope, current rule and verified email connection. Guest ordering does not collect an email address for these alerts. SMS targets the guest's encrypted phone only while their latest SMS consent is active. Push targets each active guest browser subscription separately. Report-ready rules control email; report schedules, recipient scope and existing in-app report notifications remain authoritative. Report SMS and staff browser push are not offered as unsupported routing options.

Defaults preserve existing guest order alerts: accepted/cancelled use SMS, ready/runner dispatch use SMS + push, and delivered/missing/substituted use push. Report-ready email remains enabled under existing verified schedules and recipient choices. There is **no historical order backfill** and no new operational staff email enabled by migration.

Order transitions and their notification outbox entry commit atomically. A persistent worker recovers missed/restarted dispatches, deduplicates events and leases attempts. Before sending it rechecks expiry, current order state, consent and recipient access. Superseded messages are skipped. Rate-limit rejections use bounded backoff; ambiguous network/provider acknowledgements become **Outcome unknown** and are never automatically resent. Owner retries require explicit acknowledgement of possible duplication for uncertain sends, and repeat all eligibility checks. Per-browser push requests use encrypted payloads, pinned public HTTPS resolution and no redirects; expired subscriptions are removed.

Delivery History combines operational email/SMS/push, report emails and email/SMS verification attempts. Filter by channel, event, status and UTC date range; keyset pagination remains stable while new messages arrive. Recipients are masked in lists. Owner-only drawers show attempts, provider acknowledgements and retained message snapshots. **Accepted by provider is not confirmed inbox/handset delivery**; push services cannot confirm that a notification appeared on screen. Existing authenticated Resend/Brevo callbacks and signed SMTP events reconcile email statuses and suppress bounced/complaining current addresses. Older report attempts may lack individual attempt snapshots.

Message snapshots are encrypted and removed after seven days; operational history and outbox records are removed after 90 days. Report metadata follows report retention. Security test records have no content snapshots. Email/SMS connections still require configured credentials and verification before activation; no external test sends are performed as part of automated acceptance.

### Notification centre release

Apply additive migration `20261116120000_notification_centre` before starting the new API, regenerate Prisma, and rebuild contracts/API/QR Admin. It adds templates, rules, events, deliveries and attempts, plus nullable report-email snapshot fields; it does not rewrite printing, ID-card or report layouts, settings or QR tokens. API-only rollback may retain the additive schema. Use a private database backup and a frozen runtime snapshot. Run acceptance against a disposable `_test` database and isolated queues; packaged startup must also be tested with external egress disabled.
