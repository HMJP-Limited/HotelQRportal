# HotelQR Staff for Android · Pilot 13

Version 1.2.0, build 13. This Android pilot uses the existing pilot certificate. Check the operator, outlet, app version and pending work before replacing a device. Finish any open shift and reconcile local orders and uncertain print jobs before installation. Upgrade in place to preserve encrypted records. Never uninstall with work outstanding.

## Download and deployment

Staff can use **Download Android app** in the sidebar or profile. Owners can use **Software & Devices → Mobile Updates → Android** or **Staff mobile** in QR Admin. The signed package is also available [directly](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot13-1.2.0.apk) with a [SHA-256 checksum](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot13-1.2.0.apk.sha256). The file is public. Access to work requires sign-in.

For a new portal image, stage the verified binary in the staff distribution directory after the web build with `node scripts/stage-android-pilot.mjs /path/to/signed.apk /path/to/staff/dist` from the single directory. Verify the served digest after deployment. Keep versioned files available for active rollout policies. Avoid committing binaries, private keys or Firebase credentials.

Owners should test with selected approved devices before widening a rollout. For managed offers enter the direct link and matching checksum in Mobile Updates. Use a maintenance window, keep the minimum version unchanged during testing, and pause offers on failure. Android still requires operator installation. Recover with a higher signed build. Do not clear application data to recover from an interrupted update.

## Device and printer setup

1. Sign in once on Android. In QR Admin open **Mobile Updates → Manage mobile devices**. Match the device code and operator. Name the device, choose a start workspace and optional kitchen station, and set offline cash and pinning preferences. A restricted outlet requires every role on the account to be assigned exclusively there. A station is a display filter. Android screen pinning can require local confirmation.
2. Add one route per outlet and document destination. Choose receipt, kitchen or bar and enter a private LAN address and port such as `192.168.1.30:9100`. Match 58, 76 or 80 mm paper, or the XP-80 preset. A backup must have the same capabilities. Save with owner verification. This ends existing sessions on the target device. Install Pilot 13 before assigning a profile.
3. For a replacement, copy the old profile into the new device draft. Verify routes and block the retired device separately. Copying settings never transfers credentials or unsent orders.
4. Sign in and open **Home → Print centre → Printers**. Earlier device-wide printer choices are intentionally unassigned. For each outlet, configure any unassigned routes locally or use Android system printing. Network, USB and paired Bluetooth printers need compatible ESC/POS support. The SUNMI option needs a compatible integrated service. Test the printer, check paper edges and totals, then enable silent printing if required.
5. The hotel print policy still controls document data and design. Preview and check a bill, paid receipt and production ticket with approved test data. Review uncertain output before any reprint. Only a failed connection before transmission can use the backup. A submission confirms handoff, never paper output.
6. In **Sync centre**, review pending work, failed or uncertain prints, equipment and the shift checklist. Reconnection replays eligible work for the signed-in operator across authorized outlets while the application can run. Suspended or terminated Android processes must resume. Verify payments online. Keep the original request when retrying.

## Alerts, reporting and acceptance

Enable notifications in the profile. Open the bell to check current work or load other assigned outlets. A supervisor assistance request appears for other authorized supervisors for up to 30 minutes. Use direct contact if assistance is urgent. Acknowledgement clears the request for the team. Reviewing a routine overdue group only clears your own reminders. Check live orders before acting.

Use Manager Analytics or Finance Summary to compare outlets when authorized. Check currency and missing costs before interpreting totals. In Bulk pricing, check the per-outlet mode and preview every change. System theme is evaluated on application launch. Product text falls back to English if a translation is missing.

Retain pilot status until hotel signing, physical printer and payment hardware, notifications with the phone locked, and site-specific outage recovery have passed acceptance.
