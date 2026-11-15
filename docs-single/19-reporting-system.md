# 19 Reporting System

> **Doc control** — Status: Reporting and SMTP/Resend/Brevo providers deployed 2026-11-15 · Owner: Hotel operations and Finance · Reviewed: 2026-11-15 · Variant: single-tenant per-hotel.

Build a Reports area in QR Admin that uses the same reporting definitions for on-demand downloads and scheduled delivery. Start with an owner management pack, operational performance, and finance reconciliation. Generate one versioned snapshot per report period, render its downloads, and distribute notifications that lead back to the authorized report.

## 0 Implemented reporting workspace

QR Admin now has **Reports → Report Library, Report Schedules, Report Recipients and Delivery History**. Email configuration is separate under **Notification Settings → Email Settings**. Eligible staff have **My Reports**, and both portal headers have a report notification inbox. The library uses focused search with expandable filters and saved views, responsive report cards and a keyboard-accessible preview drawer. Schedule search and scoped summary cards help owners review automated delivery. Legacy `/reports/channels` bookmarks open `/notifications/email`. All six local-calendar frequencies below are available, with three-occurrence previews, configurable closing grace, fiscal year, week start, outlet scope, retention and pause/resume. Schedules start paused by default; activation is an explicit owner action.

Seven report packs use the actual operational database. Each run freezes one canonical snapshot and produces PDF, XLSX and CSV; JSON and a ZIP bundle are also available. Individual dataset CSV downloads use that same snapshot. Files are AES-256-GCM encrypted before entering a dedicated private bucket. Downloads require current account, report-pack and outlet authorization and record an audit event. The original snapshot remains immutable when an owner creates a corrected revision.

Daily and smaller periods include bounded transaction detail. Periods longer than 93 days, or those matching more than 20,000 orders/35,000 order lines, use database aggregates. Every matching transaction contributes; reports explicitly explain aggregate mode and the absence of individual transaction rows. No sampled financial total is published. Export limits are 370 calendar days, 35,000 output rows and 30 MB per file; jobs fail explicitly if an exceptional scope exceeds these limits. Narrower reports provide transaction-level reconciliation. PDF cells may be abbreviated with an ellipsis; spreadsheet, CSV and canonical JSON preserve full values. The browser previews the first 30 rows of each dataset. Library filters can be saved per account/property in the current browser. Period comparisons retain separate currencies and use calendar-aligned prior periods; both windows are recomputed at the same snapshot cutoff, with an explicit zero-baseline percentage rule.

Owner accounts administer reports. Property administrators can receive operations, finance, payments and products packs; managers can receive operations and products. Staff need an explicit per-property recipient grant whose pack/outlets also fit their current role assignments. Property-wide data is denied to outlet-only recipients. Revocation, account suspension and role changes are enforced on each preview, download and delivery. Management, staff/access and system-reliability packs remain owner-only. There is no public download link or attachment containing financial data in notification email.

Email supports a selectable TLS SMTP connection (465, 587 or 2525), native Resend API, and native Brevo API. Other transactional providers can use compatible SMTP credentials. One provider is active per hotel. API keys are encrypted separately by provider and can be retained when switching; a different provider or sender requires a new received connection test. Native API requests use fixed HTTPS endpoints, bounded timeouts, stable idempotency keys and sanitized errors. Rate limits retry with provider backoff; an ambiguous network/server acknowledgement is held for explicit review. Provider acceptance is recorded separately from confirmed delivery. Connection settings are encrypted and redacted, and recipients must confirm address-bound codes. A connection must pass an owner-received test before it can be enabled. Email remains disabled until a verified sender and credentials are configured. SMTP **accepted** and **delivered** are distinct states. Resend events verify the raw body using Svix HMAC signatures and a five-minute timestamp window. Brevo events require a configured strong Bearer token over HTTPS. Receipt deduplication prevents repeated processing, and address fingerprints prevent stale bounces from suppressing a newly verified mailbox. Native event secrets are retained by provider, allowing authenticated callbacks for earlier deliveries after a provider switch. A generic signed event adapter remains available for SMTP. Bounce and complaint events suppress the affected recipient. Ambiguous SMTP acknowledgement requires an owner-confirmed retry because duplicate delivery cannot be excluded. In-app notification delivery does not depend on email setup. Report notification links preserve their destination through sign-in in either portal, including MFA and corporate SSO, and recheck current recipient permissions before displaying or downloading the report.

