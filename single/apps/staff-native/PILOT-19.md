# HotelQR Staff for Android · Pilot 19

Version 1.8.0, build 20. Install the [signed Android APK](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot19-1.8.0.apk) over Pilot 18. Check the [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot19-1.8.0.apk.sha256). Finish outstanding sales and print reviews before installing. Keep app data. This build uses the existing Android pilot signing identity.

## Print a bill or receipt

1. Confirm the operator, outlet and paper size in Print centre. Automatic mode follows the hotel's document settings and payment status.
2. In Printers, configure the primary route and any matching backup. Check connection, choose Calibrate & test and test each configured printer. Check alignment, both edges, density, feed and cutter support before saving. A checked ticket is an operator confirmation. It expires after eight hours or a route change.
3. Print once. A network delivery acknowledgement does not prove that paper emerged. Check the printer before taking further action. A server reservation is made before sending an original. Another Pilot 19 station sees the reservation even if the first station died before reporting. A failed or cancelled attempt can therefore require a marked copy. Earlier clients do not take part in the reservation protocol.
4. Use History and provide the reason for another copy. The recent list holds 500 jobs. The local duplicate index survives list rollover. QR Admin can see submitted outcomes. Never re-send an uncertain payment to get another receipt.
5. For a paid sales receipt, scan the staff lookup QR from the staff scanner while online. Check the outlet, order number, amount, payment records and status. Access requires sales document permission. This code identifies a live hotel record. Fiscal verification remains separate.
6. For summaries, choose whether to include transaction details. Use direct thermal printing when available. With Android system printing, inspect scaling and the selected service before confirming.

## Recover a shift

- Open Sync centre → Incidents to review the selected outlet, pending actions and printer state. Use Printing to resolve uncertain jobs. Use Equipment to check connectivity, battery, storage and notification settings. Review shift readiness and sync before handover.
- In Printing → Offline copies choose off, 12, 25 or 50 documents and a 1, 4 or 8 hour window. The default is 12 for eight hours. Only eligible automatic PDFs up to the app size cap are retained. Reducing a limit trims older copies. Cached documents remain scoped to the signed-in user and outlet. Offline copies may be stale. Reconnect for current balances.
- Reconcile queued orders while the original operator remains authenticated. If the phone is restarted or the app is stopped, reopen the app and check pending work. Practice till provides a connection loss exercise with sample data.
- For an uncertain terminal or room transaction, check Payment recovery and verify the external reference before retrying. External integrations require the hotel's configured providers.

## Operations

- In the settlement import, select a CSV up to 128 KB with up to 1,000 successful rows. Include reference or tx_ref, currency and amount in major units or amount_minor in minor units. Use decimal points without thousands separators. Review every batch of at most 200 rows and submit it separately. Reopen the file to select another batch. Keep track of accepted batches. Stop and reconcile if a batch response is uncertain.
- For physical counts, scan an exact SKU in the correct product group and outlet. Property-wide inventory staff can compare the count to on-hand and reserved units before posting. Enter individual units. Receiving packs supports a conversion factor.
- In a shared report, tap a preview column to sort or reverse it. Downloads include the complete authorised dataset.
- In Notifications, select and preview an event tone. On supported Android versions use Save tone to Android, then Background sound settings and select the tone on the Android channel. Device permissions, power saving and Do Not Disturb apply. Repeat reminders flag overdue work locally while the app is active. Contact a supervisor explicitly when needed.
- Select an appropriate station layout. The fixed basket replaces the floating control on wide layouts. Managed re-entry requires an enterprise allowlisted station and kiosk policy.

## Rollout and acceptance

QR Admin → Software & Devices → Mobile shows check-ins and an incident filter. A missing check-in may mean the app is closed. Review the timestamp and probe a station before acting. For recovery, select affected approved devices with a known version, supply a newer same-key build, checksum and release notes, and keep the property minimum unchanged. Recovery rolls forward. Do not uninstall a station holding unsynced work.

Before general rollout, validate physical paper output, drawer, power interruption, USB and Bluetooth reconnects, screen-off Firebase delivery and enterprise kiosk behaviour on hotel hardware. Confirm settlement and room posting with each configured external provider. Use a hotel-managed signing and distribution plan for general availability.
