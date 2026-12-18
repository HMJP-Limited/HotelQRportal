# HotelQR Staff · Pilot 11

Android 1.0.9 (10) targets the Desktop RC21 workflows. Install over the previous native pilot. The separately packaged staff web application is a different product. Keep the existing app installed to preserve local orders and printer preferences.

## Managed updates

Apply the POS and mobile rollout migrations and deploy the API before publishing the QR Admin controls. Install 1.0.9 on pilot devices before assigning staged updates. Earlier versions do not support the managed rollout check. A required minimum version applies across the platform, including paused and unassigned devices. Keep the minimum at the supported baseline during a pilot.

In QR Admin, open **Software & Devices → Mobile Updates**. Select a platform, approved devices, the hotel-local window and the check interval. Use a stable HTTPS address for the signed package or store listing. Confirm the settings with owner MFA. Check device status and policy history before widening the rollout.

The unlocked app checks while in the foreground. Staff can check again from their profile. Finish pending transactions, sync offline work, confirm prints and close cashier shifts first. Opening an offer rechecks the policy before handing installation to the operating system. Keep the original application ID and signing identity.

Pause offers to stop a rollout. Restoring a previous policy changes future offers only. To revert installed software, publish the corrected code with a higher build number. Windows POS uses the separate RC21 update service and its own signed packages.

## Before the first shift

1. Confirm the hotel and assigned outlet. In QR Admin, review **Print & Document Management**. In the native app, use **Home → Print centre → Policy** to review permitted templates, paper, margins, copies and automatic events.
2. Open **Printers** and configure each available destination. For Xprinter XP-80, select the XP-80 80 mm preset. It accepts both 76 mm and 80 mm layouts. Keep the hotel layout at 76 mm if that is the selected design. Send a test ticket. Use **Calibrate printable width** to reduce the raster width if the right edge clips. Enable silent printing only after testing.
3. For automatic cashier receipts, enable sales in QR Admin and **Print after collection** in the cashier's profile. Station events remain server-managed. Avoid sending the same station ticket manually after an automatic release.
4. Choose tones for orders, deliveries and payments. Allow notifications on the device. Configure the repeat interval and turn on repeated alerts for the outlet if needed. Android settings control background channels.

## During service

- Use the open checks shown in order details to find a table. An open check indicates an active bill. It does not confirm physical occupancy.
- Use **Collect payment** in order history to find an eligible outstanding bill in the correct queue. Verify the amount, payment method and bank or terminal result before confirming. For a lost response check the existing collection first.
- Use the order number in **Print centre** for sales, checks, VAT, digital, refund, reconciliation, kitchen or bar documents. The available choices depend on your roles and outlet.
- Print a combined bill from **Tables**, a guest folio from reception, and an interim X or final Z report from **Daily summary**. Use **Slips** for delivery and room service documents or for authorized outlet stock receipts, transfers, counts and wastage. Stock documents require property-wide administrator access. Folios require an eligible property-wide reception or leadership role.
- A system dialog or a submitted job cannot confirm paper delivery. Check the paper first. Use **History** for order reprints or reopen the original record for other documents. A repeat job on this device prompts for a reason and marks the copy. The local journal retains 50 recent jobs per account and outlet.
- A status sync sends pending audit messages only. Reconnect and use **Sync now** to check queued work. Resolve exceptions before leaving the shift. Review any previous-day warning with Finance.
- Close the till, review variance, then select **Final shift report**. Print or export PDF or Excel before closing the report to sign out. Reopen archived reports from **Daily summary**.

## RC20 alignment

The cashier balance occupies a separate line above the payment actions. Print results appear below the print buttons. A submitted job still needs a paper check. Marked copies use the hotel time at reprint, including across midnight. Offline copies use the last verified outlet time zone for this account. If it is unavailable, reconnect and open Home for the outlet. The time shown when a PDF was saved is separate from the time of the reprint.

## Release requirements

The server needs RC19 print profiles and the mobile printing API. Pilot 11 requires no additional migration over RC19. Deploy the API first. The application uses the existing pilot certificate. Move to managed signing and an approved distribution host before general rollout. A minimum version policy should only be enabled when that release is accessible.

Run the native type check, lint and unit suites, the API printing, receipt access, mobile and summary tests, and an isolated checkout with a test outlet. Verify both direct and system printing. Field acceptance still requires the hotel's devices, paper, cash drawer and terminal, and a background notification with a registered phone.
