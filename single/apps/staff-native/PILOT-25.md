# HotelQR Staff for Android · Pilot 25

[Download 2.4.0, build 26](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot25-2.4.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot25-2.4.0.apk.sha256)

Before updating a till, finish or hand over sales, sync the offline queue, resolve uncertain payments and print jobs, and close the shift. Install over the previous signed pilot. If Android reports a signature conflict, stop and contact IT. Uninstalling can erase local work.

## Configure an outlet

1. In QR Admin, open guest ordering settings and find POS menus. Start with the shared hotel policy. Choose visible menus, their order, the starting menu and whether empty menus are hidden. A channel's outlet rule takes priority, followed by its hotel rule, the shared outlet rule and the shared hotel default.
2. Sign in to the assigned outlet. Tap or swipe the Food, Drinks and Services tabs. Search, favourites and product scans use the available menu. If a price or policy changes during a sale, refresh and review affected lines before checkout.
3. Use the basket for priced services. A released order creates a linked service task for each paid service line. Complimentary requests require a room or table and go directly to the team. Maintenance and laundry are housekeeping requests with department tags.
4. In the runner workspace, open requests in Service Centre. Filter by team or ownership, claim an open request and complete your own work. Check waiting times and the rolling 24-hour summary. Use the inbox to request supervisor assistance for the outlet.
5. For handover, share a held basket with the outlet. Claim it from the same outlet or use Scan SKU on Android to read the handover QR. Confirm destination, guest details and payment before checkout. Sharing and claiming require connectivity. Use local holds while offline.

## Printing

The guest check includes paid services. Kitchen and bar tickets exclude them. For automatic departmental tickets, configure gateway station codes `housekeeping` for towels, `spa` for spa and `reception` for concierge. Without a configured route the task remains in Service Centre. Print a service ticket or the current filtered list using the Android system print dialog.

For an assigned kiosk using silent preparation routes, opt into background preparation only on the designated till. It requires an unlocked, valid session and Android keeping the app running. Use the server gateway when printing must continue independently of the device. Check print history and recovery before retrying an interrupted print.

## Release checks

Desktop RC32 is the reference. The isolated release API was checked with ten roles, separate outlets, a mixed sale, request retries, cancellation, simultaneous handover claims, QR decoding, and locked hot and cold station tickets. The public APK uses the pilot signing identity. The production checks cover availability, authentication boundaries and download integrity.

Before expanding the pilot, verify an in-place upgrade and sign-in on a hotel device. Test a real mixed order, actual paper widths and cuts, printer disconnect and recovery, a locked screen, Firebase notification delivery, and an offline sale followed by reconnection. Confirm each intended printer produced exactly one original. Follow [the managed till recovery procedure](PILOT-24.md#managed-till-recovery) for Station deployments.
