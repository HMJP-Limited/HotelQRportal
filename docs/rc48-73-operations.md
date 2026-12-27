# RC48.73 operations

## Staff workspaces

Accounts, Stores and Director oversight have the same navigation controls on the Staff Portal and desktop. Use Workspace theme to choose Accounts blue or Stores teal. This preference follows the signed-in employee. It leaves role assignments, reporting scope and the terminal's desktop header layout unchanged.

In QR Admin, open Staff Management and select Roles & scope. Assign Stock Keeper to the property or specific outlets. The base role covers stock work such as intake, counting and transfers. Keep purchasing, approval and payment privileges separate. Use Additional responsibilities to grant individual tasks within an assignment. Verify the intended scope with My access and sign in again after a permission change.

## Outlet stock

1. Open Outlet stock settings in QR Admin or Shift counts & balances in Staff. Enable only the outlets ready for counting.
2. A manager or accountant can enter verified opening balances and add, reduce or set local quantities with a reason. Continue using Stores documents for shared supply locations, controlled lots and operations subject to approval.
3. Cashiers and stock keepers can record physical counts on their own shifts. Grant stock.count to individual bartenders who need this task. Use stock.adjust separately for supervisors authorised to update balances.
4. Submit opening and closing counts once per shift and outlet. Closing remains available for an hour after shift end. Review discrepancies in History. A count preserves the expected and observed quantities and leaves on-hand stock untouched.

Enabling counts does not enable automatic sales deductions on products without stock tracking. Confirm supply locations and stock levels before enabling sales tracking through the catalogue.

## Breakfast

Use Bulk register for attendance and the existing room controls for single entries. For extra services after breakfast has been served, choose Bulk extras on the register or receipt page. Enter room numbers separated by commas or spaces, or tick served rooms for the selected date. Include leading zeroes. Enter the requested quantities per room and check each bill type. Only mark payment verified after confirming receipt. Review the totals and confirm once. The batch saves together with one new bill per room. The previous service details and bills remain intact. If a room or price changes, refresh and review before submitting again.

## Credential vault

Only a hotel-wide Super Admin can use Credentials in QR Admin or Staff. Use a non-sensitive label and category. Login, secret and notes are encrypted. The directory and access log exclude those fields. Changes and reveals require additional verification. A revealed value hides after 45 seconds or when the window loses focus.

The vault stores copies. Rotate credentials at their originating services separately. Retain the server MFA_ENCRYPTION_KEY securely outside the database. Restoring the database alone cannot recover vault contents. Plan migration of encrypted data before rotating this root key.
