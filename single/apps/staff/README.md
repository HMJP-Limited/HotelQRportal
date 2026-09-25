# Staff web

React 19 / Vite 5 / TanStack Router and Query SPA with custom CSS. This is not a Laravel/Filament administration application. Primary screens: login, dashboard, catalog/QR, kitchen, runner, manager, privacy and audit; SSO callback is transitional.

![Kitchen workspace](../../../docs/images/screenshots/staff-kds.png)

From `single/`: `pnpm --filter @hotelqr/staff build`, then use the project Compose stack. The internal origin is `http://hotelqrportal-staff:3002` and authentication opens directly at `/login`. `API_URL` controls REST/Socket.IO proxies in dev and preview. Default deployment serves the built SPA through Caddy.

Use real MFA and scoped operational roles. A group administrator is not an automatic kitchen/runner permission bypass. Do not remove guards to fix a 403.

[Setup](../../../docs/getting-started.md) · [Walkthrough](../../../docs/service-walkthroughs.md) · [All features/progress](../../../README.md) · [Evidence](../../../docs/testing-and-evidence.md)
