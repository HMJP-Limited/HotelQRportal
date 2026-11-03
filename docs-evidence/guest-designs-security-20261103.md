# Guest designs — security and live release, 3 November 2026

This follow-up supersedes the dependency-audit blocker in the initial design report. It retains all ten ordering presets, real menu photographs, hotel defaults, outlet overrides, audited settings and commerce safeguards.

## Security changes

- Updated vulnerable direct/transitive dependencies with explicit patched versions and a committed frozen lockfile. Full and production pnpm audits report zero findings across every severity; no advisory was ignored.
- Migrated shared validation to Zod 4, initialized OpenAPI extensions before schema construction, retained optional language/currency maps and nested create defaults, and explicitly preserved PATCH omission semantics. Updating a photograph cannot reset allergens, stock or modifiers omitted from the request.
- Retained bounded request validation and capped client-facing validation details.
- Replaced the unused vulnerable dependency toolchain and replaced Expo config's unmaintained merge implementation with the maintained prototype-safe implementation. A committed patch adapts the factory API, and regression tests exercise prototype keys, nested merges and array concatenation.
- Patched the edge firewall and Go runtime dependencies while retaining Coraza, rate limiting, the existing Caddy rules, authentication, MFA and authorization.

## Validation completed

| Check                                     | Evidence                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Full dependency audit                     | Zero findings                                                                          |
| Production dependency audit               | Zero findings                                                                          |
| Frozen installation and production builds | All nine repository build tasks passed; seven combined live release build tasks passed |
| Contract regression                       | 25 source tests passed, including omitted-field PATCH semantics                        |
| Merge compatibility/security              | 3 tests passed                                                                         |
| API integration, repository branch        | 28 files / 98 tests passed                                                             |
| API integration, combined live source     | 34 files / 159 tests passed against the explicitly isolated access-test database       |
| License policy                            | Passed with the existing policy                                                        |

The previous initial contract test count included generated duplicate spec files. Production contract builds now exclude specs; the current source test count is reported above.

The live candidate combines this PR with the hotel's already deployed catalog, staff-access, QR artwork and staff interface changes. It is not a replacement of the hotel with the older GitHub main snapshot. Private database backups, runtime environment files and raw authentication traces are excluded from Git. No payment-provider certification is claimed by these local cash-order tests.
