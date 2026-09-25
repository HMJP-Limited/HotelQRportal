# Guest web

Next.js 15 / React 19 SSR application for signed QR entry, contextual menus, item configuration, cart, checkout, order tracking, receipts and service requests. Offline menu browsing is read-only; private checkout/order/API responses must not be cached.

![Mobile menu](../../../docs/images/screenshots/guest-menu-mobile.png)

From `single/`: `pnpm --filter @hotelqr/guest build`, then `pnpm --filter @hotelqr/guest start` (port 3000). Export `API_URL` and the documented environment. Open a signed seeded QR URL, not a bare `/menu` without a session.

[Setup](../../../docs/getting-started.md) · [Walkthrough](../../../docs/service-walkthroughs.md) · [All features/progress](../../../README.md) · [Evidence](../../../docs/testing-and-evidence.md)

Cash fixture screenshots are not PSP settlement/FIRS certification or production acceptance.
