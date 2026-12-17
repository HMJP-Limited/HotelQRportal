# HotelQR Staff 1.0.3 • local pilot 7

This pilot uses the existing Android application ID and pilot signing certificate. It points at the hotel's staff host. Signing in there uses **live data**. The server and QR Admin changes in this pilot have only been exercised locally. Use an isolated test host and merchant sandbox for financial testing. No hotel records, charges or credentials are bundled in the new features.

## Staff controls

| Location                            | Procedure                                                                                                                                                                                        | Limits                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| My profile → Printer settings       | Configure receipt, kitchen and bar printers separately. Choose the output width, print a test, and only then opt into silent printing.                                                           | Settings are device-wide. **All stations** prints a consolidated kitchen ticket. Select **Bar** for bar-only output.                                                                       |
| My profile → Check printers         | Check the selected network printer or inspect USB attachment and Bluetooth pairing. Discovery looks for advertised private IPv4 raw-print endpoints. Enter the printer IP manually if necessary. | Bluetooth pairing and USB attachment alone cannot establish that paper is loaded. A successful send cannot prove that a physical ticket emerged.                                           |
| My profile → Print after collection | Cashiers can enable automatic printing for their current outlet. A confirmed manual payment or recorded cash collection triggers one attempt.                                                    | A cancelled or failed print requires a manual reprint. Do not collect the payment again.                                                                                                   |
| Cashier → Bill or receipt number    | Enter a previously printed number to open the saved copy offline.                                                                                                                                | The last 12 opened PDFs per account and outlet can be retained for up to eight hours. Large files are excluded. Offline copies can be stale. Unsynced orders cannot produce paid receipts. |
| Table checks → Print combined bill  | Refresh the table online and print all current rounds, payments and credits, and the balance.                                                                                                    | A separate guest statement, not a fiscal receipt. Individual bills and receipts still use the server PDF settings.                                                                         |
| Cashier → Open cash drawer          | Requires an approved cashier route, drawer enabled, a reason and step-up verification.                                                                                                           | Uses the existing signed equipment gateway. The audit trail records a request. Physically check the drawer.                                                                                |
| My shift                            | Review your own orders, deliveries and cashier collection count for the property-local day.                                                                                                      | These are activity counts. Use the till report for shift reconciliation.                                                                                                                   |
| My profile → Switch staff           | Save the draft if prompted and sign out. Badge mode is selected when the property enables it.                                                                                                    | The next operator must authenticate. Offline switching is unavailable.                                                                                                                     |
| My profile → Repeat unread alerts   | While the app is active, remind every two minutes for unresolved unread work.                                                                                                                    | The worker separately alerts assigned supervisors once per outlet window for unaccepted released orders after five to six minutes.                                                         |
| Runner                              | Queue a claim, departure or delivery while offline. Reconnect and resolve any conflict in the delivery queue.                                                                                    | One action per ticket. The server assignment, status and revision must still match. No offline proof uploads.                                                                              |
| Offline orders                      | Open the outlet online before leaving coverage. The menu snapshot lasts up to eight hours within session limits. Kitchen, runner and table snapshots last up to 30 minutes.                      | Only cash orders can be queued. Sync depends on a valid session and an app process allowed to execute. Reopen or unlock and inspect pending work after connectivity returns.               |

## Administrator rollout

