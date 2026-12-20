# HotelQR Staff for Android · Pilot 22

[Download version 2.1.0, build 23](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot22-2.1.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot22-2.1.0.apk.sha256)

Finish sales, sync pending work, reconcile uncertain prints and close your shift. Install the Staff APK over Pilot 21. Keep the app and its data installed if Android reports a signing conflict. Contact IT with the installed version. After signing in, check the property, outlet, alert sound and printer before opening a shift.

## Operator checks

| Area | What to try |
| --- | --- |
| Printing | Open Print centre, select the document and inspect the primary and backup profiles. Match the hotel paper in QR Admin. Calibrate and inspect a physical ticket. On a narrow roll or a long bill, correct the selected media if Android rejects the layout. |
| Print recovery | After a jam, disconnect or power loss, check History and the actual output. Record found or missing before retrying. Keep one station responsible for offline reprints and reconcile copies online. Never charge the guest again to replace paper. |
| Compact till | Check landscape ordering at 1024 × 768, the current basket, quick selection, held orders and Show navigation. Compact layout uses at least 960 logical pixels and normal text scaling. Try larger type and portrait layout as well. |
| Offline | In the copy cache settings choose a retention limit or Off. Defaults are 12 eligible copies and eight hours. The maximum is 250 copies and 24 hours. Check sync after reopening. Keep the shortest retention appropriate to the station and protect any exported PDFs. |
| Alerts | Enable Firebase, send a test and tap the notification on the same device. Check delivery and opening in QR Admin. Overdue equipment and settlement tasks use the outlet response interval. Managers and administrators are eligible at the first stage, administrators at the next. Check task ownership and resolution in Sync centre. |
| Stock and service | Merge selected draft counts in Stocktake. Recount conflicting lines. Keep each sheet within 500 products. A different administrator approves a submission. Refresh after any uncertain result before retrying. In Runner, filter guest requests by type and owner. |
| Supervision | Compare outlet totals by currency, review overdue tasks and practise the new training drills. Resolving a settlement task records the investigation only. |
| Updates | Check for updates on a regular phone and confirm installation manually. Only enrolled hotel tills can use managed installation. |

## IT pilot for dedicated Android tills

1. Use a clean, hotel-owned Android 10+ test till approved for device-owner enrolment. Keep personal phones and devices already controlled by another management system on the manual path. Download [HotelQR Station](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.0.0.apk) and its [checksum](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.0.0.apk.sha256). Check both APK certificates against the trusted pilot certificate.
2. Install the helper first. For an authorised, unprovisioned lab device, use the selected device serial with Android platform tools. Run `adb -s SERIAL shell dpm set-device-owner com.hotelqr.station/.Owner` only on that test till. Confirm ownership with `adb -s SERIAL shell dpm list-owners`. Install Staff and disable debugging for normal use. Device ownership is privileged and can require a factory reset to remove.
3. In [QR Admin](https://qr-admin.ternopildew.ltd.ng/software/mobile) assign a higher build to the test device with its approved HTTPS address, exact SHA-256 and maintenance window. Keep the minimum version unchanged while evaluating. Pilot 22 introduces the managed handoff, so install it manually first.
4. Resolve held work, payments, shifts and print jobs. Stay connected and idle on Home for two minutes with at least 40% battery and 512 MB free. Test the 60-second countdown and 30-minute deferral. The helper checks the package, digest, signing identity and increasing version before submitting to Android. Staff stays open until Android replaces the package.
5. Check restart, sign-in, device approval, pending work and calibration. If Android rejects installation, check the installed version and reopen Staff if needed. If an installed update fails, prepare a forward recovery build from approved source with a higher version and build number using `prepare-recovery.py`. Android recovery does not downgrade the installed package. Preserve the staff database and signing identity.

### Build and acceptance

Use `build-managed-android.sh` in a clean build checkout with the Android SDK, pinned signing certificate and external signing environment. For the companion, use `bash managed/build.sh NEW_OUTPUT_DIRECTORY SIGNED_STAFF_APK` with the same signing environment, absolute keystore path and SDK. Without a Staff APK argument this builds an unsigned helper for inspection only. Keep keys and Firebase credentials outside version control.

The published pilot reused the Pilot 21 runtime and Firebase service, with rebuilt Hermes application code and Kotlin bridge, updated manifest and the same pilot signer. The full SDK and Android emulator were unavailable on this host. Run a clean Gradle build and a device upgrade before wider rollout.

Release checks included API and mobile tests, both portal builds, Desktop RC31 tests, ten synthetic roles across two properties and three outlets, 500-row stock posting, 76 mm bills and receipts, A4 stock movements and concurrent dispatch reprints. Confirm the physical Samsung A57 print dialog, USB, Bluetooth, LAN and backup switching, paper feed, drawer, locked-screen alerts, true offline restart, payment terminal, PMS posting and managed restart on hotel equipment before certifying a station.
