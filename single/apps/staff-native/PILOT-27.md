# HotelQR Staff · Android Pilot 27

[Download Android 2.6.0, build 29](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot27-2.6.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot27-2.6.0.apk.sha256)

## Upgrade one station first

1. Finish open sales. In Sync centre, clear pending work and review uncertain prints and payments. Keep the existing app and its data until the upgrade succeeds.
2. Install the APK over the existing signed pilot. If Android reports a signature conflict, stop and contact the administrator. Removing the existing installation can erase unsent work.
3. Sign in with the staff member’s own account. Check the outlet and open the shift checklist. Run the equipment checks, print a test and confirm paper output before enabling automatic tickets.
4. Keep a supervised fallback till available until you have tested your actual hardware and received an alert from another device.

## Configure service queues

In [QR Admin printer settings](https://qr-admin.ternopildew.ltd.ng/settings/printers), expand the outlet under **Outlet routing** and open **Department printers and staff**.

- Select a department, staff, ticket paper, direct print copies and escalation interval. A standard team with no assigned members allows every eligible operator. Cashier-only accounts are limited to the cashier queue.
- To restrict service work, select both membership and the restriction checkbox for each permitted team. The operator then sees only marked service queues. Supervisors retain oversight. Other portal permissions still come from staff roles and outlet assignments.
- Use **Add a service department** to create a custom queue. Assign a first operator. In Service Centre, a supervisor can transfer an open, unprinted complimentary request from Service history. Bills and paid lines stay on their original routes.
- Enable approval where another supervisor should verify work. The assigned operator can add a note and an optional photo. Keep guest identities and documents out of photos. The app accepts small photos up to 635,000 bytes. A supervisor can approve the request or return it for revision. The person who submitted it cannot approve it. Photos are available to the assigned operator and leads for seven days. A guest can acknowledge a completed request from the originating guest session.

## Route and verify printing

Use a managed Android till assigned to the outlet for automatic department printing. In Service Centre, choose a department, select its direct printer, calibrate the matching roll and enable automatic tickets. Leave the station signed in, connected and unlocked. A powered-off or force-stopped phone cannot serve as a print station.

| Check                                  | Expected result                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Mixed meal, drink and towels           | Kitchen and bar tickets contain only their preparation lines. The service queue receives the towels.                             |
| Two tills try the same original        | One reservation succeeds. A later manual reprint carries the COPY label.                                                         |
| Gateway handles a paid service         | Automatic Android dispatch skips the paid item. Complimentary requests remain eligible.                                          |
| Temporary connection failure           | The station retries with increasing delays. If the result is uncertain, inspect the paper and print history before reprinting.   |
| Printer mismatch or failed calibration | Fix the printer setup and re-enable automatic printing if paused.                                                                |
| Paper                                  | Check 58, 76 and 80 mm rolls and A5, A4 and Letter sheets. The common renderer caps the printable width on wider rolls at 72 mm. |

The fleet panel shows the latest report from subscribed Android stations. Three minutes without a report marks a station stale. A ready status confirms software checks only. Verify the cut, margins and output on paper.

## Orders and handover

- Switch between pickup, table and room before checkout. Compare the basket, review and bill. Verify that the room charge is applied once. Missing cached rates require reconnection before offline checkout.
- On a compatible Android till, use **Show customer display** for a second presentation screen. Check the items and total. The screen clears when the app loses focus or after 90 seconds without a basket change.
- Retry a failed complimentary request in Sync centre using the original request within one hour. After expiry, check Service Centre and reconfirm with the guest before creating a replacement.
- In **Supervisor review**, inspect overdue services, approvals, unresolved transactions and printer warnings. Covered service value counts service lines on fully settled orders. Reconcile partial payments, refunds and room postings in Finance.
- Test [direct Firebase notifications](BACKGROUND-NOTIFICATIONS.md) with two accounts. Verify sound and tap-through, then repeat with a different outlet. The receiving account should see only its assigned work.

## Release limits

This is a locally signed pilot. The software checks use isolated orders and generated PDFs. Complete a physical acceptance run on the hotel’s Android devices, printers, external display and payment terminals before wider rollout. Keep the signing identity and release files under hotel control.
