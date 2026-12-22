# Staff operational workspaces and QR Admin settings

The former Catalog & QR screen now redirects to Outlet Management. Each area has a dedicated URL and loads only its required data.

| Sidebar group               | Pages                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Management                  | Outlet Management, Destinations, Dish Library, Outlet Menus, Restaurant setup, Print QR Cards                              |
| QR Admin → Settings         | General Settings, Currency Settings, Allergen Policy, Data Retention, Kitchen Printing, Portal Appearance, QR Card Designs |
| QR Admin → Payment Settings | Payment Providers, FIRS eInvoicing, Room Charges & PMS                                                                     |

Operational management pages require a property-admin or hotel-super-admin role. Settings, payment configuration, staff access and audit pages have moved to QR Admin and require the hotel super admin. Operational roles retain their service workspaces. API authorization remains authoritative.

Outlets, rooms/tables, dishes, translations and outlet prices use drawers. Changes stay in the form after rejected requests. Drawers trap focus, return focus to their trigger, and prompt before discarding edits. Confirmations protect destination, menu-item and promotion removals. Lists include search, and outlet/destination/dish lists include pagination. Property/outlet selection is remembered per staff identity for the browser session. Scope changes clear QR results and refresh scoped records.

Payment, PMS and printer screens edit only their own settings. Before writing the API's complete integration document, they reread the current values and preserve settings belonging to the other screens. API response metadata is excluded from writes. FIRS input is checked against the shared contract before submission; credentials remain vault references. These controls do not certify a provider connection or a live settlement.

Run `pnpm test:staff-workspaces` from `single/`. The suite exercises the built UI on desktop and mobile with intercepted fixture APIs: routes/groups, lazy data requests, rejected saves/retry, modal focus and confirmations, existing-record edits, integration preservation, FIRS validation, QR scope changes, access restrictions and automated WCAG checks. It creates no real accounts, destinations, payments or QR cards. CI runs the same suite after its build. Provider acceptance, physical printing and live hotel acceptance remain separate operational checks.

See [Staff access administration](staff-access-administration.md) for card issuance, corporate SSO, permissions and the complete portal ownership map.

## QR Admin navigation

The QR Admin sidebar stays fixed to the desktop viewport above 1000 px. The hotel identity, page search and account controls stay visible while the menu scrolls independently. Settings, Payment Settings and Access & Audit use collapsible groups with saved browser preferences; a deep link expands its group and reveals the current page. Search accepts page names and common terms such as “Okta”, “theme” and “tax”. Ctrl/Cmd+K focuses search and opens the drawer when needed.

The sidebar uses a logo-only header. The sticky page header carries hotel context and breadcrumbs, with an account dropdown, recent audit activity and refresh controls. For a single property it displays the hotel name; owners with multiple properties retain the guarded property selector. Recent activity comes from the existing audit feed and is filtered to the selected property. Refresh reloads active page queries, respects unsaved-form guards, and reports pending/failure/retry status. Compact page headings leave more room for daily work.

At 1000 px and below, the same navigation opens in a modal drawer. It locks background scrolling, keeps keyboard focus inside, and restores focus on Escape, close or backdrop dismissal. Native page links support new tabs and browser history, and normal navigation respects unsaved-form guards. Account security, sign-out and the staff portal link remain available in the pinned footer.

Verification: `pnpm exec playwright test --config owner-auth.playwright.config.ts sidebar.spec.ts header.spec.ts` covers search, history, group persistence, deep links, viewport changes from 320 to 1920 px, short landscape screens, keyboard/focus behavior, accessibility, unsaved navigation and sign-out. Browser fixtures supply test identities and API responses without modifying production data.

## Persistent staff navigation and header

The staff sidebar stays fixed on desktop, with an independently scrolling navigation area and a reachable account-security/language footer. At 900 px and below, navigation opens in a modal drawer with a focus trap, Escape dismissal, and focus restoration. The fixed header keeps the hotel/page context, profile, notifications, page search, refresh and device-connectivity controls available while the page scrolls. It follows property/outlet changes on the overview, management, kitchen, runner, manager and finance pages.

The profile dropdown shows the signed-in name, email and role, links to personal account security, offers QR Admin to hotel owners, and revokes the session on sign-out. Page search supports Ctrl/Cmd+K and lists only pages available to the current role. Both dashboard themes and right-to-left layouts use the same navigation behavior.

Notifications show current operational alerts from existing authorised service APIs: orders waiting for acceptance, orders needing attention, ready deliveries and paused outlets. Manager/property-wide staff share the property live-board query; operational staff use their allowed outlet queues. Alerts refresh every 30 seconds and when the window regains focus. Notification links carry the outlet into the relevant work board. Read markers are stored per staff member and property in the current browser; marking an alert read does not resolve an order or change service status. Loading, offline and refresh-failure states remain visible, and a failed feed does not report an empty inbox.

Verification: `pnpm --filter @hotelqr/staff build`, staff alert/refresh unit tests, `pnpm exec playwright test --config staff-shell.playwright.config.ts`, and the existing staff-workspace browser suite. Set `STAFF_SHELL_ORIGIN` to test a separately served release build. The shell suite covers seven viewport sizes, both dashboard themes, keyboard access, role restrictions, notification read persistence, outage recovery, sign-out, outlet-aware navigation and RTL positioning.

The persistent shell was deployed on 3 November 2026. Live desktop and 320 px checks passed for both dashboard themes; HTML/script/style integrity and protected service API responses were verified. The deployed QR Admin and Caddy configuration checksums were preserved, and the API container was unchanged.

## Manage an order

Open **Operations → All orders**, expand a bill and select **Manage order**. This opens the transaction panel for the selected outlet and full order number. From **Overview → Transactions**, select an outlet and enter the full number yourself. Use **Adjustment** to request a cancellation, full or partial void, refund or complimentary order. Transaction privileges and the bill's payment history determine which actions can proceed.

### Permanent deletion

Only a hotel Super Admin with a property-wide or group-wide assignment can use **Delete order**. Review the bill, enter a reason and retype the full order number. A paid bill requires separate acknowledgement that no refund is issued. Confirm permanent deletion and complete the identity check. If the bill or its payments change, refresh and confirm the new details.

Deletion removes the operational order, item lines, local receipts, payment records, prep tickets and pending requests. It changes sales and till totals. Reconcile real funds separately. It releases reserved stock and leaves consumed stock deducted. A shared table check stays open while other orders remain. Previously distributed receipts and exported reports remain outside the system.

The audit history retains the actor, timestamp, reason, order reference, totals and payment history. Deleted numbers and manual payment references cannot be reassigned. The panel explains when linked records prevent deletion, including fiscal invoices, ledger entries, room charges, loyalty, owner orders, breakfast, matched settlements and unresolved payment activity.
