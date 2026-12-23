# HotelQR Staff for Android · Pilot 33

Native React Native app, version 3.2.1, Android build 37. This APK uses the existing Android pilot signing identity. It is separate from the browser-based staff app.

## Upgrade

1. Check the outlet. Send pending orders, resolve payment exceptions, reconcile the offline till and check jobs waiting for a printer.
2. Download the APK from Staff → Download Android app or QR Admin → Software → HotelQR Staff for Android. Verify the SHA-256 digest against the supplied checksum. Install over the existing app. Clearing storage or uninstalling will delete unsent work.
3. Confirm Pilot 33 and build 37 on the sign-in screen. Check the assigned outlet, Android notification permission, automatic printing and paper width. QR Admin controls the separate managed rollout.

## Service and printing

- On an approved station, use Shift readiness → Prepare for offline service while online. Verify the business day and till snapshot. Offline PIN access is limited to eligible staff on the assigned device and expires after 12 hours. Refresh the menu while online at least once every 24 hours. Reconnect to confirm account changes.
- Select the outlet and destination before ordering. Choose an available cash, POS or transfer method. Online card authorisation and room posting require connectivity.
- Print saved orders from the queue. For cash, enter the amount received in Offline till and check change before printing. POS and transfer slips show the last four reference characters and remain unverified. Confirm settlement against the terminal or bank. Give the guest the final receipt after synchronization.
- Guest checks include available hotel, outlet, operator and station details, VAT and service charge. Preparation tickets exclude payment amounts and references. Check paper before repeating any job with an unknown outcome. Local repeats are marked as copies.
- Use Sync centre to review order history, payment evidence and print outcomes. Resolve changed prices against a fresh quote. A linked collection blocks discarding the order or changing its amount. Ask Finance to review the discrepancy. Avoid creating a replacement order or collecting twice.

## Team tools

- From sign-in, Practice without signing in runs locally. Sample payments, reprints, connection loss and assessment results stay in the simulation. To record an assessment, sign in, open Staff guide and complete the assessment at the bottom with the correct outlet selected.

- Owners can use Shift tools → Page access to change additional tasks on existing assignments. Choose the workspace and staff member, review scope, enter a reason and verify. Removing an extra task leaves base role permissions in effect. The app refreshes online grants and does not persist them for offline PIN access.
- Hotel controls appears for eligible accounts at the selected hotel. Review the date, choose a workspace and check the action, amount and reason. Separate approvals and identity verification remain server enforced.
- In SKU & barcodes, download the import worksheet, review CSV or XLSX rows, submit eligible codes, filter activity or print labels from an active code. Print on the configured stock at actual size. Check a physical sample with a scanner before printing a batch.
- Use the POS and transfer filters in Cashier. Search notifications by order or alert name. Kitchen staff can keep the screen awake from the board. Keep the device locked when unattended.

## Acceptance before wider deployment

Use a test outlet and check the same account on Android, Desktop RC48.9 and Staff Web. Verify a permitted and a denied operation, revoke an assignment, then verify access after refresh. Test offline restart, reconnect after a lost response, kitchen and bar routing, manual payment verification, duplicate suppression, paper-out recovery and final reconciliation. Check the hotel's actual receipt printers, phone biometrics, scanner, terminal and background push delivery. Software checks alone cannot confirm physical delivery or settlement.
