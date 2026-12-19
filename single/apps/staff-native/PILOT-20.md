# HotelQR Staff for Android · Pilot 20

Version 1.9.0, build 21. [Download the APK](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot20-1.9.0.apk) and [check its SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot20-1.9.0.apk.sha256). Finish sales and check pending print jobs before updating. Install over Pilot 19 without clearing data. This package uses the existing Android pilot signing identity.

## Print once and recover safely

1. Confirm the operator, outlet, paper and template in Print centre. Choose Automatic for a bill before payment and a sales receipt after payment. Open Preview on Android to inspect a document without issuing it. Opening a printable PDF in the staff browser counts as output because that PDF can be saved or printed.
2. In Printers, select the primary and a compatible backup. Grant USB permission, then choose the device again. Re-select older profiles if the printer list is ambiguous. If units share a model and have no unique serials, connect one at a time. Use Calibrate & test on each route. Inspect both edges, feed, density and cutter. Recheck after a route change or eight hours.
3. For an online order document, the register reserves the first output before dispatch. Android printing, saving and sharing, web output and RC29 print requests share the same reservation. A failed transfer or cancelled dialog can therefore require a copy. Multiple configured copies may be part of a single job. Neither a reservation nor a transfer confirms paper delivery or a payment.
4. If output is uncertain, check the paper and Print centre → History → Outlet print register. Search by order number or ID. Operators see their own activity. Authorized managers see permitted documents for their outlet. A repeat on Android requires a reason. Check that the repeat is marked before giving it to the guest. Never take another payment to recover a missing receipt.
5. Save PDF on Android 10 or later syncs the file and verifies its contents before making it visible in Downloads. Exported files remain after sign-out. Use only approved devices and remove sensitive files when no longer needed. Reprinting an exported file outside HotelQR bypasses the register.
6. Scan a paid receipt QR online for the live record. This lookup requires outlet and document access. It does not certify fiscal status.

## Operate a station

- Review Sync centre → Incidents, Printing and Equipment. The opening and handover checklists save the latest completion for this account, station and outlet. Close the shift separately. Switch operator from the lock screen to sign out and require fresh authentication.
- Offline copies can keep up to 100 eligible automatic bills and receipts for up to eight hours. Search by reference and check expiry. Reconnect for current balances. Resolve conflicts as the original operator. Verify uncertain payments with the terminal or PMS before retrying.
- In Order → Scan SKU, continuous scanning accepts a unique SKU on the active menu. Move to a different code or tap Allow same SKU again. Items requiring review leave the scanner. Confirm quantities in the basket before submission.
- In Notifications, use Send test alert to check the Android channel, then configure the channel sound in Background sound settings. This local test does not exercise Firebase. Verify a real order with the app backgrounded and screen locked. Overdue local reminders prioritize payment and ready alerts while older orders retain priority. Supervisors set outlet escalation separately.
- In Practice till, rehearse a connection loss and complete the station assessment. Scores are practice feedback only.

## Back office and rollout

- In Settlements, search by batch or payment reference and filter unmatched entries. Follow-up labels are personal to this station. They do not post payments, contact a supervisor or close provider exceptions.
- In the catalogue, property-wide inventory staff can open Stocktake, enter exact tracked SKUs and save several counts. Check shared versus outlet stock. Review variance and post each count with a reason. Recount when stock changes. Photo descriptions are individual and fit applies to the gallery. Finance comparison can rank outlets within each currency.
- In QR Admin, filter signed-in mobile sessions by pending prints, missing notifications or stale contact. The app reports print work on registration, foregrounding and periodic active check-ins. Check the timestamp before responding. Queue counts are work items and may include multiple steps for one receipt.
- Roll out to a test station first. For recovery use a higher-version build signed with the same identity and a verified checksum. Keep the property minimum unchanged until all stations are validated. Never uninstall with work pending.

## Physical acceptance before general rollout

Verify actual paper and drawer operation, USB and Bluetooth reconnects, interrupted printing, the Samsung A57 system dialog, screen-off Firebase delivery, managed kiosk policies, terminal settlement and PMS posting on hotel equipment. Use the hotel's managed signing and distribution environment for general availability.
