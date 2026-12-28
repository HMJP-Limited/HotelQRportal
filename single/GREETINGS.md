# HotelQR combined greetings release guide

The access update builds on fe60eff4. Apply the additional 20261228000600_staff_group_categories migration and release the API, QR Admin and Staff Portal together after approval. Keep the current delivery mode unchanged. The original setup steps below apply to fresh installations.

## Role and task management

- QR Admin → Access & Audit → Staff Access Groups shows the five organisational categories. Category order describes seniority. It grants no permissions. Existing custom groups start in Others with unrestricted primary role eligibility and keep existing members. Shift managers keep their existing role.
- An owner can restrict membership to one or more existing assignments. Membership does not assign a new role. Duplicate creates an unsaved copy without members. Built-in copies carry the primary role requirement and its delegable Greetings and shift defaults. Other fixed duties follow the actual role. Director and owner assignments are protected. Parent blocks apply only within their branch. Save with a reason and step-up verification.
- Staff Portal → Greetings & Celebrations → Page access → Individual access allows an owner to grant individual tasks. Review a person's combined access in My access or the owner access review. Hotel-level grants require hotel scope. Outlet assignments support overview and cards only for Greetings.
- The 17 duties and defaults are defined in packages/contracts/src/greeting-access.ts. Variable dates need calendar confirmation. Contact enrollment requires contacts and consent. Revisions create new drafts. Templates carry no audience list. Approvers need a delivered test and must differ from the author, except for hotel owners. Approval alone leaves a campaign approved and unscheduled. Scheduling also requires a separate permission. Annual creation, approval, scheduling and resumption require automation. Control allows emergency pause and cancellation. Settings permits connection review and receipt refresh. Credentials remain in QR Admin.
- If reverting this update, pause scheduled work and preserve audit data. Retain the additive columns. Review assignments to new roles and delegated tasks before switching to earlier binaries. Older clients cannot manage those duties. Keep public opt-outs reachable.

## Release sequence

1. Use an isolated database and Redis. Back up before applying the five additive Prisma migrations. Confirm the greeting tables, unique dispatch key and both greeting outcome triggers. Include apps/api/assets/greetings in the API image. Build the API, owner UI and guest site together. Review any newer release changes before merging.
2. Set GREETINGS_PROPERTY_ID to the intended hotel ID and GREETINGS_MODE to preview on all API replicas. An absent or invalid mode disables access. Set GREETINGS_WEBSITE to www.ternopildew.com and GREETINGS_TEST_EMAIL to the approved review inbox before creating drafts. Check the two PNG logos, property timezone and sender. The mode governs greetings only. Existing transactional mail and Brevo polling operate independently.
3. Sign in as the property's group_admin. Check Notification Settings → Greetings & Celebrations. Verify the live directory against HR. Staff must belong to the property directory. Check department or job title if a person is missing. Exclude test accounts. Capture permission before entering personal dates. Restrict personal dates to authorised staff with the celebration profile duty. Reminder lists appear in the owner dashboard.
4. With approval for a controlled integration test, connect the matching Brevo account in Email Settings using its secure tracking form. Never commit credentials. Verify the SMTP revision and a successful sync within 15 minutes. Switch only the isolated instance to test. Use a dedicated test queue, synthetic people and an approved test inbox. Check that the message renders, the returned message ID and recipient match, and the ledger changes from accepted to delivered. Review a receipt in Brevo independently. Stop on unknown results and reconcile manually.
5. Verify the full scheduled flow against a capture-only SMTP server and simulated receipts in staging before requesting production release. Confirm Redis ticks, one message per eligible address, no delivery after cancellation, masked CSV, rejections of unauthorized users and exclusion of opted-out staff.
6. Obtain explicit production approval. Roll out in preview first and recheck health. Test mode allows only a configured inbox. Only live permits approvals and dispatch. The owner can author and approve. Review each one-time list and each dynamic annual rule before approving it. All annual rules include future eligible opt-ins. A change to the channel revision, branding, reviewer or timezone requires a new draft and test.

## Guest and loyalty greetings

- Set GREETINGS_GUEST_ORIGIN to the public HTTPS guest site, or use the existing HTTPS GUEST_ORIGIN. For Ternopil Dew the guest site is https://order.ternopildew.com. Serve /greeting-preferences and /api/v1/greetings/ from this origin. Check both routes through the edge before authorizing campaigns.
- In Guests, record the permission source and date. For a loyalty audience, use an active member code from the same property. Membership, purchases and order notifications never enroll a guest. The email and evidence are encrypted. The operator must check the identity and address against the permission record.
- Select an audience in Compose. All opted-in guests includes eligible linked loyalty members. Guest campaigns are one-time only. Annual birthday and anniversary rules remain private staff features. Each audience change requires reviewing the message and recipients. Every new campaign requires a delivered test and authorised approval.
- Sample and test emails show a sample unsubscribe footer. Individual guest emails include a private link. Link fragments are sent to the API only when the recipient confirms. Withdrawal removes the contact details, keeps suppression hashes and audit references, and prevents re-enrollment with the same address. No automated resubscription. Ensure the unsubscribe page remains reachable for earlier messages even when sending is disabled.
- Use Share cards for a 2160 px PNG, 1080 px JPEG and editable caption. Share manually with the device share menu or download. WhatsApp and SMS dispatch are outside this release. Delivery reports cover HotelQR emails only. Use the campaign, message type and status filters before exporting a masked CSV.
- Check event tracking under Email Settings. The integration must match the saved SMTP relay. The separate Brevo sync action refreshes events. Customer campaigns require a live check with a consenting test recipient and a valid unsubscribe URL before wider use.

## Operations and rollback

- The worker checks every minute. A one-time campaign expires after one hour or at local midnight, whichever comes first. A missed recurring window is skipped. Review delivery outcomes independently of campaign completion. Do not automatically retry uncertain sends.
- Pause or cancel schedules first. In-flight messages can finish. Disable GREETINGS_MODE on every API worker and restart. Confirm no additional claims before reverting application images. Preserve additive tables and trigger for audit and reconciliation. Restore prior application images to revert shared Brevo handling. After guest mail goes live, preserve the opt-out endpoint and guest page or arrange an equivalent withdrawal route before reverting those components. Disconnect tracking separately only if explicitly approved.
- Limit access to historical dispatches. Review retention for user IDs, address hashes and outcomes separately from routine notification cleanup.

## Verification from single/

Use only a disposable PostgreSQL database whose name ends in _test. Deploy the migrations there and generate Prisma Client before running the API suites. Use an isolated test environment with external delivery disabled.

```sh
cd apps/api
pnpm exec vitest run src/greetings/greetings.spec.ts src/reports/{report-calendar,email-template,report-providers}.spec.ts src/notification/{notification-catalogue,notification-ledger,notification-transports,notification.service}.spec.ts --maxWorkers=2
pnpm exec vitest run --config vitest.integration.config.ts src/greetings/greetings.integration.spec.ts src/reports/brevo-tracking.integration.spec.ts src/notification/notification-centre.integration.spec.ts
pnpm exec tsc -p tsconfig.json
cd ../guest
pnpm exec next build
cd ../superadmin
pnpm exec tsc --noEmit
pnpm exec vite build
cd ../..
pnpm exec playwright test --config owner-auth.playwright.config.ts greetings.spec.ts
```
