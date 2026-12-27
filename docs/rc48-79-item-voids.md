# RC48.79 · Item and portion voids

## Correct an open bill

Use **Split Orders → Order actions** and select the service date. Open **Manage order** from the source outlet. Authorised staff can also open it from My Orders.

1. Choose **Partial void** and select the items. Tick a line to remove every unit, enter a smaller quantity to remove individual servings, or choose **Select portion** to include that outlet's entire portion.
2. Check the quantity and the remaining amount beside each outlet. Enter a reason and confirm. When approval is required, another authorised administrator reviews the selection in Transactions.
3. Choose **Full void** to cancel all remaining items on a bill. Full void has a separate permission. A selection covering the whole bill cannot be submitted as a partial void.

To correct an older amount-only void, a Super Admin uses **Partial void · Assign earlier void**. Select items whose value exactly matches the original credit and verify with MFA. This associates the existing credit with the selected items and recalculates the outlet and employee allocations. It preserves the guest's balance. Never enter a second void for this purpose.

## What changes

- The server calculates the monetary value in minor units using the original portion weights. Each portion keeps its own staff attribution. VAT, service and tip components are reduced only on the affected portions.
- A partial void keeps remaining items available to prepare. The system revises waiting tickets, cancels empty tickets and releases only the affected reservations. A fractional ingredient allocation that cannot be represented exactly requires review.
- Completed voids preserve a record of item names, quantities, amounts, staff, outlets, time, actor and reason. Affected issued shift reports are flagged for recalculation. A fully voided bill contributes no sales or balance due.
- Review the order's change history or in the split correction history for a Super Admin. The date filter includes closed portions.

## Limits

Item selection applies to eligible unpaid, unserved orders. Handle prepared goods, external payments, reconciled or closed periods, shared checks, promotions and other protected transactions through the appropriate existing adjustment or Finance process. The payment reversal action is separate. Nothing is automatically applied to earlier voids.
