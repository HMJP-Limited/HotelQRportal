# Staff Android Pilot 16

Version 1.5.0, build 17. Reconcile the till, finish pending work and verify the paper before upgrading. Keep the existing installation and encrypted storage. The pilot package requires the same pilot signing identity as Pilot 15.

## Operating guide

| Area | How to use it |
| --- | --- |
| Print centre | Confirm the outlet and configure receipt, kitchen and bar routes separately. Use the hotel paper setting and verify roll size, printable dots, density, feed and cutter support. Set a compatible backup. Compare the preview with a printed sample. Android system printing remains available for an installed print service. |
| Print recovery | In **Sync centre**, review waiting and interrupted jobs. The app alternates kitchen and bar tickets and allows a waiting receipt through after three preparation jobs. It serializes output because routes can share one physical printer. Only eligible online jobs can resume automatically before dispatch, within five minutes and with the same operator permissions. Three failed attempts require review. Check paper before reprinting and choose a reason. Cancel an unsent job only after checking its reference. |
| QR Admin | Under **Software & Devices**, check the device profile and outlet before applying thermal calibration. Request a printer check while the app is active. The operator can approve a sample on the device. Check the physical result before relying on a route. |
| POS recovery | Check the original provider reference. A supervisor can use **Sync centre → Shift readiness → Review closed POS payment** to resolve a reminder for an expired, cancelled or voided manual POS order. Record a review reference without card data. The review leaves the payment ledger unchanged. Escalate any unmatched debit before collecting again. |
| Products | Choose the outlet and currency. In bulk pricing, select up to 100 products and compare outlet prices. Review whether each price should override or inherit the default. Changing the default affects all inheriting outlets. Use the product PDF or print a product card. |
| Service and shifts | Group runner stops by destination and filter requests by assignment. Enter shifts in hotel local time. Verify dates when copying a shift forward a week. Choose an unambiguous time across daylight saving changes. |
| Workspaces | Customise dashboard sections, select vibration feedback for foreground events and practise the kitchen handoff in training. Check role, outlet and pending work before switching users. |
| Release recovery | Pause rollout on a fault. Reconcile all queues before installing an approved replacement. Keep the prior source and signing identity in a controlled build environment. Retain the device profile. |

## Building and recovery

For a managed release use the signing inputs described in [Pilot 15](PILOT-15.md) and run `bash build-managed-android.sh /absolute/path/to/new-output` in a disposable checkout. Run `bash pilot-check.sh NEW.apk PREVIOUS.apk` on a designated clean emulator. This verifies package structure and signatures and launches the upgrade through sign-in.

For operator-led recovery, extract the reviewed prior source into a new disposable directory. First verify compatibility with the deployed API, the encrypted database and any pending jobs. From the current release directory, run `python3 prepare-recovery.py /absolute/path/to/archive/single/apps/staff-native 1.5.1 18` with an unused version and build higher than every deployed version. The numbers are examples. This prepares source only. Install locked dependencies and run the managed build in that archive. Test signed installation over the affected release and reconcile all records. Assign the verified HTTPS URL and SHA-256 to a pilot group before wider rollout. Android installation still needs operator or device-management approval.

## Acceptance boundaries

The downloadable pilot uses the existing Android runtime, a rebuilt Hermes bundle and native printer module, an updated manifest and the pilot certificate. Verify hardware on site before wider use. Test the Samsung handset, Android print service, LAN, Bluetooth, USB, built-in printers, paper-out and reconnect, drawer, approved and declined terminal attempts and locked-screen Firebase delivery. Include an offline shift, restart with pending work and a supervised upgrade and recovery. Windows driver and installer behavior stays specific to Desktop RC27.
