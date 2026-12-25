# Paystack Testing & Compliance

In QR Admin, select the hotel before opening this menu. The API restricts it to a group administrator in scope. Changes, including tests, require MFA. The four pages share one property’s data.

## Hold and approval

The migration puts existing hotel DVA generation profiles on hold. Direct collections, DVA generation, auto-expansion, new Paystack checkout and new approval decisions are blocked for the pilot. Existing accounts may still receive money. Keep the original webhook active and continue to reconcile unexpected credits in Unmatched credits. The hold does not cancel past charges or outstanding instructions. Manual POS and cash retain the hotel’s existing settings.

Only record completed checks. Keep the Paystack case number in the approval record and store identification documents outside QR Admin. The checklist records a human decision. It cannot determine whether a regulator or provider has approved the business or the proposed rotation of dedicated accounts between orders.

Saving the checklist leaves the hold in place. After documented approval, an administrator must complete all four items, enter a reference of at least eight characters, type RELEASE and confirm with MFA. Releasing permits generation and any configured hosted checkout. Direct transfer and automatic expansion still need separate settings. Apply hold immediately to stop new activity if anything is wrong. Reapplying a hold switches off direct collections, deposits and expansion.

## Testing without funds

1. In Transfer simulator, select all five scenarios. Confirm that an exact amount matches, short and excess payments require review, late payments are flagged and duplicate deliveries leave one row. Replay a row and check that its delivery count increases.
2. In Test accounts, enter the Paystack test secret and, for signed endpoints, the test webhook secret. Set the displayed test URL in the **test** dashboard. Keep the live webhook unchanged. Check the connection and send a test event. Refresh to check the last signed delivery.
3. Create one to five Test Bank accounts per batch. Use [Paystack’s test transfer instructions](https://paystack.com/docs/payments/dedicated-virtual-accounts/) with the displayed test account and expected amount within 30 minutes. Never transfer real funds. For an uncertain batch, review the request in the test dashboard before retrying.
4. Confirm the signed delivery in Transfer simulator. The server verifies the transaction against the test API and checks the domain, customer and receiving account. For a missed transfer enter the test reference. A replay verifies an existing reference again. No lab entry writes a payment, real credit, customer wallet, split or order.
5. Replacing or removing test credentials disconnects the previous test pool. Its transfer history remains separate from live records. Previous key generations cannot be replayed.

## Live inventory and account changes

Sync inventory reads Paystack and compares the results with the local pool. It can suspend missing, changed or unverified accounts locally. It does not issue or activate accounts. Use Review to record the name returned independently by the bank. Confirm only hotel-owned accounts. The API checks the entered name against a fresh provider lookup. Import verified accounts separately. Accounts provisioned before verification stay suspended.

To retire an imported account, suspend it in Account pool. Complete the cooldown, reconcile open payments and exceptions, and remove split bindings. Select up to ten accounts, check all IDs and last four digits, enter the reason and type RETIRE. This invokes [Paystack deactivation](https://paystack.com/docs/api/dedicated-virtual-account/#deactivate). Treat the action as irreversible. If confirmation is uncertain, leave the account frozen, check Paystack and sync again. Do not resubmit the retirement. Continue monitoring late credits.

For replacement, verify and import a separate active account, then open the retired account and link its replacement. Original references, allocations and transactions stay on the original record. The link does not change the name or reroute a transfer sent to an old account.
