# HotelQR Staff · Android Pilot 30

[Download 2.9.0, build 33](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot30-2.9.0.apk) · [SHA-256](https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot30-2.9.0.apk.sha256)

Finish any open payment, synchronize pending orders and resolve uncertain prints before upgrading. Install over the existing Android pilot to keep local data. This build uses the pilot certificate. Sign in, confirm your outlet, check alert permissions and run the shift printer check before accepting orders.

## Operating guide

| Area | Procedure |
|---|---|
| Service charges | Confirm the destination and the eligible lines. Enter the tray or guest count when prompted. Check the quoted total, VAT and service charge before submission. Review recorded charges in the order, check and cashier views. A supervisor must approve exemptions online. |
| Guest printing | After an edit, print the current check. The server uses the shared print history for desktop and mobile. With two originals configured, the first issue produces two copies even after an edit. Subsequent requests produce a marked copy. Preview does not consume the original. |
| Kitchen and bar | Open Station changes in the kitchen or through alerts. Check the station, order number and revision. Apply only the listed additions or reductions. Acknowledge after receiving the change. Acknowledgement and print submission are tracked separately. |
| Automatic dispatch | Use an approved managed Android station with silent automatic printing. A recent amendment can dispatch automatically when the original for that station was already reserved. Review older or uncertain tickets manually. Check the physical output before asking for a marked copy. |
| Escalation | Set the outlet reminder delay for new changes in Station changes. The default is five minutes. Eligible outstanding changes can prompt up to three reminders within 12 hours. Open the alert to review the order timeline. Always check the queue if push delivery is unavailable. |
| Offline conflicts | After reconnecting, open the pending cash order and select **Compare current prices**. Review the revised amount with the guest. Use **Accept revised cash order** only when agreed. The retry retains the request ID. Escalate unavailable products, changed modifiers and exemptions for review. |
| Reconciliation | In Finance, open **Service charge reconciliation**, choose 1 to 93 days and optionally restrict to a till shift. Check each currency separately. Search by order, waiter, cashier, manager or settlement and export the filtered results. The full service charge stays open on a partly paid bill. Unknown historical exemptions cannot be included in known gross charges. This report is separate from X/Z slips. |
| Shift handover | Use **Last order** for quick review or printing. Check outstanding amendments, offline conflicts, printer status and alert permissions at handover. Keep unresolved incidents visible to the next operator. |

## Release checks

Apply migration `20261223010000_change_tickets` before starting the new API. Retain the change records when rolling back clients. Historical revisions remain available through the amendment history. The queue records new amendments going forward.

Before wider rollout, use a training outlet with an authorized cashier, waiter, kitchen, bar and supervisor. Confirm a second outlet is inaccessible. Amend an order before and after printing, then verify station separation, one original reservation across two devices, paper-out recovery, an exemption, offline replay and a background alert on a locked phone. Verify a physical payment, settlement, drawer and actual paper output on each installed model. Never repeat a payment to recover a failed print.
