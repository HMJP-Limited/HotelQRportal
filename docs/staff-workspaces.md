# Staff operational workspaces and QR Admin settings

The former Catalog & QR screen now redirects to Outlet Management. Each area has a dedicated URL and loads only its required data.

| Sidebar group    | Pages                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Management       | Outlet Management, Destinations, Dish Library, Outlet Menus, Restaurant setup, Print QR Cards |
| QR Admin → Settings | General Settings, Currency Settings, Allergen Policy, Data Retention, Kitchen Printing, Portal Appearance, QR Card Designs |
| QR Admin → Payment Settings | Payment Providers, FIRS eInvoicing, Room Charges & PMS |

Operational management pages require a property-admin or hotel-super-admin role. Settings, payment configuration, staff access and audit pages have moved to QR Admin and require the hotel super admin. Operational roles retain their service workspaces. API authorization remains authoritative.

Outlets, rooms/tables, dishes, translations and outlet prices use drawers. Changes stay in the form after rejected requests. Drawers trap focus, return focus to their trigger, and prompt before discarding edits. Confirmations protect destination, menu-item and promotion removals. Lists include search, and outlet/destination/dish lists include pagination. Property/outlet selection is remembered per staff identity for the browser session. Scope changes clear QR results and refresh scoped records.

Payment, PMS and printer screens edit only their own settings. Before writing the API's complete integration document, they reread the current values and preserve settings belonging to the other screens. API response metadata is excluded from writes. FIRS input is checked against the shared contract before submission; credentials remain vault references. These controls do not certify a provider connection or a live settlement.

Run `pnpm test:staff-workspaces` from `single/`. The suite exercises the built UI on desktop and mobile with intercepted fixture APIs: routes/groups, lazy data requests, rejected saves/retry, modal focus and confirmations, existing-record edits, integration preservation, FIRS validation, QR scope changes, access restrictions and automated WCAG checks. It creates no real accounts, destinations, payments or QR cards. CI runs the same suite after its build. Provider acceptance, physical printing and live hotel acceptance remain separate operational checks.

See [Staff access administration](staff-access-administration.md) for card issuance, corporate SSO, permissions and the complete portal ownership map.
