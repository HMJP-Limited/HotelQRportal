# HotelQR RC48.1 pilot

The release is optional. Publishing the two signed pilot releases leaves device assignments and all outlet settings unchanged. Use Standard on supported Windows 10 or 11 x64 PCs. Legacy Auto Setup is for the Windows 7 SP1 x64 pilot. Automatic updates use a separate signed Legacy payload.

## Before enabling split orders

1. Upgrade both the selling and receiving tills. Check that the receiving staff can sign in to the correct outlet. Keep a staffed, connected preparation screen open. Do a test print on the assigned printer.
2. Open [Split Orders](https://qr-admin.ternopildew.ltd.ng/settings/order-routing) as the owner. Choose **Preview restaurant & bar defaults** and review each selected source and the matched item counts. Assign the actual outlets from the lists. Check drink classifications, including Shisha.
3. Route food from participating bars to Restaurant, with each bar preparing its own drinks. For Restaurant, assign food to Restaurant and drinks to Inner Bar. Leave Rooms and future outlets unselected.
4. Select **Enable split preparation**, enter the reason and save with MFA. Start with one selling outlet. Test one mixed guest check and verify each receiving queue before adding outlets.
5. If automatic printing is needed, allow it on the source rule. On one receiving desktop per outlet, open **Preparation tickets** and select the receiving outlet for that session. Re-select after sign-in.

## Running a shift

- The selling outlet owns one guest bill, one set of charges and one collection. The preparation report attributes item value to destinations. Do not add those values to sales.
- Each preparation team accepts its own ticket, starts preparation and marks it ready. Wait for every active ticket before treating the entire order as ready. Report an issue with a reason if the team cannot prepare the order. A manager can resolve it.
- A revised ticket indicates the changes and the current quantities. Replace the old ticket. For a cancellation, stop work on that ticket. Check the printer before requesting a marked reprint.
- For catalogue mismatches or a paused destination, correct the configuration or availability before retrying. A cached route requiring a different outlet needs connectivity. Refresh menus before outages and after routing changes.
- To suspend routing for new sales, turn it off and save with MFA. Existing tickets retain the original destination, even for edits. Finish those tickets before downgrading any receiving POS.
- Search the reason list when editing an unpaid order or changing a payment method. Recorded corrections still follow the configured transaction privileges and approval policy.

## Moniepoint

[Moniepoint settings](https://qr-admin.ternopildew.ltd.ng/payments/moniepoint) start in **Off** mode. No live bank connection is provisioned.

- **Simulation only** uses test identifiers. Add a test terminal, save, then run a test with an empty bill field. Repeat with the same terminal, channel, reference and amount plus a test bill. Confirm the test match. Simulated entries never settle a sale.
- **Manual verification** requires a real mapping. Match the terminal ID to its outlet and remove test devices first. During a POS collection choose the mapped device and select Card or POS transfer. Compare the bank credit, amount and full transaction reference independently before confirming. Never enter a card number, PIN or access key. The two example slips contain printed text, so enter the reference manually.
- Returning to **Off** hides the manual mapping for new payments and preserves historical records. No provider API, terminal push, webhook verification or automatic settlement is enabled by this pilot.
