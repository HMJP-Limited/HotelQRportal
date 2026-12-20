# HotelQR Staff · Android Pilot 28

[Staff 2.7.0, build 30](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot28-2.7.0.apk) · [Staff checksum](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot28-2.7.0.apk.sha256) · [Station 1.3.0 for managed tills](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.3.0.apk) · [Station checksum](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.3.0.apk.sha256)

## Install on one supervised device

1. Finish open sales and close the till. Check Sync centre for pending orders, payment confirmations and uncertain prints. Keep a second working till available.
2. Download Staff from the staff portal or [QR Admin mobile software](https://qr-admin.ternopildew.ltd.ng/software/mobile). Install over the current pilot. If Android reports a signature mismatch, stop and retain the existing installation. Uninstalling can erase unsynchronized work.
3. Sign in, verify the outlet and run the pre-shift checks. Test with an authorized account in a training environment before using a real transaction.
4. For a hotel-managed till, install the matching Station companion separately. Managed recovery requires device-owner provisioning, a device lock and a compatible, signed, higher-build recovery package staged in advance. Station opens independently and shows the **last** health report. Review its timestamp. Never assume a stale report means a till is clear.
5. Publish a managed update only after the checks below. Keep the pilot signing key private. Do not force an update during service.

## Operating guide

| Area | What to do |
|---|---|
| Department printing | Open **Runner → Service Centre** and choose a department. Preview a ticket first. Preview carries a PREVIEW label and leaves the original available. The print control centre tracks the station, request, copy and result. |
| Print recovery | A submitted job still needs a paper check. Compare the request, station and copy number with the output tray. Select **Paper confirmed** or **No output** only after checking both the printer and queue. For missing output, use **Print copy** on Staff. The replacement is marked. Older jobs and summaries have no individual copy record. |
| Managed station | In Station maintenance, check Staff version, pending work, shift, printer routes and alerts. Share the diagnostic summary if needed. QR Admin can request a reload of an approved device. A staff member confirms locally. Pending work, active printing or an open cashier shift delay the operation. |
| Automatic tickets | Set paper, operator assignments and copies under [QR Admin → Outlet routing → Department printers and staff](https://qr-admin.ternopildew.ltd.ng/settings/printers). Record the printer model on the device, calibrate and enable silent printing on a designated kiosk. Keep the station signed in and authorized. Direct routes allow 1–3 copies. Android system printing hands off one document and leaves physical copy selection to the operator. |
| Offline and recovery | Open **Offline readiness** to inspect cached queues, pending work and results. Refresh the menu and queues online before service. Reconnect to confirm shared state. Check uncertain jobs before retrying. Work on separate disconnected devices cannot be reconciled until connectivity returns. |
| Counter and customer display | On wide screens, use the ticket pane to adjust quantities and choose payment where space permits. F2 focuses search. F5 toggles a non-empty ticket on a compatible secondary display. Verify the destination and final price at checkout. |
| Notifications and evidence | Grant notification permission and review department channels, sound and battery settings. Tap a test alert, confirm the intended outlet opens and check history. Department reminder intervals range from 2 to 120 minutes. Evidence retention ranges from 1 to 30 days. Defaults are 15 minutes and 7 days. Shortening retention can remove existing photos. |
| Service reconciliation | Supervisors can compare the last 30 days of orders with service lines, cash, captured payments, refunds and payouts. Differences include all order lines. Check room postings separately in Finance. Portal CSV export covers the visible page and uses minor units. |

### Before wider rollout

- Check all enabled paper sizes, long items, totals, taxes, service charges, logos, tear position and copy markings on the actual hardware. Test Android system printing and direct printing separately. Test network failure before and after output. Only a pre-connection failure can safely trigger optional network standby for tickets.
- Test the Samsung A57, each Bluetooth or USB printer, drawer, payment terminal and external display. Confirm background notification sound with the screen locked and after a reboot. Check power-saving restrictions. Android may suspend background work.
- Verify the hotel-managed Station recovery package on a spare managed till. The companion cannot repair a device that lacks an approved recovery package.
- Check English, Naijá, French and Arabic with staff. Include operator-entered text and long product names. The independent Station utility uses English.
- Keep the prior API rollback images and database backup available. Avoid uninstalling Staff or rolling back an APK over unsynchronized sales.
