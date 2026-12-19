# HotelQR Staff for Android · Pilot 21

Version 2.0.0, build 22. [Download the APK](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot21-2.0.0.apk) and [check SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot21-2.0.0.apk.sha256). Finish active sales, check pending sync and print work, then install over Pilot 20 with the existing pilot identity. Keep the property minimum version unchanged during evaluation.

## Printing

- Choose the outlet, document and paper in Print centre. Use Preview to inspect the document. Use Automatic for an unpaid bill or a paid receipt. Test the primary route and a compatible backup on the same paper. Confirm the printed edges, QR, feed and cutter.
- Online output reserves an original before dispatch. Android also requests shared issuance for combined checks, room folios, dispatch and room slips, stock movements and daily summaries. A changed document can have a new original. Requests from older clients that only fetch a preview cannot participate in this protection.
- If the system dialog is cancelled or the printer stops, inspect the paper and History before retrying. Record whether the output was found. A repeat can require a reason and a marked copy. Sending bytes, opening Share and saving a file cannot prove that a guest received paper. Never take payment again to recover a missing receipt.
- An offline device cannot coordinate reservations with other stations. Keep reprints on one station during an outage and reconcile when connected. The local offline copy cache retains up to 100 eligible bills and receipts for up to eight hours. Exported PDFs survive sign-out.
- Use Sync centre → Pending work to review stock, price or shift conflicts as the original operator. Confirm uncertain payment outcomes with the cashier and provider before retrying. Do not uninstall or clear storage with pending work.

## Team and stock

- Select the outlet and open Sync centre → Team tasks. Describe the equipment fault without guest or payment information. A supervisor can take responsibility, check the order activity timeline and resolve the task with a note. Review Station history for changes. A due time signals follow-up after 15 minutes.
- From Settlements, open a shared investigation for a settlement line. Resolving a task only records the investigation. It does not move funds or close a provider dispute.
- Property-wide administrators can open Stocktake in the catalogue. Scan or enter a tracked SKU, check shared or outlet stock and enter individual units. Export counts for review. Save a shared draft or submit up to 100 lines for approval. A second administrator must load the submitted version, check the variances, give a note and confirm batch posting. Recount after a stock revision conflict. A failed batch leaves every balance unchanged. Individual corrections remain available separately.
- Use Shift readiness to record opening and handover checks. Record the assessment in training. Completing a checklist does not close a shift.

## Notifications and rollout

Enable notifications on the signed-in device, then use Send Firebase test. Tap the alert on that same device. Check the station history in QR Admin mobile sessions for provider acceptance and opening. Test requests are limited to one per device per minute. Test again with the screen locked on the target hardware.

Deploy the matching API before distributing the APK. The new shared records use existing audit storage and need no new schema migration. For recovery use a higher-version signed build and retain the same signing identity. Test on a small set of stations before widening distribution.

Release checks on hotel equipment must cover the Samsung A57 system dialog, Bluetooth and USB reconnection, real paper faults, drawer opening, locked-screen push, managed kiosk policy, terminal settlement and PMS posting. Record device and printer models, paper width, app version and operator outcome for each run. Keep receipts and account details out of diagnostics.