PostgreSQL rows are the durable generation/delivery outbox; BullMQ/Valkey is dispatch transport. A minute dispatcher recovers queued runs after Redis loss, handles leases, retries generation/delivery and removes expired files with repeatable cleanup. Downtime catch-up retains the latest three missed periods and records how many older periods were omitted. Paused schedules do not accumulate automatic deliveries. Corrections and explicit retries remain audited.

Remaining extensions from the original recommendations: consolidated multi-property packs, multilingual report fonts/templates, additional native email providers, optional messaging channels and additional ledger/settlement connectors. These are not represented as implemented metrics. Recorded stock is not inventory valuation, scheduled shifts are not attendance/payroll, and payment captures are not PSP settlements or accounting profit. High-volume financial packs remain Preliminary until reconciliation is reviewed.

### Deployment and operating checklist

1. Apply the additive `20261115110000_reporting_system` and `20261115110100_reporting_indexes`, and `20261115113000_report_email_providers` migrations using the advisory-lock migration runner before starting the new API.
2. Set `REPORT_S3_BUCKET` to a dedicated private bucket. The `REPORT_S3_*` endpoint/region/credential overrides are optional; otherwise existing S3 connection settings are reused. Keep `PII_ENCRYPTION_KEY` stable and backed up; changing it without re-encryption makes existing report objects, email credentials and provider event secrets unreadable. Keep the staff and QR Admin public origins on HTTPS.
3. In Reports → Report Recipients, run **Test private storage** and add the owner as a recipient. In Notification Settings → Email Settings, choose SMTP, Resend API or Brevo API and configure/test/confirm its verified sender. Configure SPF, DKIM and DMARC with the selected provider. For delivery receipts, configure the native provider webhook URL and secret shown in the editor (Resend signing secret or Brevo Bearer authentication); SMTP can use the generic signed adapter. Recipient verification is separate from channel verification.
4. Create and preview each desired schedule, then activate it with the intended pack, formats, outlets and eligible recipients. Email requires all recipients to be verified; in-app-only schedules can run before email is enabled.
5. Monitor Schedules for paused/error outcomes, Report Library for generation errors and Delivery History for failed, unknown, bounced or complained deliveries. A report can be Ready while one delivery has failed. Retry only the failed recipient/channel; unknown email retries require duplication acknowledgement.
6. A retention hold retains encrypted files for review but does not turn an expired download into a public or indefinite link. Release holds when the retention purpose ends. Cleanup failures are retried on subsequent minute ticks; report metadata and audit records remain.
7. Roll back API/edge images if a release check fails; the reporting migrations are additive and may remain. Preserve database, object storage and encryption key backups. Never remove the report bucket or ledger data as part of rollback.

The sections below retain the original reporting recommendations and roadmap for context. Where they describe future extensions, the implemented scope above takes precedence.

## 1 Original foundation and gaps (before implementation)

The repository already has whole-system overview and finance collectors, a finance summary CSV, shift/expense reporting, warehouse exports, BullMQ workers backed by Valkey, private object-storage integrations, audit history, and an annual financial archive. These are useful foundations, not a complete scheduled reporting product.

Guest notifications currently use Termii SMS and Web Push. Outbound webhooks have subscriptions, delivery records and URL protections. There is no general staff report inbox, transactional email adapter, report scheduler, versioned report library, or general report PDF/XLSX exporter. Queue registration alone does not establish a working report-delivery channel. The annual financial archive is a retention artifact; it is not the annual management report.

Relevant sources: `single/apps/api/src/superadmin/system-finance.ts`, `single/apps/superadmin/src/administration/system-finance.tsx`, `single/apps/api/src/finance/finance.service.ts`, `single/apps/api/src/warehouse/warehouse.service.ts`, `single/apps/api/src/workers/workers.module.ts`, `single/apps/api/src/notification/notification.service.ts`, `single/apps/api/src/webhook/webhook.service.ts`, and `single/apps/api/src/privacy/financial-archive.service.ts`.

