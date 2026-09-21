# Testing, screenshots and evidence

[Overview](../README.md) · [Status](../IMPLEMENTATION-STATUS.md)

## Three different evidence levels

Source implementation describes code that exists. The SRS register describes historical local tests/configuration, missing implementation, external acceptance or scope exclusions. Fresh automated runs prove only their stated checks against their recorded revision. None automatically means production-ready.

From `single/`, install the frozen lockfile and run `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm sri:test`, `pnpm openapi` and `pnpm srs:audit`. `pnpm test:integration` needs a disposable migrated PostgreSQL database. Browser tests also need API, guest, staff, Valkey, seeded menu and bootstrap credentials as shown in CI.

The initial documentation run built all five workspaces and passed **79 unit tests** (API 67, contracts 6, guest 2, staff 4). Mobile reported no unit test files; do not count that as native coverage. Read subsequent workflow jobs at their own revisions rather than applying these counts to every future commit.

## Authentication fixtures

The MFA encryption test flips decoded authenticated bytes rather than replacing a base64 character that could remain unchanged or decode identically. Production encryption is unchanged.

`single/e2e/support/staff-auth.ts` uses the real password and TOTP interfaces. It refuses production mode, non-loopback application/database hosts and unrelated database names. It prepares a scoped manager role only for the explicit performance fixture, then enrolls or decrypts that disposable user's existing authenticator to calculate a challenge. It does not inject an application session or widen production permissions.

## Reproduce screenshots

The `Documentation evidence` workflow builds every workspace, tests local integrity, migrates/seeds disposable PostgreSQL/Valkey data and runs `single/docs-capture/portal.spec.ts`. It contacts no live payment/notification provider. Follow [setup](getting-started.md), export the fixture environment and signed `E2E_MENU_URL`, then from `single/`:

```bash
export HOTELQR_DOCS_FIXTURES=1
node docs-capture/export-mobile-preview.cjs
# Start the three applications, plus this preview in another terminal:
node docs-capture/preview-server.mjs
pnpm exec playwright test --config docs-capture/playwright.config.ts
```

The Expo web export temporarily aliases SecureStore to volatile memory; native code is unchanged. The preview server visibly labels every native-app capture as a web preview, not device evidence. Browser video/traces are disabled; password/enrollment elements are masked. The manifest records SHA-256, route, viewport, capture time, source revision and workflow URL.

KDS and runner captures assert successful data responses and real ticket progression, not just headings. Review the pixels as well as test results. Private diagnostics can contain fixture credentials; do not commit raw logs or publish them as product evidence.

## Maintain documentation

README sections GALLERY, FEATURES, SRS_COUNTS and SRS are generated. Review new product IDs explicitly; do not give new features a completed status by default. Update SRS evidence only with justified supporting records.

```bash
# Repository root
python3 scripts/docs/generate.py
python3 scripts/docs/generate.py --check
```

The generator checks exact feature IDs, complete SRS coverage, evidence paths, screenshot hashes and maintained local links. It also writes machine-readable progress and a controller-derived API route inventory; endpoint names alone do not prove authorization.

`pnpm srs:release` intentionally fails while required/P0 implementation or external acceptance gates remain. Screenshot success never overrides that gate. Documentation publication must import only successful, reviewed captures from this repository and commit an explicit allowlist, not environment files, logs, dependencies or build exports.
