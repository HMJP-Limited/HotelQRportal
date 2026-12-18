# HotelQR Staff · Pilot 12

Android 1.1.1 (build 12) uses the native staff application ID and pilot signer. Install over the earlier pilot after synchronizing outstanding work. Keep the existing installation and encrypted local data. This pilot follows the Desktop RC27 service workflows. The Windows installer, print drivers and Windows update service remain specific to Windows.

## First shift

1. Confirm the property, outlet and operator. Use the outlet picker to check scope. Changing the appearance under **My profile** takes effect on the next full launch. Enable **Keep screen awake** only on a powered station. Android screen pinning and managed kiosk restrictions depend on the device.
2. Open **Sync centre → Equipment** and check device health and printer routes. In **Home → Print centre → Policy**, compare the paper, copies and automatic events with **QR Admin → Print & Document Management**. The printer settings are local to the Android device.
3. Match the receipt, kitchen and bar printers to the paper. For XP-80 use the 80 mm preset with a 76 or 80 mm document. Check all four edges, totals, readable text and the cut with a test print. Match the model and roll width before saving a backup LAN address. The backup is tried only if the primary connection fails before transmission begins.
4. On a keyboard use F2 for product search in Order, F3 for Order, F4 for Tables, F6 for Cashier, F7 for History, F8 for the current basket, F9 for Incoming and F10 for More. Availability depends on role, current screen, focus and Android key handling.
5. On a shared station, lock before stepping away. Sign out between staff. Check the selected outlet again after sign-in.

## Interruptions and recovery

- **Incoming** separates New and Seen. A direct submission marks the alert seen for the current operator. Check the physical copy before handing over the order. The Android system print dialog cannot confirm output. Mark the alert seen manually after checking paper.
- In **Sync centre → Printing**, retry a failed acknowledgement without printing again. Review uncertain output before requesting a reason-coded copy. A second print can duplicate a ticket even if the device lost the original response.
- If an automatic receipt is waiting for preparation, check the payment first, then retry preparation. Never take payment again to trigger a print. Review queued work before switching users, updating, or clearing device storage.
- **Shift readiness** summarizes local work and authorized payment queues. Verify the till balance, complete closeout and print the final Z report.

## Supervisor alerts

1. Select the outlet. A shift manager, property administrator or hotel owner with access to that outlet can open **My profile → Supervisor alerts**. Set **Escalate unread work after** to 2, 5, 10 or 15 minutes or **Off**, then tap **Save outlet alert settings**. The default is five minutes. This setting applies to every supervisor at that outlet. Changes are recorded in the audit history.
2. On each phone, open **Notifications → Order alerts**. Grant notification permission and check that **Push enabled** appears. If the phone is limited to foreground sound, keep the app open. Silent mode and Android channel settings can affect delivery.
3. The server checks every minute for unread orders awaiting acceptance, orders awaiting collection and unverified manual transfers or terminal payments. Push alerts cover work less than 24 hours old. Only signed-in supervisors with an active session and an eligible device are targeted. Staff can open Notifications to see older outstanding reminders. The lock-screen message omits guest and payment details.
4. **Reviewed** clears your reminders for the displayed group up to the latest item shown. Other supervisors retain their reminders. Check the original queue separately. Only authorized staff can accept an order, dispatch it or verify a payment. Personal sound reminders remain separate from escalation.

## Language

Choose **Language** at sign-in or in **My profile**. English, Naijá, Français and العربية are available. The choice is saved on the device. Arabic uses right-to-left layout. Product names use the hotel's translation when available. The hotel controls printed documents, and their language may differ from your screen. Android controls system dialogs and notification permissions.

## Managed update checks

Use **QR Admin → Software & Devices → Mobile Updates**. Select Android, approved pilot devices, a maintenance window, and an authorized HTTPS download URL. Select the matching APK locally to calculate its SHA-256. The file picker computes the digest locally. Host the package separately. Save with owner verification. Leave the hotel-wide minimum unchanged until all devices can upgrade.

Starting with Pilot 12 on Android 10 or later, a digest-backed offer checks available storage, download length (up to 200 MiB), SHA-256, package identity, version, increasing build number and signing certificate. Use a direct URL with Content-Length. After verification open the APK from Downloads and approve installation on the device. Offers without a digest use the operating system link handler. Pause future offers if a pilot fails. Issue a higher signed build to replace installed software.

Review check-in time, storage, notification permission, queued work, latest print duration and installation state in QR Admin. Confirm actual notification delivery separately. Before wider release, test the target handset, physical printer, power and LAN interruptions, drawer, payment terminal and lock-screen notification delivery with approved test data.