## 2 Report catalogue

| Report pack              | Main contents                                                                                                                                                                                        | Intended audience                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Owner management summary | Order demand, completed service value, receipts by payment method, approved expenses, service performance, unresolved exceptions and period comparison                                               | Hotel owner; property administrator within assigned scope  |
| Service operations       | Order volumes and stages, preparation/delivery durations, SLA attainment, cancellations, delayed-order ageing, outlet comparisons and guest requests                                                 | Managers for assigned outlets; administrators              |
| Finance and cash         | Completed order value, captured payments, successful versus pending refunds, approved expenses, recorded COGS, budget variance, business-day cash movements, closeout differences and reconciliation | Authorized management/finance audiences                    |
| Payments and invoicing   | PSP settlements where available, payment/PMS reconciliation, outstanding room charges, FIRS acceptance/rejection/pending states and integration failures                                             | Owner and approved finance/integration audiences           |
| Products and stock       | Product/category/outlet sales, unavailable items, tracked balances and stock movements where recorded, recorded costs and data coverage                                                              | Property administrators; approved outlet managers          |
| Staff and access         | Assignments, shifts, invitations, suspensions, credential events and privileged changes                                                                                                              | Owner; scoped administrators only where explicitly granted |
| System reliability       | Printing backlog, invoice/payment/PMS failures, queue health and report-delivery incidents                                                                                                           | Owner and designated technical operators                   |

Every pack needs an explicit metric catalogue, authorized dimensions, available filters, source timestamps, definitions and data-quality checks. Assigned shifts must not be presented as attendance or payroll. Recorded stock and cost data must not be represented as complete inventory valuation or accounting profit.

## 3 Scheduling and period definitions

These are proposed defaults in the property's configured IANA timezone, initially Africa/Lagos where configured. Administrators can set delivery time, recipients, week start, fiscal-year start and a closeout grace period. Store the next occurrence in UTC after calculating calendar boundaries locally.

| Frequency  | Completed period               | Proposed delivery                       |
| ---------- | ------------------------------ | --------------------------------------- |
| Daily      | Previous local calendar day    | Daily at 07:00                          |
| Weekly     | Previous Monday through Sunday | Monday at 07:30                         |
| Monthly    | Previous calendar month        | Day 2 at 08:00                          |
| Quarterly  | Previous fiscal quarter        | Day 3 of the following quarter at 08:00 |
| Semiannual | Previous six-month fiscal half | Day 5 of the following half at 08:00    |
| Annual     | Previous fiscal year           | Day 10 of the new fiscal year at 08:00  |

Also support on-demand custom ranges and a clearly labelled current-period preview. A calendar month is not 30 days, a quarter is not 90 days, and a half-year is not 180 days. Use inclusive local start dates and an exclusive end instant to avoid overlaps. Test leap years, February, fiscal-year offsets, day-of-month clamping and daylight-saving transitions. Publish the next three delivery dates and the period each covers before a schedule is activated.

Calendar reports use event timestamps under a documented recognition rule. Cash closeout reports use business dates and include business days crossing midnight. Display both the calendar window and the relevant business-date scope. Reports spanning properties in different timezones must retain each property's local boundaries, rather than silently applying the owner's browser timezone.

Operational reports can arrive on time with explicit data-quality flags. Financial reports with open business days, unresolved settlements or late postings are **Preliminary**, not Final. Send a flagged preliminary pack after the configured grace period; generate a versioned final/corrected pack after closeout or authorized regeneration. Delays should never silently suppress a report or turn missing data into zero.

## 4 Reports pages

Add a top-level **Reports** group to QR Admin with these pages:

1. **Report Library** — latest scheduled and on-demand runs; search, report type, date range, property/outlet, currency, status and frequency filters; saved views; pagination; preview, details, download and authorized regeneration.
2. **Schedules** — frequency, report pack, next delivery, scope, timezone, recipients, channel health and last outcome. Create/edit in a drawer with period preview, format selection, recipient validation, a test using sample/redacted data, pause/resume and audit history.
3. **Delivery History** — generation status separate from channel delivery; recipient/channel, attempt count, provider acknowledgement, delivered/bounced/suppressed/unknown outcomes, sanitized failure details and safe retry of failed recipients.
4. **Delivery Channels** — transactional email sender, staff notification inbox, approved webhooks and later integrations. Connection/test status, verified recipients, sender identity, secret references and permitted report classifications.

