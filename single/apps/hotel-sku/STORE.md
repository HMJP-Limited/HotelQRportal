# Hotel SKU 1.7.0 and Store & Inventory

Use **Staff portal → Management → Store & Inventory** or **Hotel SKU → Inventory → Store & Inventory**. The release download and device controls stay in **QR Admin → Software & Devices → Hotel SKU**. Both clients read the same property register. Reload after granting access or changing a product.

## Rollout at Ternopil Dew

1. Start with Restaurant and Inner Bar. Choose one shared balance for centrally sold items or set each selling outlet's stock mode to outlet in Product Studio. A warehouse location is a custody location. It does not replace an outlet's selling balance.
2. Select two independent property administrators for approvals. In **SKU & Barcodes**, delegate the inventory grant only to staff responsible for stock. Restrict their outlet assignments to their work area. A barcode registrar alone cannot submit store documents. A property manager has reporting access. Property accountants can review costs and handle invoice matching in the portal. Staff who only use a locked station cannot use this register.
3. Add stores, select the catalogue item, or create a hidden material. Use the smallest whole unit needed, such as ml or grams. Record the physical **Opening balance**, lot, expiry and unit cost. A different administrator approves it. An untracked selling item starts at Shared stock. Use a correction or a delivery after the first movement. No opening quantities or expiry dates are inferred.
4. Set a replenishment rule per item and location. Enter minimum and target in units, pack conversion and expiry warning in days. A case of 24 is 24 units if a bottle is the base unit. Scan the product first. Convert a pack count only once and check the resulting unit quantity at review.
5. Set **Approval policy** for the count tolerance and age at which open documents appear overdue. Select **Require reviewed documents** to block direct unreviewed counts and loss entries. This setting initially preserves the existing workflows. It does not turn the older receiving and transfer tools into approval workflows.
6. Compare balances, expiry and usage to physical counts for a full service period. Review alerts daily before introducing more locations.

## Daily workflow

| Task | Workflow |
|---|---|
| Replenish a bar | Request stock, approve independently, dispatch to transit, then have someone other than the dispatcher confirm actual units. Resolve a shortage by receiving the balance, returning units or approving a write-off. |
| Purchase goods | Create a Finance supplier and use a current budget with the correct outlet and category. Record quotes for comparison. Request one item per controlled purchase. A different administrator approves. Receive one batch at a time at the approved unit cost. Confirm the goods receipt references. |
| Pay a supplier | Match the invoice to the fully received quantity and approved cost. A separate person sends it to Finance as a draft expense. Review the expense and settle it in Finance. Invoice scanning suggests a number from English text on Android. Verify the original and enter the amount yourself. |
| Prepare a recipe | Use one tracked ingredient per line, such as `GIN-ML = 25`. Set the output yield. On-sale deduction requires whole base units per serving and an untracked parent. For batch production, choose production mode and track the output. Record the actual yield when producing. |
| Reconcile a count | Schedule a count. Count without a suggested number. A variance above tolerance requires a second counter. Approval must come from someone who did not count. Plan for three people when a recount is needed. If stock changes, cancel or reject and count again. |
| Record losses and returns | Record the cause and quantity, then obtain approval. Track supplier credits against returns. Record refundable containers with their own SKU and the deposit per container. Confirm partial returns against the credit reference. |
| Issue supplies | Record the department or minibar destination and reason. This reduces inventory on approval. Use the till for a sale that charges a guest. Avoid entering both movements for the same units. |
| Trace and print | Open Documents and select a reference. Review the audit trail. Print in the browser or through Android Print / Save as PDF. Export a filtered report from the staff portal as CSV. |

## Interpretation and limits

- Valuation uses the unit costs of recorded lots and the catalogue cost for unbatched quantities. Review missing costs before relying on totals. Margin estimates use sale cost snapshots where available. Fallback estimates use current recipe costs and are labelled accordingly. They exclude other operating expenses.
- Usage and margins cover 30 days. Forecasts extrapolate usage for 14 days. Stock alerts include expired and expiring lots, low balances, slow movement and count variances. A high waste flag denotes more than one wasted unit and more than 10% of recorded usage. Alert lists update when the store is refreshed. This release does not require or install an external push service.
- The document view includes all open work and the most recently updated 500 records. The movement view shows up to 5,000 entries over 90 days. Older records remain in the database.
- When permitted, save a transfer, loss report or count request from a loaded form as a device-encrypted draft. Review and submit after reconnecting. A draft does not change stock. Check the register before recreating a request after a connection failure. Use the original draft to retry safely.
- The migration is additive. Roll back the app images together if needed and retain the store tables for reconciliation. Never drop posted documents as part of a software rollback.
