# HotelQR Staff for Android · Pilot 26

[Download Android 2.5.1 (28)](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot26-2.5.1.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot26-2.5.1.apk.sha256)

This release uses the HotelQR pilot signature. Finish the current sale, synchronise pending work and resolve uncertain payments and prints before upgrading. Install over the previous signed pilot. If Android reports a signature conflict, keep the installed app and contact the administrator before uninstalling or clearing storage.

## Set up one outlet

1. In QR Admin, open [Printer settings](https://qr-admin.ternopildew.ltd.ng/settings/printers). Select the property and expand the outlet under **Outlet routing**. Open **Department printers and staff**.
2. Expand Housekeeping, Laundry, Maintenance, Reception, Spa, Service or Cashier. Choose the staff who can see requests for that department. An empty list allows all eligible operators at that outlet. Supervisors retain oversight. These are service queues. Assignment to Cashier for bill requests does not grant payment permissions.
3. Set a target of 1–1,440 minutes. The default is 15 minutes. Scheduled requests use their requested time. A request still open or claimed when due is flagged for supervisor review. Notifications require an eligible signed-in Android device, notification permission and working Firebase delivery.
4. Select the ticket paper and one to three direct copies. Automatic Android tickets default to off. The Android system print dialog manages copies for system jobs.
5. Under **Add laundry or maintenance service**, enter a unique product code, service name and price in the outlet currency. Use zero for a complimentary service. Review prices and assignments in Product Catalogue.
6. For paid services that should print through the hotel gateway, assign a dedicated printer to the exact station name `housekeeping`, `spa`, `reception`, `maintenance` or `laundry`. These lines stay off kitchen and bar tickets. The guest check still includes charges.

## Run a shift

For offline room deliveries, reconnect once after upgrading to cache the current room service charge. If that policy is missing, Android requires an online review.

- On Android, open **Workspaces → Service Centre** or **Runner → Requests**. On the staff website, use **Place an order → Service Centre** after selecting an outlet, or use **Runner → Requests**. Access depends on the staff member’s outlet and role.
- Choose a department to see its target and print controls. Claim a request, perform the work and complete it. Add a note where needed. Supervisors can reassign a request or return it to the open queue. Changing an assignment on another device requires refreshing before a conflicting update can be saved.
- Use the performance period to review counts, completion times, escalations and ordered value by assignee. Ordered value includes billable items and should not be used as payment reconciliation. Shorten the period if there are more than 500 requests to print or 5,000 to analyse.
- Complimentary requests saved offline are retried with the original request ID. Review the sync centre if a request expires after one hour, the price changes or an assignment changes. Confirm with the guest before submitting another request.
- Guests can reopen **Hotel services** to see their own session’s requests. Paid tasks are linked to the order. A service-only sale advances to ready when all its service lines are complete. Staff still handle delivery and settlement.

## Set up a departmental printer

1. Select one dedicated, managed Android kiosk for the outlet. In Service Centre choose the department, configure the primary and optional backup and match the physical roll to the paper in QR Admin.
2. Print and inspect calibration samples for both routes. Check both edges, feed and cut before confirming. Enable silent printing on the device, allow automatic tickets in QR Admin and then enable them for this department on the designated till.
3. Keep the device signed in and the app running. Android may suspend or stop it. Use the server gateway for continuous paid dispatch. When a gateway route is assigned for a paid service, the device skips automatic printing of that line.
4. The first ticket is reserved on the server. A successful reservation alone cannot prove the printer produced paper. For lost connections, interrupted jobs or a paper jam, inspect the printer and journal before requesting a marked copy. Automatic failover is limited to a verified backup before the primary starts writing.
5. The shared renderer uses 58 mm or a 72 mm printable area on wider rolls. The Android driver accepts that 72 mm content on 76 and 80 mm stations. A4, A5 and Letter use the system print service.

## Acceptance before wider rollout

Use a designated training outlet. Check account restrictions, paid and free requests, a mixed food/drinks/service order, delayed service, cancellation, assignment conflict, handover and offline recovery. Verify actual paper on each device, printer failure during a job, drawer and terminal hardware, push sound and navigation on locked devices, and behaviour after a restart. Confirm the pilot update on a hotel phone before updating the remaining tills. Windows installation and platform-specific drivers remain separate.
