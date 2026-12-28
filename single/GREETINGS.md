# Staff greetings release guide

Release base RC48.112. This change is staged in source only. No release or live email is authorized by this guide.

## Release sequence

1. Use an isolated database and Redis. Back up before applying the three additive Prisma migrations. Confirm the greeting tables, unique dispatch key and greeting_outcome trigger. Include apps/api/assets/greetings in the API image. Build the API and owner UI together.
2. Set GREETINGS_PROPERTY_ID to the intended hotel ID and GREETINGS_MODE to preview on all API replicas. An absent or invalid mode disables access. Set GREETINGS_WEBSITE to www.ternopildew.com and GREETINGS_TEST_EMAIL to the approved review inbox before creating drafts. Check the two PNG logos, property timezone and sender. The mode governs greetings only. Existing transactional mail and Brevo polling operate independently.
3. Sign in as the property's group_admin. Check Notification Settings → Greetings & Celebrations. Verify the live directory against HR. Staff must belong to the property directory. Check department or job title if a person is missing. Exclude test accounts. Capture permission before entering personal dates. Limit access to authorized owners. Reminder lists appear in the owner dashboard.
4. With approval for a controlled integration test, connect the matching Brevo account in Email Settings using its secure tracking form. Never commit credentials. Verify the SMTP revision and a successful sync within 15 minutes. Switch only the isolated instance to test. Use a dedicated test queue, synthetic people and an approved test inbox. Check that the message renders, the returned message ID and recipient match, and the ledger changes from accepted to delivered. Review a receipt in Brevo independently. Stop on unknown results and reconcile manually.
5. Verify the full scheduled flow against a capture-only SMTP server and simulated receipts in staging before requesting production release. Confirm Redis ticks, one message per eligible address, no delivery after cancellation, masked CSV, rejections of unauthorized users and exclusion of opted-out staff.
6. Obtain explicit production approval. Roll out in preview first and recheck health. Test mode allows only a configured inbox. Only live permits approvals and dispatch. The owner can author and approve. Review each one-time list and each dynamic annual rule before approving it. All annual rules include future eligible opt-ins. A change to the channel revision, branding, reviewer or timezone requires a new draft and test.

## Operations and rollback

- The worker checks every minute. A one-time campaign expires after one hour or at local midnight, whichever comes first. A missed recurring window is skipped. Review delivery outcomes independently of campaign completion. Do not automatically retry uncertain sends.
- Pause or cancel schedules first. In-flight messages can finish. Disable GREETINGS_MODE on every API worker and restart. Confirm no additional claims before reverting application images. Preserve additive tables and trigger for audit and reconciliation. Restore prior application images to revert shared Brevo handling. Disconnect tracking separately only if explicitly approved.
- Limit access to historical dispatches. Review retention for user IDs, address hashes and outcomes separately from routine notification cleanup.

## Verification from single/

Use only a disposable PostgreSQL database whose name ends in _test. Deploy the migrations there and generate Prisma Client before running the API suites. Use an isolated test environment with external delivery disabled.

```sh
cd apps/api
pnpm exec vitest run src/greetings/greetings.spec.ts src/reports/{report-calendar,email-template,report-providers}.spec.ts src/notification/{notification-catalogue,notification-ledger,notification-transports,notification.service}.spec.ts --maxWorkers=2
pnpm exec vitest run --config vitest.integration.config.ts src/greetings/greetings.integration.spec.ts src/reports/brevo-tracking.integration.spec.ts src/notification/notification-centre.integration.spec.ts
pnpm exec tsc -p tsconfig.json
cd ../superadmin
pnpm exec tsc --noEmit
pnpm exec vite build
cd ../..
pnpm exec playwright test --config owner-auth.playwright.config.ts greetings.spec.ts
```