A report row should display its title, covered period, timezone, scope, currency treatment, generated time, version, Preliminary/Final/Corrected status, quality warnings and available formats. Detail panels show period comparison, definitions, provenance, included/excluded records and delivery results. Keep large tables inside their own scroll region on phones; use visible labels, keyboard navigation, accessible charts and readable print layouts.

The staff portal can later gain a **My Reports** page for explicitly authorized operational reports. Granting a staff page alone must not grant financial, security or cross-outlet reporting. The current eight access groups are the starting point; add explicit reporting capabilities such as `reports.view`, `reports.generate`, `reports.schedule`, `reports.manage_channels` and `reports.security` before enabling staff distribution. External accountants require an explicitly approved, scoped recipient model rather than unrestricted public links.

## 5 Formats and consistent content

| Format | Recommended use                                                  | Requirements                                                                                                                  |
| ------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PDF    | Management packs, printed handover and signed-off period reports | Hotel branding, embedded fonts, page numbers, charts plus accessible tables, repeated headings, metadata and quality warnings |
| XLSX   | Finance review and operational analysis                          | Typed numbers/dates, separate Summary, Detail and Definitions sheets; no executable formulas from user-controlled values      |
| CSV    | Individual datasets and external imports                         | UTF-8, explicit columns/currency/timezone, correct quoting and formula-injection protections; one dataset per file            |
| JSON   | Integrations, provenance and replay                              | Versioned schema, exact monetary representation and stable identifiers; restricted scope                                      |
| ZIP    | A period pack or approved batch download                         | Manifest listing files, scope, versions and checksums; bounded file count and size                                            |

All formats for a report version must derive from the same stored canonical snapshot, so totals agree. Show “No activity” only after a successful query; show unavailable/incomplete states separately. PDF is a generated artifact, not a browser screenshot. The repository already uses `pdf-lib`; evaluate its pagination and Unicode/chart needs before selecting it for long reports. Add a maintained XLSX renderer behind a format adapter after dependency and licence review. Do not introduce a full browser renderer in the API request path.

