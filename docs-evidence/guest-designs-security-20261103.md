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

## Live deployment

The user explicitly selected the live hotel. API, guest and edge were deployed on 3 November 2026 at approximately **13:11 UTC**, preserving PostgreSQL, Valkey, object storage, the tunnel, operational environment and the latest staff interface styling. All three services passed health checks. Every release migration was already applied; no live schema change or bootstrap was run.

The locally built images are `hotelqr/api:guest-designs-secure-20261103`, `hotelqr/guest:guest-designs-secure-20261103` and `hotelqr/edge:guest-designs-secure-20261103`. Combined-source snapshot: `7d46043` (archived privately with the release rather than pushed over unrelated repository work). The server release manifest records full image identities, container identities, timestamps, private rollback references and the source bundle. A fresh database dump and immutable prior-image tags were saved before the update. Normal Compose image selections are persisted in the deployment environment.

The authenticated owner settings page is [Customer ordering designs](https://qr-admin.ternopildew.ltd.ng/settings/guest-ordering). An ordinary signed hotel QR with `?next=designs` opens the customer gallery. Existing admin credentials and MFA remain required. Previews do not save configuration, but orders placed from the live gallery are real.

At verification, **Palm Court has three published items without photo URLs**. The other customer outlets have no active catalogue entries; some products require review. The provided customer test entry therefore uses the existing Palm Court QR. Photo areas show the documented placeholder until an administrator supplies a dish photo. Other outlets' items were not activated, repriced or approved as part of this deployment. Photo rendering and editing were exercised with actual image files in the isolated exact-image browser test.

These checks cover this release and its tested paths. They do not certify external payment settlement, tax-provider onboarding or the broader roadmap's external acceptance gates.
