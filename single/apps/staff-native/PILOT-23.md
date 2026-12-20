# HotelQR Staff for Android · Pilot 23

[Staff 2.2.0, build 24](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot23-2.2.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot23-2.2.0.apk.sha256)

Finish sales, review uncertain prints, sync the queue and close the cashier shift. Install over Pilot 22 on the same device. If the signer does not match, keep the data installed and ask IT to check the version. Verify the property and outlet after login.

## Operator checklist

| Area | How to verify |
| --- | --- |
| Printing | Select the document, design and paper in QR Admin. In Staff → Print centre, use matching rolls on the primary and backup. Calibrate each printer, inspect both edges, density, feed and cut, then confirm within ten minutes. Confirmation lasts eight hours and depends on the saved printer settings. |
| Kitchen and bar | Enable automatic printing for the document in QR Admin. In the approved Android device profile select the outlet and route, silent printing and automatic preparation tickets. Leave Kitchen open, online and unlocked. Only eligible new or released orders from the past ten minutes qualify. A configured server printer gateway takes precedence. After a longer interruption review outstanding orders manually. |
| Recovery | If a printer jams, disconnects or loses power after output starts, check the paper and History. Resolve uncertain output before requesting a marked copy. A backup is eligible only before transmission starts. Never collect payment again to replace paper. |
| Till | Test landscape at 1024 × 768, larger type, portrait mode, keyboard navigation and the basket. Frequently sold uses up to 50 local sales for the operator and outlet. |
| Offline | Use Sync centre to review outstanding orders, payment actions and missing print results. Check bank or terminal evidence before resolving a payment. Reconnect, confirm a single server order, then complete handover. The offline queue does not provide a shared hotel database during an internet outage. |
| Alerts | Open the notification health panel, check Android permissions and channel settings, then send a Firebase test. Tap the actual notification and verify acknowledgement. Check QR Admin device health for recent print and notification timestamps. |
| Service and catalogue | Verify assigned runner stops, unclaimed recommendations, oldest order age, SKU sorting and review filters. Compare stocktake conflicts before merging. Recount stale or conflicting lines. |
| Languages and accessibility | Check the new controls in English, Naijá, French and Arabic, including RTL alignment and TalkBack progress labels. Printer drivers and system dialogs use their own language settings. |

## Dedicated Android tills

[HotelQR Station 1.1 for IT](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.1.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.1.0.apk.sha256)

Use only on a hotel-owned Android 10+ device enrolled with Station as device owner. Allow Station notifications. Ordinary phones use the Staff APK alone. Pilot 23 requires Station 1.1 or later for unattended installation. Assign a verified, same-signer release and maintenance window under QR Admin → Software Updates → Mobile. Leave Home idle for two minutes with 40% battery and 512 MB free. Try deferral during the countdown. The installer waits for Staff to confirm readiness again after staging the package.

After installation the helper checks that Staff starts, attempts one relaunch if startup is unconfirmed and posts a local warning if further intervention is required. Verify sign-in, pending work and a test print before service. Android recovery requires a prebuilt, approved release with a higher version and build number. Prepare it from an approved source archive using prepare-recovery.py, build and sign it, verify it on a test till, then target affected devices with Recovery rollout. The helper does not downgrade installed data.

## Release scope

This pilot reuses the existing Android runtime with updated Hermes and native code. It uses the existing pilot signing identity. Before fleet rollout, verify the upgrade on the Samsung A57 and a managed till, physical receipt and bill output, shared primary and backup failover, long bills, real Firebase delivery with the screen locked, terminal and cash drawer operation, and interrupted update recovery. Windows spooler and installer tests cannot certify Android hardware.