Use explicit text cells for untrusted spreadsheet fields. CSV quoting alone does not address spreadsheet formula interpretation; review exported fields against [OWASP CSV Injection guidance](https://owasp.org/www-community/attacks/CSV_Injection). Preserve exact underlying values in the canonical snapshot and JSON while presenting spreadsheet-safe text in human exports.

## 6 Delivery channels

| Channel                          | Recommendation                                                                                      | Required work                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Email                            | First release; branded summary and authenticated download link, optional small approved attachments | Transactional API/SMTP adapter, verified sender/domain, SPF/DKIM/DMARC configuration, verified recipients, suppression/bounce handling, delivery callbacks and rate limits |
| In-app notifications             | First release alongside the report library                                                          | Staff inbox model, unread state, authorized report deep link, notification preferences and deduplicated events                                                             |
| Web Push                         | Follow-up notification channel, not document transport                                              | Staff-owned subscriptions, permission/expiry management and revocation; existing guest subscriptions must not be reused                                                    |
| Signed webhooks                  | Follow-up for approved connected systems                                                            | Versioned `report.ready` metadata, subscription/event scope, HMAC verification, replay protection, safe outbound URL handling, retries and authorization-aware retrieval   |
| SMS                              | Optional short availability/error notification                                                      | Separate staff recipient/consent model, cost limits and an approved secure portal link; do not send full financial or personal information                                 |
| WhatsApp, Slack, Microsoft Teams | Optional adapters after provider and hotel setup                                                    | Channel-specific app permissions, templates/consent where needed, verified destinations, policy controls and connection health                                             |

Only activate a channel when its adapter and configured connection pass a real setup test. Other integrations are future adapters, not existing capabilities. Start with one transactional email provider through an interface that allows replacement; choose the provider based on operator ownership, deliverability, deployment region, credentials, cost and support. Avoid operating an independent mail server solely for reporting.

Keep recipient-specific delivery records. Send separate messages to prevent exposing the recipient list. Provider acceptance is not proof of inbox delivery. Process provider callbacks idempotently; suppress hard bounces and complaints and show them in Delivery History. [Amazon SES's deliverability documentation](https://docs.aws.amazon.com/ses/latest/dg/send-email-concepts-deliverability.html) describes these distinct delivery states and suppression behavior; apply equivalent controls regardless of the selected provider.

## 7 Generation and delivery architecture

Use PostgreSQL as the schedule/run/delivery source of truth, BullMQ/Valkey for work execution, and a private object store for snapshots and files. Separate aggregation, rendering and delivery queues so a slow provider cannot block generation or service operations.

A due-schedule dispatcher claims rows with a lease, creates the run and a transactional outbox event, then advances `nextRunAt`. The outbox publisher enqueues generation. A generation worker validates scope, collects a bounded consistent snapshot, stores its canonical data and quality results, renders the requested formats, verifies checksums, and marks the run ready. Delivery workers then notify each approved recipient independently.

Use a database unique key on `(scheduleId, periodStart, periodEndExclusive, scopeHash, definitionVersion, revision)` and a separate recipient/channel/delivery key. Replaying a job must not recreate a completed version or resend successful deliveries. BullMQ's [idempotent job guidance](https://docs.bullmq.io/patterns/idempotent-jobs) supports this retry-safe design; database records remain necessary when completed queue jobs are removed. BullMQ [Job Schedulers](https://docs.bullmq.io/guide/job-schedulers) can supply dispatcher ticks, subject to the installed package version, but calendar calculation and missed-run recovery should remain application-owned.

Use exponential backoff with jitter, maximum attempts and a dead-letter/failed queue. Provider acknowledgement timeouts need an `unknown` state and reconciliation/idempotency support: exactly-once external email delivery cannot be guaranteed universally. After downtime, enumerate missed periods from PostgreSQL, enforce a bounded catch-up policy and notify owners about omitted runs. Reconcile stuck leases and runs after a worker crash. Pausing a schedule stops future generation and undelivered work; it does not erase historical reports.

Suggested records:

- **ReportDefinition** — code, schema/metric version, parameters, allowed formats, classification, required capability and quality rules.
- **ReportSchedule** — owner, authorized properties/outlets, frequency, local timezone, fiscal anchor, delivery time, formats, revision, state and next due instant.
- **ReportRecipient** — verified destination or internal user, approved scope/classification, channel, preferences and revocation state.
- **ReportRun** — definition/schedule revision, exact bounds, cutoff, source watermark, snapshot location, status, quality flags, totals, duration, version and superseded-run relationship.
- **ReportArtifact** — run, format, private object key, bytes, checksum, renderer version and expiry.
- **ReportDelivery** — run/recipient/channel, deduplication key, attempts, provider ID, acknowledgement/delivery state and sanitized last error.
- **ReportOutbox** — transactional publication state; report lifecycle events and download access are also recorded in the existing audit service.

Generate large reports in bounded batches; use a reporting replica/rollup tables when measured query cost warrants it. Use consistent transaction snapshots or a documented ingestion watermark rather than unrelated queries taken at different moments. Limits on range, row count, scope, concurrency and render memory are required before release. Heavy annual exports must not stall kitchen/order APIs.

## 8 Financial and data rules

Keep monetary arithmetic exact, using integer minor units/decimal values and decimal strings in JSON when values exceed safe JavaScript integer ranges. Never add unlike currencies. Default to separate currency sections; optional converted totals require an explicit reporting currency, rate source, effective timestamp and a frozen rate snapshot. Reporting conversion must not change settlement or catalogue prices.

Distinguish completed order value, actual captured payments, successful refunds, pending refunds, receivables, deposits, tax/service charges, approved expenses and recorded costs. Define the timestamp used for each metric and distinguish recording time from economic/event time. Cancellation, void and complimentary-order treatments must reconcile to source records. Cost coverage and expense approval status must be visible. Do not label an estimate as net profit or treat an integration backlog as settled revenue.

Exclude synthetic/test data by default. Include cancelled/voided records in the appropriate reconciliation appendix rather than silently dropping them. Show current-period versus previous-equivalent-period comparisons with explicit denominators; undefined percentage changes should show “Not comparable”. Financial summaries should link to reconciled underlying records within the recipient's scope.

Publication freezes the snapshot and its definitions. A backdated expense or late payment/refund changes a later corrected revision, not a previously sent PDF. Label corrected reports and record who regenerated them and why. Revisions should identify both the original period and the newer cutoff. Financial archives continue under the existing retention policy independently of operational report expiry.

## 9 Access, retention and operations

Recheck schedule ownership, recipient status, report capability and intersected property/outlet scope at generation, delivery and every download. Role expansion must not silently broaden an existing subscription; explicit schedule revision/approval is needed. Suspension or loss of scope blocks future sends and downloads. Disabling a channel revokes pending deliveries. Never include passwords, MFA material, raw payment credentials, or unnecessary guest/staff identifiers in a report.

Use authenticated portal download routes. Where object-store signed URLs are required, issue them only after authorization, with a short expiry and attachment disposition; keep them out of analytics/referrer logs. A raw presigned URL remains usable until expiry, so choose proxied downloads for reports requiring immediate revocation. External recipients need an explicit expiring, revocable access model and stronger verification for sensitive packs. Default to notification links instead of attachments because downloaded/email-attached copies cannot be revoked.

Apply a configurable report retention class, initially 90 days for routine operational artifacts and 12 months for management packs as product defaults subject to hotel policy. Financial source records and immutable archives follow their existing retention rules; report deletion must not erase them. Support legal holds and audit retention separately. Encrypt private objects, rotate channel secrets through secret references, cap attachment/batch size, and record download activity without logging report content.

Monitor scheduler lag, missed runs, generation/render latency, queue depth, artifact errors, stale/unfinalized periods, provider failures, suppression/bounce rates and disk/object-store growth. Alert an operator through an independent healthy channel when reporting delivery itself fails. Start with a single small-concurrency reporting worker per hotel; expand based on measured demand.

## 10 Delivery sequence and release criteria

| Stage | Deliverable                                                                                       | Completion criteria                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1     | Metric catalogue and on-demand Report Library; owner, operations and finance packs; PDF/CSV/XLSX  | Format totals agree; scoped authorization, exact currency handling, empty/incomplete states and responsive UI pass       |
| 2     | All six schedules; transactional email and in-app notifications; delivery history                 | Calendar boundaries, preview, pause/resume, bounced recipients, retry behavior, catch-up and permissions revocation pass |
| 3     | Signed webhooks and staff Web Push; optional staff My Reports                                     | Per-channel connection tests, scope controls, safe URLs and delivery reconciliation pass                                 |
| 4     | Additional packs, approved messaging channels, fiscal/consolidated analysis and optimized rollups | Source coverage, performance budgets and operator runbooks demonstrated                                                  |

Before production, test: leap-year/DST/fiscal boundaries; cross-property/outlet denial; multiple currencies and large amounts; cash days spanning midnight; synthetic data exclusion; late corrections; empty versus failed inputs; concurrent scheduler claims; crash/outbox recovery; duplicate provider callbacks; suspended recipients; signed-link expiry; CSV injection; non-Latin PDF fonts; large downloads and inaccessible object storage.

Initial targets: enqueue a due run within five minutes, produce a representative daily pack within two minutes after collection begins, and make delivery failures visible within ten minutes. These are engineering acceptance targets to benchmark with actual hotel data, not current service guarantees. Rehearse rollback with schedules paused, migrations reversible where safe, and previously generated files still available.

## 11 Decisions to confirm before implementation

Use the proposed defaults until the hotel chooses otherwise: Africa/Lagos per property where configured, Monday week start, January fiscal start, private authenticated links, PDF/XLSX/CSV, owner-only scheduling and email plus in-app notifications first. Confirm the sending domain/provider and credentials, recipient list, financial closeout/correction policy, retention classes, external-accountant access needs and the first additional integration before activating delivery.
