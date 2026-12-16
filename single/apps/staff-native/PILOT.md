# HotelQR Native · Android pilot 4

This is an internal build of the standalone staff app. It uses the staff HTTPS API. The distributed APK points to the live hotel and contains no test login. Use a test property or an isolated build for test orders. Never collect actual payments as part of a smoke test.

## Pilot 4 checks

The updated native suite has 52 tests. Targeted backend checks cover mobile device policies, scoped payment paging and shared inbox reads using a disposable PostgreSQL instance. The Android emulator exercised the role-specific home screen, signed table QR scan, repeat item, compact mode, favourites, cash replay, large cashier inbox, kitchen filters and mark-all-read. Server push sends used a stand-in transport. Follow [Background notifications](BACKGROUND-NOTIFICATIONS.md) to enable and test device delivery.

Printer status reflects configuration and the latest request result. Confirm connectivity with actual paper. Read acknowledgements and larger cashier queues require the matching API and database migration.

## Coverage by phase

| Phase | Included in the pilot | Evidence and remaining checks |
| --- | --- | --- |
| 1 · Transaction correctness and permissions | Payment eligibility, cash-only splits, matching business day for cash expenses, explicit replacement allergen acknowledgement, request IDs for corrections and outlet-filtered navigation. | Native tests compare ten roles against shared page policy. Database tests cover tenant isolation, order flows and staff authorization. Repeat with assigned, revoked and mixed roles on staging. |
| 2 · Recovery and notifications | Encrypted drafts, cash replay, interrupted submissions, live updates with polling, local alert history, mark read and sound controls. | Android restored a draft after restart, queued cash in airplane mode and confirmed it on reconnect using the fixture. The menu requires an online session first. No remote push credentials are included. |
| 3 · Service and equipment | Till and correction recovery, bill totals, split tender, handover, folios, payment status, kitchen print, offline kitchen checks, delivery proof and route controls. | The Android driver sent a 384-dot raster to a local receiver. Verify real paper, drawers, USB permissions, Bluetooth pairing, gateway providers, card callbacks and PMS reconciliation before rollout. |
| 4 · Catalogue and locations | Product Studio, outlet assignments, bulk prices, grid and table views, gallery, translations, inventory movements, catalogue PDF, locations, menus and print options. | Test actual photos, overlapping edits, promotions, store counts and printed layouts on the target fleet. Verify costs and prices with a second authorized account. |
| 5 · Management and reporting | Operations directory, approval requests, scheduling, business days, expenses, suppliers, budgets, recurring costs, charts, report filters and saved views. | Accountant startup was fixed and retested on Android. Compare a full day close, reports, time zones, exports and reversals with the staff portal on a populated test property. |
| 6 · Access and language | Native invitation and reset forms, MCP review, session warning, browser-assisted passkeys and SSO, language picker and common interface translations. | The staff site and API from this branch must be released together for browser handoff. WebAuthn enrollment runs in the browser. Account and MCP links are pasted. Full translation coverage and Arabic layout review remain open. |
| 7 · Release | Local signing, APK checks, emulator upgrade and fallback procedure, local service validation. | Hotel signing, external crash monitoring, managed rollout, background push, physical equipment, iOS device testing and live acceptance remain open. |

## Earlier pilot baseline

- The native suite includes 27 tests. Staff web has 61 passing tests. The selected API suites have 506 passing unit tests and 117 passing integration tests using a disposable PostgreSQL database.
- The fixture uses synthetic accounts and a fixed menu. The Android emulator exercised the waiter, front desk, cashier, kitchen, bar, runner, manager, accountant, property administrator and owner entry screens. Accountant, runner and waiter outlet selectors showed only the assigned outlet despite a second outlet in the test response.
- Android and iOS JavaScript exports passed. The Android artifact uses the existing Gradle release shell with an updated Hermes bundle, signed locally. It supports arm64-v8a and x86_64. This pilot and its predecessor share Android version 1.0.0 and version code 1. Use the SHA-256 file to identify the build.
- The packaged app and the fixture use different entry points. No simulated operation was sent to the hotel. A successful fixture test does not certify live integrations or complete web parity.

## Pilot operation

1. Verify the SHA-256 file and run `./pilot-check.sh candidate.apk` with the Android SDK and Python 3 installed. For a clean, disposable emulator, set `ANDROID_SERIAL` and pass the previous same-signer APK as a second argument to rehearse install, upgrade, rollback and re-upgrade in English. This test assumes compatible version codes.
2. Use a hotel-owned signing identity for production and increment Android version codes. A future change of signer can require a fresh installation. Preserve the old installation until all pending operations have been reconciled.
3. Deploy compatible migrations, API, staff web and worker to staging. Configure the authorized payment gateway and device policies. Configure direct Firebase delivery as described in BACKGROUND-NOTIFICATIONS.md. Check lock, MFA, transfer rejection, staff logout, reassignment, denied tools and revoked device behavior.
4. Start with one supervised device per role. At shift handover, compare the till, kitchen, reports and portal order numbers. Check for pending orders, unresolved corrections, duplicate requests, missing alerts and print failures. Keep logs free of credentials, guest details and payment data.
5. Stop expansion if access leaks, a payment or order duplicates, totals differ, or recoverable work disappears. Keep devices online and signed in to the correct account and outlet until pending requests are reconciled. Collect order numbers and timestamps through the hotel's incident process. Return new work to the staff portal. Avoid clearing device storage. For a versioned production rollout, ship a corrected build with a higher code signed by the same key.