1. Back up the database. Test the migration `20261217050000_staff_releases` with the full preceding migration history. Regenerate Prisma and build the contracts, API, worker and QR Admin together before enabling these controls. Keep the older staff build available for rollback.
2. Open **QR Admin → Access & Audit → Staff mobile**. Use **App updates & diagnostics** to set minimum and latest versions separately per platform. Start with minimum `0.0.0`. Use a validated HTTPS store URL or an approved download host listed in `HOTELQR_UPDATE_HOSTS` (comma-separated hostnames). Publish a tested, installable upgrade before raising the minimum. Changes require owner verification. This checks reported versions, without device attestation. Delivery and installation remain under the user's or device manager's control.
3. Use **Device approval** to block a lost device. The client clears cached feeds, documents, history and checkout URLs on a received revocation. A disconnected device cannot receive an immediate wipe. Unresolved cash submissions and queued actions are intentionally retained under encrypted storage. Use managed-device remote wipe for complete erasure.
4. App render failures are reported after the next successful mobile session update. Diagnostics omit message text, order data and stack traces. Native crash and system termination collection still require an additional monitor.
5. For Android passkeys, configure the hotel's WebAuthn RP ID and HTTPS origin. Set `HOTELQR_ANDROID_ORIGINS` to the approved comma-separated Android signing origins in the form `android:apk-key-hash:<base64url of SHA-256 certificate digest>`. Use the release certificate for production. Publish Digital Asset Links on the RP and staff domains for `com.hotelqr.staffnative`, with the signing certificate fingerprint and the relations `delegate_permission/common.get_login_creds` and `delegate_permission/common.handle_all_urls`. Validate device association before testing. The native credential flow requires Android 14 or later. Browser sign-in remains available. Invitations open the signed-out activation screen, where the link is still checked by the server.
6. For iOS, provision the bundle ID `com.hotelqr.staffnative`, Apple Push Notifications and Associated Domains. Publish the Apple app-site association for the signed app and /activate. Mount the APNs signing key read-only and set `HOTELQR_APNS_P8` to its path, `HOTELQR_APNS_TEAM` and `HOTELQR_APNS_KEY` to the Apple IDs. Match the entitlement and environment. Set `HOTELQR_APNS_SANDBOX=true` only with development provisioning. Rebuild and test on an iPhone. Android uses Firebase HTTP v1 as documented in BACKGROUND-NOTIFICATIONS.md.
7. Test a new order, supervisor alert, read sync, cold open, logout and account switch on two real devices. Repeat after blocking one in QR Admin. Test receipts and bills on the Samsung A57 using Android system print, then with the intended USB, Bluetooth or Ethernet printer. Test cancellation, screen rotation, paper out, power loss and a partial payment.
8. The local APK is an incremental build using the verified Pilot 6 Android resources and libraries plus newly compiled Kotlin, manifest and Hermes bundle. Run a clean native prebuild, Gradle release build and signing pipeline for distribution. Keep the pilot key out of production.

## Vendor integration contract

Use a separate approved HTTPS connector for each vendor account. The following JSON examples describe **server environment variables**. Replace all examples in secret management. These endpoints must be deployed by the integrator. A vendor API base URL alone will not translate this protocol. The connections are disabled unless configured. Invalid or ambiguous matches fail closed.

### Payment terminal

The existing equipment gateway presents the amount. Configure the cashier outlet's terminal target, gateway signing key and provider-specific terminal mapping. The server looks up status independently through `HOTELQR_TERMINAL_BRIDGES`.

```json
[
  {
    "propertyId": "<hotel UUID>",
    "outletId": "<outlet UUID>",
    "target": "pos-a",
    "terminalId": "<merchant terminal ID>",
    "provider": "paystack",
    "url": "https://bridge.example.invalid/terminal/status",
    "token": "<dedicated secret of at least 32 characters>"
  }
]
```

Provider identifiers are `paystack`, `interswitch`, `moniepoint` and `custom`. Use the provider's merchant-issued test terminal and approved API or SDK. For each read-only POST lookup the connector must authenticate the merchant, retrieve the authoritative final settlement result and echo the verified operation, provider, propertyId, outletId, target, terminalId, orderId, currency, amountMinor and reference. The reference binds the order ID, financial revision and amount. Return status `pending` until the provider confirms capture. Only `captured` with a stable unique transactionId can settle the bill. Acknowledging a send or accepting a request never counts as settlement. Do not cache pending responses indefinitely. Never transmit PAN, PIN or CVV to HotelQR.

The cashier screen checks every five seconds for up to two minutes while that bill is displayed. Use **Check terminal again** to resume. After an ambiguous response, inspect the provider receipt and existing transactions before any new collection. The manual path remains available to authorized cashiers. Off-screen webhooks and unattended settlement require a vendor-specific service.

### Property management system

Configure `HOTELQR_FOLIO_BRIDGES` and select the corresponding property provider in QR Admin. Keep `PMS_ADAPTER` at its existing fallback. The connector must translate to the actual PMS and enforce hotel, open stay, folio, allowed posting code and currency checks.

```json
[
  {
    "propertyId": "<hotel UUID>",
    "vendor": "opera",
    "url": "https://bridge.example.invalid/folio",
    "token": "<dedicated secret of at least 32 characters>",
    "start": "2026-12-17T00:00:00Z"
  }
]
```

