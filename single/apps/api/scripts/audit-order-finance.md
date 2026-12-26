# RC48.83 finance verification

From the compiled API workspace use a read-only database connection and run

```sh
node scripts/audit-order-finance.mjs "$PROPERTY_ID" "$ORDER_NUMBER"
```

Omit the second argument for a property audit without an individual bill. Run once before a release and once afterwards. Store the JSON privately. It includes internal identifiers and financial details. Use the currency's minor units when comparing values. Sales can change between snapshots during service.

The check uses a single read-only, repeatable-read transaction. It checks the financial register for non-synthetic bills, reconstructs each split from the settlement service and compares totals, VAT, payments and balances. It also tests ledger entry structure and uniqueness of posting events. For up to 100 recent ended shift reports matching the current shift window and outlet, it recomputes every summary total against the latest saved report.

A nonzero exit means a check failed, the requested bill was missing or ambiguous, or the audit could not finish. Inspect the output and check for a shift refresh in progress before investigating a difference. No corrections are posted. For a previously allocated void, compare the linked amount and action count with the original approval. Never issue a second credit to repair attribution.

A zero exit does not certify launch readiness. Check the number of records covered, investigate outstanding customer balances and reconcile actual bank settlements, cash counts and physical inventory separately. Sales follow order attribution. Collections follow payment time and collector. A shift with no customer balance can therefore have collections different from sales.
