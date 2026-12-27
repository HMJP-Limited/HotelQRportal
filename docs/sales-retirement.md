# Sales archive and data retirement

RC48.56 adds reversible, hotel-specific sales retirement. Deployment creates empty tables. No background job retires, restores or deletes sales.

## Preview in QR Admin

1. Open **Data Management → Archive Sales**. Check the hotel and time zone. The pre-opening shortcut for Ternopil Dew uses 23 December 2026 at 08:00 in Africa/Lagos until a different default is saved. It only loads a preview.
2. The start is inclusive and **Before** is exclusive. Selection uses the order placement time. Check late entries separately, especially breakfast deliveries entered after the cutoff. Filter by staff, outlet, state or reference. Narrow results over 1,000 orders before reviewing.
3. Compare gross values with the underlying payments and adjustments. Executive orders and inactive records are separately identified. Gross value is the original order face value. A balance remains outstanding when an unpaid order is archived. Archiving does not settle debt.
4. Resolve open dining checks and ongoing work before including those orders. Select eligible orders, remove exceptions and review the final count, value and order numbers. Leave the page here for a preview only.
5. For an approved retirement, enter a batch label and reason, acknowledge any flagged items, confirm and complete step-up verification. A hotel-wide super admin is required. If the selection has changed, refresh and review again.

## Review and recovery

- **Sales Archive** shows archived records and printable copies. Staff Web and POS provide read access under **Transaction Centre**. Archive Settings permits optional hotel-wide property administrator read access. Archive and restore actions remain in QR Admin.
- **Archive Batches** lists the creator, date, reason, original total, remaining count and review date. The review interval is advisory. A stored cutoff has no effect on live operations.
- Use **Review for restoration** or **Restore Transactions** to select an individual sale, several sales or the remaining batch. Confirm the reason and complete step-up verification. Check the affected reports after restoration.
- **Archive History** records settings changes and which orders moved. For hotel-wide super admins, **Include archived transactions** in Transaction Centre and God View reconciles active sales to history. Tax reporting retains the underlying records.

## Data controls

The database transaction locks the selected property and orders, checks the selection against its preview, saves a batch and per-order JSON snapshots, links the original orders to that batch and writes an audit event. Restoring clears the links and leaves the snapshots and history intact. Original IDs stay reserved. No payment, stock or tax reversal is posted. The snapshot is in the same database, so continue normal independent backups. Permanent deletion is a separate operation and cannot delete a retired order.