Vendor identifiers are `opera`, `protel`, `cloudbeds` and `mews`. Set start to the agreed UTC cutover. Old orders are excluded. Each POST authenticates with a bearer token. Persist the idempotency key before posting and return the same result for a repeat. Reject a repeat with a changed amount or folio. Verify and echo vendor, propertyId, operation, reference, original, orderId, folioRef, currency and amountMinor. Include a transactionId and status `posted` or `reversed`. Reversals carry the original posting reference. Reconcile ambiguous responses with the provider before changing configuration. Split transfers from open table checks remain local-ledger only.

## Suggested procurement trials

- Compare [Paystack Terminal](https://paystack.com/docs/api/terminal/), [Interswitch POS Till](https://docs.interswitchgroup.com/docs/pos-till-integration) and [Moniepoint POS](https://docs.pos.moniepoint.com/). Ask for a merchant sandbox, an exact supported terminal model, an external amount handoff and an independent transaction lookup.
- For room charges, compare [Cloudbeds](https://developers.cloudbeds.com/docs/point-of-sale), [Mews](https://docs.mews.com/connector-api/use-cases/point-of-sale) and [OPERA Cloud](https://docs.oracle.com/en/industries/hospitality/opera-cloud/24.3/ocsuh/t_postings_adjustments_posting_charges_to_guest_folios.htm). Ask for test stays, posting codes and reversal access before purchase.
- For a first hardware trial, request an 80 mm Ethernet [Epson TM-T88VII](https://files.support.epson.com/pdf/pos/bulk/tm-t88vii_trg_en_revg.pdf) and a compatible printer-driven drawer. Verify the cable, voltage, pulse settings and paper width with the supplier. Test other models individually before rollout.

## Local test record • 17 December 2026

The pilot is for engineering evaluation. No hotel rollout was performed. To test against an isolated environment, build with `EXPO_PUBLIC_STAFF_ORIGIN` set to the HTTPS test staff origin before bundling. Changing that variable after installation does not redirect an existing APK.

| Check                             | Result                                                                                                                                                                                               | What remains to verify                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff API and worker              | 561 focused tests passed, including 390 authorization cases for ten account groups, three outlet contexts and thirteen actions                                                                       | Use separate test identities on a staged installation. Confirm outlet selection, denied direct actions and logout on shared devices.                                            |
| Native app                        | 63 automated tests passed                                                                                                                                                                            | Run on a Samsung A57, including reconnect during pending cash orders and delivery conflicts. Check all languages and right-to-left layouts. Translation coverage is incomplete. |
| PostgreSQL                        | 31 integration tests passed on an isolated database after migrations                                                                                                                                 | Test backup and restore, migration on a representative copy, and a rollback drill.                                                                                              |
| Connector and Apple signing tests | Five additional tests passed with simulated terminal responses and a temporary signing key                                                                                                           | No provider settlement, PMS charge, Apple delivery or hardware interaction was performed.                                                                                       |
| Receipt rendering                 | The server generated every tested design and paper size with the expected dimensions and header fields. The long receipt and report pagination tests timed out under CPU load and passed separately. | Check margins, cutter behavior, drawer pulse, print cancellation and screen rotation on actual equipment.                                                                       |
| Android package                   | APK v2 and v3 signatures, pilot certificate continuity, archive, bytecode, alignment and SHA-256 checked                                                                                             | No emulator or device install was performed. Do a clean release build and installation test before distribution.                                                                |
| Apple                             | JavaScript bundle exported                                                                                                                                                                           | Requires a signed native iOS build, installed Apple device and APNs delivery test.                                                                                              |

For a vendor trial, start with a single test outlet and low-value sandbox transactions. Test rejection, pending status, timeout after capture, mismatched amount, duplicate reference, restart and reversal. Compare the hotel ledger with the provider ledger before enabling another outlet. Do not retry an uncertain payment as a new sale.

### Final regression results

The final split runs passed 951 core API tests, 91 printing and stationery tests, 102 QR artwork tests, 31 selected PostgreSQL integration tests and 63 native tests. This gives **1,238 passing tests**. The earlier focused API and connector results are included in these counts. Splitting the runs and allowing more time for rendering avoided the combined run's timeout. The accompanying archive contains 36 synthetic PDFs from the server renderer, six designs per paper size. They demonstrate the layouts before physical printer drivers apply margins or scaling.
