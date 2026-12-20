# HotelQR Staff for Android · Pilot 24

[Staff 2.3.0, build 25](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot24-2.3.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot24-2.3.0.apk.sha256)

Finish or hand over active sales. Sync pending orders, resolve uncertain payments and prints, and close the shift. Install over the existing pilot. If Android reports a signer mismatch, stop and contact IT. Removing the app can erase unsynced orders.

## Before opening

1. Check the account, property and assigned outlet. Review **Home → Shift readiness**. Use **Sync centre → Incidents** to find unresolved work and **Team tasks** for supervisor follow-up.
2. Confirm designs, roll size, margins, number of copies and automatic document rules in QR Admin. On Android open **Print centre**. Test the primary and backup individually. Check the leading edge, both sides, bottom feed, density and cutter before confirming each sample. Pilot 24 invalidates older calibration confirmations. Confirm within ten minutes. Confirmation lasts eight hours and depends on unchanged settings. Android print services need their own media check.
3. For automatic preparation, assign the Android profile to a specific outlet, select its station and matching route, then enable silent and automatic preparation printing. Use a matching outlet-scoped staff account. **Lock preparation** restricts the kitchen display and tickets. It does not change the staff member's other permissions. Sign in again after changing profiles. Keep Staff active, unlocked and online. With a server gateway, the gateway takes precedence.
4. For a mixed order, a supervisor on an unrestricted station handles the whole ticket. Each locked device prints only its station. Avoid combining a general printer with separate station printers for the same document. A combined original overlaps every split original. A reservation does not confirm paper output.
5. At **Kitchen → Review missed tickets**, inspect unissued work aged 10 minutes to eight hours. Verify paper and the live order before choosing a ticket. Review older work manually. After an interruption check Sync centre and History before requesting a marked copy. Never take another payment to replace paper.
6. Check **Notification health**, permissions, battery settings and channels. Send a Firebase test, tap it, and verify acknowledgement. Provider acceptance alone does not establish delivery. Reconnect to retry pending acknowledgements.
7. To hand off a basket, hold the order and choose **Held orders → Share with outlet**. Another authorized operator at the same outlet can claim it once. Baskets are available for eight hours. The receiving device checks menu availability, modifiers and prices. Re-enter destination and payment details. Handle special instructions and allergen-sensitive orders locally. Shared baskets require a connection. The local offline order queue remains device-specific.

## Managed till recovery

[HotelQR Station 1.2.0 for IT](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.2.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.2.0.apk.sha256)

Only hotel-owned Android 10+ tills enrolled with Station as device owner need the helper. Ordinary phones use Staff alone. Allow Station notifications. For future managed upgrades from Pilot 24, first publish a separately tested, same-signer replacement with a higher version and build number than the target. Enter its pilot number, version, SHA-256 and the target being protected in the QR Admin Android device profile. Protect only a tested update. Sign in again. Schedule the target under Software Updates. Close the shift, clear queues, leave Home idle for two minutes with sufficient storage for both builds and at least 40% battery.

Station verifies the package, stages the replacement privately and asks Staff to confirm readiness before installing the target. If startup is unconfirmed after one relaunch it attempts the paired higher build once, or alerts IT when no recovery is armed. Inspect the till after every update. No automatic replacement package is assigned by this release.

## Release verification

The reference is Desktop RC31. Automated results include 143 native tests, 1,205 API unit tests, 30 API integration tests, 16 desktop tests, 75 staff portal tests and 26 QR Admin tests. An isolated API stack covered ten roles, two properties and three outlets, including scoped queues, staff sessions, duplicate print reservations, stock conflicts, settlement review, raw PDF content and simultaneous handoff claims. Production checks cover deployment health, access challenges and public downloads. The app uses the existing pilot signer and Android runtime with rebuilt Hermes and native printer code.

Before wider rollout, test an in-place upgrade on the Samsung A57, a dedicated till, long physical bills, every actual printer and cutter, cable or power interruption, screen-off Firebase notifications, scanner input, payment terminal and cash drawer operation, and forward recovery with a higher signed build. These device and provider checks remain outstanding. A native Android print adapter and Windows spooler have different driver behavior.
