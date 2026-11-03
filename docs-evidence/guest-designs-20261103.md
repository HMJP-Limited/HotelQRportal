# Guest ordering designs — local validation, 3 November 2026

Source implementation: [`7f594112a41d3deb37e95ca7360f8171abab0a37`](https://github.com/HMJP-Limited/HotelQRportal/commit/7f594112a41d3deb37e95ca7360f8171abab0a37). Screenshots were captured from the candidate subsequently committed as that revision; the subsequent evidence commit changes documentation and images only. [Configuration guide and gallery](../docs/guest-ordering-designs.md) · [Image hashes and capture provenance](guest-designs-20261103.json).

The checks used Node 22.19.0, pnpm 9.12.0, the frozen lockfile, an isolated migrated PostgreSQL 17 database, Valkey 8 and synthetic hotel data. The guest application used its production build. Authentication used real password and TOTP flows in the explicitly scoped local fixture. No application session was injected, no real hotel was modified, and no external payment provider was used.

| Check | Result |
|---|---|
| Frozen dependency installation | Passed, including installation after the Next.js patch |
| Production builds | Contracts, API, guest, staff and Hotel Super Admin passed |
| TypeScript and ESLint | All five affected workspaces passed |
| Unit tests | 142 passed: API 89, contracts 40, guest 7, staff 4, owner 2; guest tests passed again after the framework patch |
| API integration tests | All 28 files / 98 tests passed against migrated PostgreSQL |
| Browser regression | Five Playwright tests passed on the patched guest build |
| Ten-design ordering | Each preset saved through admin UI, then a real guest order with photo, notes, quantity update, matching API totals, live Socket.IO connection, tracker and receipt |
| Additional browser coverage | Outlet override/inheritance, compact spacing, service/search/basket controls, 320px layout, Arabic RTL, failed photo fallback, foreign-property and spoofed-query denial, strict allergen setting validation, owner editor persistence/photo clearing, existing QR/filter/language and cash/PDF receipt journeys |
| Automated accessibility | No tagged WCAG A/AA violations in the ten mobile menus or guest/login smoke journey; this is not accessibility certification |
| Formatting, OpenAPI generation, SRI test, SRS evidence audit, production-license policy | Passed |
| Documentation generation and diff checks | Passed |
| Production dependency audit | **Failing release gate:** 59 findings remain, including 24 high and 1 critical |

The browser command was:

```sh
pnpm exec playwright test e2e/guest-designs.spec.ts e2e/m1-flow.spec.ts e2e/accessibility.spec.ts \
  --project=mobile-chromium \
  --grep 'all ten|Hotel Super Admin|M-1 guest|M-2 guest|guest menu and staff login'
```

`E2E_OWNER_BASE_URL`, `E2E_GUEST_ARABIC=true`, `E2E_REALTIME_REQUIRED=true` and `E2E_DESIGN_SCREENSHOTS` enabled the optional owner, Arabic, live-connection and capture checks. Existing named-host/database safeguards in the fixture helpers remained enabled. The owner application honors `API_URL` for its local proxy.

The initial production audit reported 64 findings, including 26 high and 2 critical. The customer app was upgraded from Next.js 15.5.25 to 15.5.28, the first patched version listed in [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw). The resulting audit reports 59 findings, including the existing critical `shell-quote` advisory and other dependency findings outside this presentation change. The audit was not suppressed or weakened. Production release remains blocked until the required dependency, provider and operational gates are satisfied.

Raw API logs and authentication traces are intentionally excluded because they can contain credentials or session data. Committed images contain only synthetic fixture data. No production deployment, external settlement, mobile device acceptance or provider certification is claimed.
