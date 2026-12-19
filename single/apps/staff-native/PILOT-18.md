# HotelQR Staff Android Pilot 18

Version 1.7.0 (19) uses the existing Android pilot signing identity. Use the Android download in Staff or QR Admin → Software & Devices. Compare the SHA-256 with the published file. Close the shift and clear pending work before upgrading in place. Keep the existing app data.

## Operating the till

1. The connection indicator checks the hotel service every 30 seconds. When the service is unreachable, the app retries every five seconds. If the device has no network it waits for connectivity. Use Retry connection after fixing Wi-Fi. Only eligible, previously signed-in users can queue cash orders. Sync centre shows queue age and exceptions. Check the original order before resolving any conflict.
2. Open All pages and choose an authorised mode to start full screen. Exit full screen restores the main navigation. QR Admin assignments still apply. Use the outlet's compact POS layout for uncropped photos. Use F2 for search and F8 for review. A scanner sending Enter matches an exact SKU in the outlet menu ahead of partial results.
3. In Sync centre → Equipment cashiers can set up to six quick cash amounts. In Cashier → Payment recovery, verify the original transaction and reference before making another collection. Settlement supports a three-column CSV of reference, currency and gross amount. Use at most 200 rows and 128 KB. Check counts and totals before submission.
4. Use the sound group and event selectors in Notifications to preview a sound. Volume from 5% through 100% applies to custom sounds in the foreground. Android controls background channels. Check notification diagnostics, Android settings, battery saving and device volume if reminders are silent.
5. Property-wide catalogue managers can export a selected outlet or all assigned outlets. The list shows base prices in the latter mode. Detailed exports include costs. Protect any copies outside the app. Report preview search filters the supplied sample only.
6. Use Practice till from sign-in for a sample sale. Simulate paper out, retry, identify a copy, complete the delivery steps and reconcile the opening float against counted cash. These actions have no financial effect.

## Print station checks

Confirm the outlet, design, route, printer and paper width before use. Prefer a calibrated direct thermal route for roll paper. Send a test ticket. Confirm both edges, the logo, item details, VAT, service charge and totals are legible. Test the paid receipt, guest bill, refund, kitchen and bar separately. Check the cutter, drawer, fallback and out-of-paper recovery on actual hardware.

For Android system printing, inspect the preview. Compatible full documents retain their PDF. The adapter fits a mismatched thermal page within the printable area without enlarging it. It rejects excessive reduction or a large raster job. Choose the correct media, a shorter page range or direct printing. Some drivers apply extra scaling. Wait for the dialog to close. When a job is unconfirmed inspect the paper and the printer queue before authorising a marked copy. Never resend an uncertain original automatically.

## Fleet release and recovery

QR Admin → Software & Devices shows a device's last reported health. Check the timestamp, open work, print reviews, free storage, battery and blocked channels. Start with selected devices. Pause distribution if a payment, order or print result is uncertain. Approved updates verify the package and signer. Android requires operator installation. If an update is interrupted, keep the current installation, clear outstanding work and check for the offer again. For a regression, follow the version-forward procedure in [Pilot 16](PILOT-16.md) using the same signing identity and an unused higher build number. Never uninstall a till with pending work.

Before general rollout, test a physical Samsung A57, locked-screen Firebase push, each assigned printer, payment terminal and PMS connection. Use a hotel-managed release signing and device distribution process for production.
