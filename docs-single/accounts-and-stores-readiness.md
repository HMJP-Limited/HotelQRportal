# Accounts and Stores readiness

## Read the dashboard

Open **Accounts → Dashboard**. Set the hotel or outlet using the property control above the heading. Choose the end date and a period of 7, 14 or 30 calendar days in the property time zone. **Days** lists the daily figures. Selecting a date makes it the new end date. The web sidebar remembers its size per user and property in the current browser.

| Measure | Interpretation |
| --- | --- |
| Orders taken | Regular orders placed in the period after credits, including open orders. A split contributes its share to each supplying outlet and counts once in the overall order count. |
| Covered and still due | Current coverage and balance on those orders. Later payments and room postings can change these numbers. |
| Receipts | Captures less refunds by collecting outlet and capture date. They can include payments for earlier orders. Check each exception against the statement or terminal before marking a match. |
| Delivered | Regular sales by delivery date. Open tickets need a service review even when fully paid. |
| Executive | Internal consumption, shown separately from customer orders. |
| Daily close | The selected day only. Check delivered sales, receipt matches, expenses, open business days and till evidence before closing. |

Use **Staff shifts** for shift history by start date. An extension changes the end time and moves the report due time to one hour after the revised end. To review property-wide shifts, select the entire hotel with a hotel-wide role. An outlet filter selects shifts explicitly assigned to that outlet. Shift access alone does not allow changing email delivery settings.

## Before the first controlled close

1. Assign duties, locations and approval limits. Verify each person sees their own scope. Confirm the logo, time zone and currency on both workspaces.
2. Agree the cutover with Finance. Review old business days, open orders and unpaid balances. Import statement evidence and check fees, net deposits, cash counts and supplier balances. Investigate differences individually.
3. Verify mappings and an opening trial balance. Prevent double counting of imported opening figures and previously recorded activity.
4. Verify items, suppliers, locations, packs, units, recipe yields and costs. Take a signed physical count per location and lot. Review the preview and obtain independent approval before enabling stock deduction.
5. Pilot one outlet. Follow a purchase through receipt, transfer, sale, stock deduction and bank matching. Verify waste, an executive issue and a reversal. Reconcile actual quantities and balances before adding other outlets.
6. Assign PCs only after the designated staff have signed off. Publishing installers leaves terminal assignments unchanged.

## Inventory onboarding in RC48.84

Choose **Entire hotel → Go-live controls → Inventory onboarding** in the Accounts or Stores workspace. The web portal and desktop app use the same live snapshot. Refresh after an approval or configuration change.

An active hotel-wide administrator, accountant, manager or storekeeper can review the plan. Supervisors, directors, outlet-only staff, test accounts, locked stations and blind counters cannot access this report. Recorded costs and valuations are limited to administrators and accountants. Each action uses the permissions and approval process for its Stores document. A hotel-wide accountant can propose a cost sheet. An independent administrator approves it.

1. **Products** shows active menu products and tracked stock materials. Check the base unit, classification, supplier invoices and recipes. The cost of ingredients is calculated from quantities in their recorded units. Resolve missing ingredients and unit mismatches before relying on this figure. A selling price is never used as a cost.
2. **Supply routes** shows the ordering outlet, split destination and counting status separately. A split drinks destination needs drinks or all-menu counting. Food is optional when only drinks are counted. Review disabled destinations, onward routes, unavailable products, shared stock and differences between stock sources and physical counts.
3. **Opening stock** lists each component once per supplying location, including ingredients shared by multiple recipes. Count at the physical supplier. Do not repeat the same stock at ordering outlets. Establish the correct unit for shots, bottles and service items before counting. Never count a finished product and its consumed ingredients for the same sale.
4. **Checks** shows on-hand quantities, openings and reorder rules. Arrange an independent physical review, resolve pending documents, and certify each opening with a second reviewer. Use **Parallel operations** to review the remaining readiness checks. Opening imports close at activation, including requests made earlier.

### Import sheets

Use the template downloaded for the selected filter or location. Import CSV, TSV or the first sheet of an Excel workbook with at most 500 product rows and 1 MB per file. Paste values only. Use the hotel currency with a decimal point and at most two decimal places.

| Sheet | Columns | How to use it |
| --- | --- | --- |
| Unit costs | SKU, quantity, cost | Keep quantity at 1. Enter verified positive cost per base unit. Remove unchanged rows. |
| Opening count | SKU, quantity, cost, batch, expiry | Use a positive whole quantity, verified unit cost and actual batch. Optional expiry uses YYYY-MM-DD. Separate the locations. |
| Supplier registration | Supplier, email, contact | Use the supplier document with up to 100 unique names and addresses. Contact names are optional. |

Check the preview against the signed count and invoices. **Review document** opens an editable request. File validation and practice runs save nothing. Retain zero quantities on the physical worksheet and omit them from positive receipt imports. Investigate unresolved zero counts with Stores before activation.

Approving an opening can start quantity enforcement for the product hotel-wide. Coordinate opening approvals and stock-source changes across all selling and supplying outlets during a controlled trading window. Complete reserved orders first. Recheck the source for each affected SKU before resuming sales. Changing shift counting alone does not populate a balance or change the stock source.
