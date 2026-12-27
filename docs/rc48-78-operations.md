# RC48.78 operations

## Correct a split

In Split Orders → Order actions, select the business date and find the portion. Include paid bills if necessary. A full Super Admin signs in with MFA, checks the preview, supplies the reason, confirms and completes step-up verification.

- **Void payment** reverses an eligible manual POS or manual transfer entry recorded in error. It reverses the entire payment, including any allocations to other portions. Check the reopened balance. No funds are returned to a bank or card.
- **Void portion** cancels an unpaid, waiting portion, releases its stock reservations and preserves the other portions. Voiding the final portion closes the order.
- Use Finance for reconciled, protected or externally collected payments. Use the existing review path for prepared orders. Staff requests to void an order cover the whole order.
- Review the correction history on the order. The original payment and audit trail are retained. Affected issued shift reports are queued for recalculation.

## Count and record losses

In QR Admin → Outlet stock settings, select the physical supplier, choose the menus to count and enable stocktaking. Check the supplying outlet shown for each menu. With split routing enabled, count shared items once at their source. Configure independent outlets separately. Existing settings retain the previous all-menu scope until changed. Verify opening balances and sale tracking separately.

Open Outlet stock → Shift counts & balances → Destroyed items in Staff Web or POS. A user with adjustment access selects the supplying outlet, an employee on an eligible active shift, a product, quantity and reason. Check the effect before confirming.

- For an untracked item without an opening balance, the incident records the loss only.
- For an initialised balance, the incident and waste movement are saved together. Stock controls, held quantities and reservations still apply. Use Stores for lot-controlled stock.
- Review incidents in the employee's shift summary. There is no payroll deduction.

## Find balances

Open a shift report and select **Not Paid** for orders with a positive balance, including partial payments. Search for a code, outlet or amount without currency formatting. Select a column heading to change the sort direction. Filtering affects the displayed subtotal and leaves the shift figures intact.
