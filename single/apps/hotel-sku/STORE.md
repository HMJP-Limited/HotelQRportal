# Hotel SKU 1.8.0 and Store & Inventory

Use **Staff portal → Management → Store & Inventory** or **Hotel SKU → Inventory → Store & Inventory**. The release download and device controls stay in **QR Admin → Software & Devices → Hotel SKU**. Both clients read the same property register. Reload after granting access or changing a product.

## Rollout at Ternopil Dew

1. Start with Restaurant and Inner Bar. Choose one shared balance for centrally sold items or set each selling outlet's stock mode to outlet in Product Studio. A warehouse location is a custody location. It does not replace an outlet's selling balance.
2. Select two independent property administrators for approvals. In **SKU & Barcodes**, delegate the inventory grant only to staff responsible for stock. Restrict their outlet assignments to their work area. A barcode registrar alone cannot submit store documents. A property manager has reporting access. Property accountants can review costs and handle invoice matching in the portal. Staff who only use a locked station cannot use this register.
3. Add stores, select the catalogue item, or create a hidden material. Use the smallest whole unit needed, such as ml or grams. Record the physical **Opening balance**, lot, expiry and unit cost. A different administrator approves it. An untracked selling item starts at Shared stock. Use a correction or a delivery after the first movement. No opening quantities or expiry dates are inferred.
4. Set a replenishment rule per item and location. Enter minimum and target in units, pack conversion and expiry warning in days. A case of 24 is 24 units if a bottle is the base unit. Scan the product first. Convert a pack count only once and check the resulting unit quantity at review.
5. Set **Approval policy** for the count tolerance and age at which open documents appear overdue. Select **Require reviewed documents** to block direct unreviewed adjustments, receiving, transfers, counts and loss entries. This setting initially preserves the existing workflows. It does not turn the older receiving and transfer tools into approval workflows.
6. Compare balances, expiry and usage to physical counts for a full service period. Review alerts daily before introducing more locations.

## Changes in 1.8.0

Use **New document** on the phone or **Inventory action → Start** on the staff portal. **Practice only** validates one entry against current data and rolls back the transaction. It does not create a practice ledger or advance a document. Clear the checkbox when ready. Review the resulting document and audit history after submitting.

| Operation | How to use it |
|---|---|
| Assign responsibility | Give the Inventory grant in SKU & Barcodes. Select **Store responsibilities** for each staff member and permitted location. A store manager can approve another person's multi-item purchase up to the approval ceiling. Procurement can request purchases, a custodian can receive and dispatch at the source, and a counter can enter stocktake quantities. These assignments supplement existing rights. A zero ceiling blocks purchase approval. Use Remove to revoke a duty. |
| Open balances | Choose **Opening stock import** and the physical location. In the browser, download the template and import CSV or the first worksheet of an XLSX file. Use plain cells with no formulas and format SKUs as text. A batch identifier is required. Expiry is optional in YYYY-MM-DD. Up to 500 products, 50,000 characters and 1 MB per file. One repeated or previously opened item prevents the full posting. An independent approver checks the opening. |
| Scan cases | Use **Add package barcode** for a stock-only unit conversion. Respect the barcode approval policy. Refresh the catalogue after registration. Choose **Scan products** inside a multi-line form. Repeated scans add units. Check the quantity and complete the cost and batch before submitting. |
| Source goods | Capture quotations with validity dates. **Quotes** compares active offers and highlights prices above the current catalogue cost. Use **Multi-item purchase order**, a current budget and a supplier. After approval, enter each delivery against its order. Check the agreed price, batch and quantities. Match each invoice to received unbilled units. A different colleague posts it to Finance for review. |
| Reconcile payables | Check **Payables** for the due date, Finance status and amount outstanding. After the expense is approved, **Record supplier payment** captures a partial or full payment already made. A second person confirms it. Confirm the external payment separately. No bank transfer is initiated. Reconcile older invoices and rejected expenses in Finance. |
| Move stock | Raise a **Multi-item requisition**. After approval, dispatch all or some items. The dispatcher and receiver each type their own full signed-in name. The receipt can be partial. Omitted lines are short. Record zero for a fully missing delivery. A separate reviewer must account for short stock as a return or loss before redispatch. Signatures are authenticated name confirmations. |
| Close the day | Start **Stocktake / daily close** for today's date. Count tracked balances and save rows in groups. Each row has one counter. A 30-minute optional movement pause can interrupt order fulfilment, so coordinate it with the till. Release it manually if necessary. A variance above tolerance requires an independent full recount. A third person must approve. Reopen and restart if balances changed. **Daily close** shows today's movements, sales usage, waste, adjustments and current balance. |
| Check food and drinks | Use grams or millilitres as the base unit for weighed or poured stock. A recipe can specify 0.25 kg for a gram ingredient, or 2.5 cl for a millilitre ingredient. Quantities must convert to whole base units. **Measure open bottles** adds unopened bottles times capacity to the measured loose quantity. Use the existing production workflow for prepared ingredients. |
| Investigate | Use **Report discrepancy**, add the reason and optionally attach a photo. Another manager records the resolution. Open **Documents** for evidence, the staff audit and a printable QR reference. The reference alone grants no access. |
| Work offline | After loading the register, save eligible requests or count rows as encrypted drafts. Submit once reconnected. Confirm the register before editing a conflicted draft. Editing creates a new request, so discard the original after checking it. Reattach any photo. Approvals, invoices, payments and stock posting require a connection. |
| Receive alerts | Tap **Enable inventory notifications** in Store & Inventory and allow Android notifications. Select the option again if prompted. This requires a Google Play services device. A valid staff session and current permissions are required. Enable again after logout or a token change. Review alerts in the register, even if the phone has been offline. Authorized Finance and admin users can schedule a daily or weekly in-app Digest of open and overdue documents. |
| Interpret valuations | **Valuation** shows the moving average since release, using the catalogue cost as a starting estimate where available. **Journal** shows movement-level inventory entries, including cost of sales, for up to 5,000 movements over 90 days. The headline value uses batch costs. Neither report is a full general ledger. Missing costs need investigation. |

### Examples for line entry

Replace the sample references with actual internal SKUs. Separate thousands without grouping characters. Enter unit prices in hotel currency.

| Action | One row |
|---|---|
| Opening stock or goods received | `DRINK-01,24,750.00,LOT-A,2027-10-31` |
| Order or quotation | `DRINK-01,24,750.00` |
| Count, dispatch, receipt confirmation or supplier invoice | `DRINK-01,24` |


## Single-item workflows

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
- Usage and margins cover 30 days. Forecasts extrapolate usage for 14 days. Stock alerts include expired and expiring lots, low balances, slow movement and count variances. A high waste flag denotes more than one wasted unit and more than 10% of recorded usage. Alert lists update when the store is refreshed. Firebase alerts are optional.
- The document view includes all open work and the most recently updated 500 records. The movement view shows up to 5,000 entries over 90 days. Older records remain in the database.
- When permitted, save a transfer, loss report or count request from a loaded form as a device-encrypted draft. Review and submit after reconnecting. A draft does not change stock. Check the register before recreating a request after a connection failure. Use the original draft to retry safely.
- The migration is additive. Roll back the app images together if needed and retain the store tables for reconciliation. Never drop posted documents as part of a software rollback.
