# HotelQR Staff for Android · Pilot 34

Version 3.3.3 · build 41 · native React Native app · Android pilot signing key

## Install over a previous pilot

1. Check the outlet and operator. Sync pending orders, finish payment reviews, reconcile open tills and check any interrupted print jobs.
2. Use **Download Android app** in Staff or **Software → HotelQR Staff for Android** in QR Admin. You can also [download the APK](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot34-3.3.3.apk) and compare it with the [SHA-256 checksum](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot34-3.3.3.apk.sha256).
3. Install the update over the existing app. Uninstalling or clearing storage can remove unsent work. Check for Pilot 34 and build 41 on sign-in. Verify the assigned outlet, default printer, backup route and Android notification permission before returning to service.

Build 41 adds a protected API endpoint for outlet print templates and updates the Staff and QR Admin download links. The hotel controls managed rollout separately. No database migration is required.

## QR Admin print settings

In QR Admin, open **Receipt Templates** to set the hotel design, paper and margins. Check **Kitchen & Bar Templates**, **Delivery Templates**, **Cashier Templates**, **Financial Templates** and **Inventory Templates** for the settings that apply to each document. Use **Automatic Printing** to manage automatic output.

After updating the app or changing a template, sign in online and select the assigned outlet. On each offline till, open **Shift readiness → Prepare for offline service** for the operator and outlet. Offline printing uses the last synced settings. If a template is missing or invalid, reconnect and refresh before printing. An archived PDF retains its original layout. Match the printer roll to the configured paper and verify a sample print before service.

## Operator guide

| Area | Where to go | What to check |
| --- | --- | --- |
| Printing | Offline till → Archived shifts | Open the shift, verify the original date, order and amount, then choose **Print archived copy**. Copies identify the archived shift even when a different till is open. The provisional record shows settlement status and only the last four reference characters. Issue a final receipt only after payment has posted. |
| Recovery | Printer icon or Sync centre → Incidents | Inspect the paper after an interruption. **Mark checked** acknowledges that attempt and preserves its history. It never sends a second job. A later failed attempt still needs attention. |
| Offline cashier | Shift readiness → Prepare for offline service | Open the business day online. Confirm the menu, till snapshot, free storage, downloaded photos and PIN expiry. Prepare each approved station separately. The device can cache managed product photos up to 128 MB, subject to free space. Android may reclaim cached files. |
| Closing | Offline till → Close and freeze shift | Count cash first. After online sign-in, linked orders sync before upload. A closed shift uploads for review on an eligible cashier station. Check every POS or transfer against bank or terminal evidence before confirming settlement. If a response is lost, refresh the existing review. Never collect a second time. |
| Daily reports | Offline till → Offline daily summary | Choose the service day and full, summary, orders, payments or pending view. Local NGN activity covers the current operator and outlet on this device. Rejected and unverified entries stay separate. For hotel totals use the online report. |
| Stock | Shift tools → Store & inventory | Use the guided opening balance, stock request basket, outlet readiness, supplier and comparison tools. The available forms and allowed actions come from the server. Confirm quantities and destinations before submission. |
| Shared station | Profile → Switch staff | Each operator first signs in online with an eligible saved PIN profile. Up to eight profiles can be retained on the same approved station and outlet. Offline access expires after 12 hours or five failed PIN attempts. Explicit sign-out removes the current operator’s offline access. Reconnect for current permissions. |
| Outlet transfer | Order register or My orders → Move outlet | While online, choose an authorized destination and enter the reason. The order taker keeps credit. Eligible unpaid orders follow the new routing. A paid transfer changes register visibility only. Payment, till and fulfillment stay with the original outlet. |
| Service | Breakfast, Kitchen, Table checks | Review changed stays, pending approvals and unpaid deliveries. Select a table by balance or search for the order. Tablets can retain a kitchen board or list preference. |
| Team | Shift tools | Check notification history, service dispatch, availability and cover, handover, approvals or supply requests as permitted. The six workspaces need a connection and are unavailable on locked stations. Approval decisions stay in their authorized workspaces. |
| Alerts and support | Alerts and Sync centre → Equipment | Test the sound, confirm Android channels, and review overdue alerts with the supervisor. Share the support summary when investigating printer incidents or a closed shift. |

## Before a wider rollout

Use a test outlet for a device acceptance run. Print a real bill, a kitchen ticket, a marked copy and a day report on the hotel's configured paper. Disconnect, save a sample order, restart, reconnect and verify one order and one payment. Confirm background Firebase delivery, station switching and forced sign-out on the device. A disconnected device learns about server revocations when it reconnects. Card authorization, verified room charging and cross-device dispatch depend on connectivity.

The release uses the existing Android native modules with a new Hermes bundle. Automated tests use simulated printer and device interfaces. They do not establish physical paper output, live bank settlement, background delivery on a particular handset or exact equivalence with every desktop and browser workflow.
