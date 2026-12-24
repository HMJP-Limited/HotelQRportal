# Executive consumption reporting

## Daily close

Open **Daily Summary → Items Sold** for the correct shift and outlet. The quantity in the circle is the executive quantity. Add regular and executive quantities to reconcile the total for each item. For example, twelve regular portions at ₦5,000 plus two executive portions account for fourteen portions, ₦60,000 of sales and ₦10,000 of executive value.

- Cancelled, voided and expired orders contribute no units. Cancelled, voided, rejected and unavailable lines also contribute no units. Requests awaiting placement contribute no units.
- Item values use the recorded line amounts before bill credits. Use order totals to reconcile credit adjustments. The printed Sales column holds regular value only.
- The full report and the orders report group executive entries separately. Older sealed summaries retain their original data. The viewer recognises their existing internal item labels.

## Director oversight

In QR Admin staff management, grant **Executive register** in the Director settings. Grant **Profit & loss** to include recorded costs. A personal statement alone gives no access to the full register. Both the menu and API enforce the reporting scope.

Open **Executive analytics** and select a period and outlet. Dates use hotel time. The dashboard counts active orders by placement time. Use **Orders** to inspect lines, including records excluded from totals. **Unplaced requests** uses request time and keeps a separate history. The dashboard groups orders by their current beneficiary. A transfer can change the breakdown for an earlier period.

## Finance review

Executive orders carry zero POS tax. Their amounts and direct item costs stay outside the trading result. Director reports use saved order-line costs. Missing commercial costs suppress profit and margin. The Finance trading report uses the recorded cost snapshots of eligible commercial lines. Executive stock consumption still needs to be reconciled.

Use **Tax & Compliance → Executive consumption** for separate review before filing. Zero POS tax does not determine statutory treatment. These reports do not amend filed returns or change sealed records.

## Compare outlets

Open **Outlet comparison** in Director oversight or the **God View** group. Choose a period of up to 370 days, select the outlets to include, and compare with the preceding period or last year. An in-progress period compares elapsed time. The two ranges shown above the charts use the hotel's time zone. Custom end times are exclusive.

- The ranking, trend and share charts follow **Chart metric**. Use the time slider to inspect exact values. Select a ranking bar to change the product table. The share chart needs a positive total without negative components.
- Sales and balances are attributed to the outlet credited for each line. One split order counts once in each participating outlet. Adding these counts does not give a unique hotel order count.
- Collection figures follow the collecting outlet and payment time. Outstanding balances are current balances for orders placed during the period. These figures can differ when an older order is settled today.
- **Executive** compares units, order counts and internal value separately. **Profit estimates** shows sales less VAT and recorded commercial item costs, before expenses. It requires the Director profit privilege or accounting or super admin access covering the outlets.
- **Export Excel** uses the current outlet selection, including period totals, prior figures, tenders, products and time series. It requires reporting export access. The product search only filters the on-screen detail table.

## Historical costs

Set a cost price per unit in the menu catalogue. Filter by **Missing cost price** to find gaps. The server records the unit cost and currency when it creates an order line, including when it accepts an offline order. A genuine zero cost is valid. A missing cost stays unknown. Changes to the catalogue leave earlier orders unchanged. A quantity reduction carries forward the old cost. Added items use their own cost at entry.

In **Outlet comparison → Product detail**, select an outlet and search for a product. **Cost coverage** shows how many units have a usable cost in the order currency, the lowest and highest cost per unit, and separate commercial and executive costs for the covered units. Excel includes this breakdown for authorised users. Missing executive costs only affect the executive figures. The inventory panel still values stock and waste at current catalogue prices.

## Outlet targets and variance alerts

In Staff Web or the desktop app, open **God View → Performance targets**. Directors can open **Targets** in their reporting workspace. God View access determines which outlets appear. Managers and hotel or group administrators with that access can set targets and acknowledge alerts within their assigned scope. Directors have read-only access.

1. Choose **Add target**, an outlet, period and metric. Enter a whole number for regular orders or units. For monetary goals, enter the amount in the displayed currency. Use **Edit** to change an existing combination or clear **Active** to pause it. Give a reason for each change. Edits apply immediately to the whole current period.
2. For sales, net collections, regular orders and regular units, the expected amount follows the elapsed fraction of the local day, Monday-based week or calendar month. Choose how much of the period to wait before checking. A 10% threshold flags differences of at least 10% above or below expected pace. Split sales follow the credited outlet and collections follow the collecting outlet.
3. Outstanding balances and executive order value use full-period limits. The balance covers amounts still due on orders placed during this period. A zero threshold flags any excess. These limits have no waiting period.
4. The server checks active targets at save time and about every five minutes. The in-app count shows open, unacknowledged alerts. Open **Variance alerts** to review a breach and record a note. Acknowledgement removes that alert from the count. Recovery, a change of direction, a target change or the end of a period closes the alert. The next breach gets its own record.
5. **Closed periods** shows final readings. A late payment can subsequently change a live report's balance. The page shows up to 200 recent period results and 300 alerts, with open alerts first.

No targets are created during installation. Target changes and acknowledgements are recorded in the audit log.
