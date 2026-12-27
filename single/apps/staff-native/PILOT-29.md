# HotelQR Staff · Android Pilot 29

[Download Staff 2.8.0, build 31](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot29-2.8.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot29-2.8.0.apk.sha256) · [Station 1.3.0 for managed tills](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.3.0.apk)

## Upgrade

Install over the existing pilot after closing the shift and syncing outstanding orders and print results. Uninstalling can erase unsent work. The APK uses the pilot signing identity. The Station companion is unchanged. Deploy the matching API before updating staff devices. Pilot 29 adds no database migration to Desktop RC37.

Use Pilot 29 or newer on outlets that need tray or person counts. Older versions cannot supply these counts. Until those devices are upgraded, use Desktop RC37 or the staff web portal. Set a managed minimum version in QR Admin only after verifying your tills.

## Shift guide

| Task                  | Procedure                                                                                                                                                                                                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a shift         | Confirm the property and assigned outlet. Refresh the menu, run the pre-shift checks and inspect the receipt, kitchen, bar, department and backup routes. Check the paper and print a test on each physical device.                                                                                                    |
| Take an order         | Select the destination first. For an eligible basket enter 1–99 trays or people. One tray holding multiple dishes attracts one tray charge. Drinks alone do not qualify under a food-only rule. Review the charge breakdown before submitting.                                                                         |
| Test the rate         | With a training rate of ₦500 per food tray, check ₦500 for one tray, ₦1,000 for two and zero for drinks only. Switch to pickup and check the outlet rule. The active hotel settings determine actual rates.                                                                                                            |
| Approve an exemption  | An authorized manager, property administrator or hotel owner in scope must be online and supply a reason. Recheck when changing destination. An exemption does not transfer in a shared basket.                                                                                                                        |
| Amend an unpaid order | Open the order by reference and select **Edit unpaid order**. Add items or reduce eligible lines, verify the count, enter a reason, review the recalculated total and save. If another operator changed the order, reopen it before retrying.                                                                          |
| Send a change         | From the kitchen or bar queue open **Amendment tickets**, find the order number and print the relevant changes. Check the revision and ADD or REMOVE quantities against the current ticket. Change slips are manually issued. Do not prepare the entire order a second time.                                           |
| Print                 | Preview before issuing. The first printed guest check contains two collated copies in one job. Subsequent issues use one marked copy across Staff, web and Desktop. Keep the Android system print dialog at one copy. Other documents use the configured profiles. Check the paper before retrying an interrupted job. |
| Work offline          | Refresh while online. Only queue permitted cash orders. Resolve price conflicts online before resubmitting. An offline PDF is a marked copy of a saved snapshot. Check for changes from other devices after reconnecting.                                                                                              |
| Reconcile             | In the finance workspace use **Changes and exemptions** for the last 30 days. Search by order number. CSV exports include the displayed page only. Monetary columns named Minor are in minor units, such as kobo. Export each required page and protect the resulting files.                                           |
| Alerts                | Allow notifications on the Android device. Check the assigned outlet queue when an amendment or cancellation arrives. Push depends on connectivity, notification permissions, registration and Firebase delivery.                                                                                                      |

## Acceptance before wider rollout

Use training accounts and a test outlet. Verify changes from another authorized device, denied access from an unrelated outlet, stale prices after reconnection and a duplicate submission after a network interruption. Check 58 mm and 80 mm output, long checks spanning pages, copy marks, roll clearance, station-specific changes, paper exhaustion and backup routing. Verify push delivery with the app in the foreground, background and closed. Confirm no duplicate charge on reopening the order. Run a terminal test using the approved provider sandbox.

Use the [Pilot 28 guide](PILOT-28.md) for department reconciliation and managed station recovery. Do not erase the local queue or downgrade over unsynchronized work.
