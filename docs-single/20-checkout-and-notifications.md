# Checkout and notification settings

## Hotel-wide allergen switch

QR Admin → Settings → Allergen Policy → **Enable the hotel allergen feature**.

The switch defaults to enabled for existing hotels. Disabled means no allergen menu filtering, guest disclosures, option tags, conflict checks, cart/checkout acknowledgements, allergy chat, operational ticket flags, printer warnings or substitution acknowledgements. Dietary preferences remain available. Saved dish tags, guest exclusions, existing acknowledgements and historic order records are retained for reactivation. Historical exports are not rewritten. Re-enable the switch to restore enforcement using saved preferences.

Changing jurisdiction or tags still requires a valid complete preset or reviewed custom selection; disabling the feature does not erase this configuration. Legacy API clients that omit `enabled` preserve the current switch.

## Checkout

All ten guest designs share a responsive checkout with hosted payment, room charge verification, cash, billing, optional SMS consent, scheduling, loyalty and authoritative totals. Display-currency estimates remain separate from charge currency; split payments use the base currency. No card details are collected by HotelQR.

Ambiguous order/payment requests retain their idempotency key and lock the associated fields. Retrying a saved order resumes payment without creating another order. A definitive payment validation error allows correction; a saved-order link remains available. Browser storage is optional.

## Notification Settings

All four pages use the portal's existing surfaces, colours and inherited typography. The overview reads saved email, SMS and webhook state; unavailable channels show an error state instead of a configured status. Email and SMS use Connect → Verify → Enable progress, provider-specific credentials, saved-secret retention, explicit save/discard controls and guarded navigation. A pending save blocks navigation; unsaved connection drafts block test sends until saved or discarded. Receipt verification is required before activation.

Webhook endpoints support name/URL/event search and status filters, with a table on desktop and stacked cards on smaller screens. The endpoint drawer organizes destination, status and selected events. Delivery history distinguishes loading, errors and empty results, and offers explicit replay for active endpoints' dead-letter deliveries. Signing secrets can be copied when first issued and are never loaded from saved endpoints. These interface changes require no new migration or provider activation.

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
