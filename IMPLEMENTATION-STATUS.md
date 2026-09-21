# Implementation status — reviewed 21 September 2026

Evidence-qualified handoff, **not a production-readiness certificate**. The [README](README.md) lists all 106 defined product features and all 166 SRS requirements. Earlier status prose remains available in Git history and must not override this review.

## Established implementation

Four applications exist: guest, staff, API and native rewards, plus shared contracts. Default Compose splits API/guest/edge; realtime and workers run within API. Staff is a compiled SPA served by edge. CI/release workflows and a remote already exist; older claims that these were missing are stale.

TOTP enrollment/challenge, encrypted authenticator secrets, fresh finance step-up and the audit viewer already exist. This pass corrects a nondeterministic encryption-tamper test, adds a real-MFA local fixture helper and makes staff API/Socket.IO proxies environment-aware. Production authentication/role guards are not weakened.

The [capture manifest](docs-evidence/screenshot-manifest.json) records exact revision, workflow, route and image checksums. Rewards images are labelled React Native web previews, not Android/iOS acceptance. API images are real JSON responses; headless components have configuration/test evidence instead of invented dashboards.

## Historical SRS register

Assessed **5 September 2026**: **141 verified_local, 10 implementation_gap, 12 pending_external, 3 not_applicable; total 166**. These records are not silently relabelled as fresh or production-verified. The 106 broader catalogue features are a separate review, not a percentage to combine with these totals.

| Requirement | Open implementation |
|---|---|
| `NFR-DESIGN-002` | Strict ORM tenant middleware/RLS; scoped route guards alone do not meet the design requirement |
| `FR-AC-009` | Complete per-property PMS/PSP/printer administration |
| `FR-FE-010` | Property-level vaulted FIRS credentials/configuration lifecycle |
| `FR-FE-011` | Complete disabled-FIRS administration/status visibility |
| `FR-PA-003` | Authorize first and defer capture to the required delivery state |
| `FR-KT-008` | Thermal/ESC-POS/CloudPRNT integration, retries and physical fallback |
| `NFR-COMP-002` | Per-property allergen-standard configuration |
| `NFR-COMP-006` | Property/record-class retention and financial archive policy |
| `NFR-MAINT-003` | Correlation across HTTP, Socket.IO, jobs and providers |
| `NFR-L10N-004` | RTL implementation/acceptance |

Read exact acceptance wording in the [SRS](docs-single/12-srs.md) and [register](docs-evidence/srs-evidence.json).

## Additional findings

Catalogue gaps include optional remember-me, complete category/search/quick-scroll navigation, full park/recall, multi-folio split parity, invitation/SAML/provider administration and printer hardware. Curated cross-sell is not a pairing engine; ranked delivery stops are not traffic-aware optimisation; concierge/spa requests are not a booking engine.

Legacy `single/docker-compose.dev.yml` references the retired `hotelqrportal` service; the [native setup](docs/getting-started.md) avoids that broken assumption. `/health/ready` is fixed rather than dependency-aware. Reviewed fixture logs contained request authorization headers; add production-safe sensitive-field redaction and regression tests before deployment. Do not commit raw diagnostic logs.

Native device installation, signing/distribution, platform SecureStore and push acceptance remain unproven by export/web preview.

## CI and external acceptance

Pre-update CI run **35576985951** passed database integration, infrastructure and licence jobs but failed unit/browser/security jobs. The tamper test was unreliable, and password-only staff tests omitted required MFA. CodeQL reached upload but reported code scanning disabled for this private repository, preventing downstream scanning. This is not a clean security result or permission to skip SAST.

Documentation run **35581333129** built all five workspaces and passed **79 unit tests**, integrity checks and SRS metadata validation. Its first capture attempt was incomplete; use the manifest's later successful run for published images. A screenshot run does not establish all CI checks passing. Mobile has no unit test files and is not counted as native coverage.

Provider certification/live payments, SMS/push, PMS/FIRS, identity and storage need separate acceptance. Infrastructure availability/residency, restore/PITR, recovery objectives, load/4G, human translations, assistive technology and independent security assessment also remain external. No live provider transaction or production deployment was performed.

## Next delivery order

Restore every required CI/security gate; repair development Compose, readiness and logging; close required/P0 SRS implementation gaps; complete broader partial features; obtain provider/infrastructure/device/security acceptance; then evaluate the actual release gate and a controlled hotel pilot. Documentation does not silently complete unfinished functionality.
