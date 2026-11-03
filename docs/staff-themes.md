# Staff portal themes

The staff portal provides nine dashboard designs in three directions, plus the original two themes for existing installations. Slate Operations remains the default until a super admin saves a different choice.

| Direction          | Designs                                         | Navigation and order views                                               |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------------------------ |
| Refined Operations | Command Desk, Service Workspace, Minimal Ledger | Full sidebar/register, icon rail/service board, compact sidebar/register |
| Warm Hospitality   | Courtyard, Concierge, Heritage Desk             | Forest sidebar/cards, ivory sidebar/register, forest icon rail/register  |
| Modern Graphite    | Night Shift, Dispatch, Focus Console            | Full sidebar/register, icon rail/service board, compact sidebar/register |
| Original themes    | Slate Operations, Graphite Night                | Refreshed light register and original dark order cards                   |

The nine identifiers are `command_desk`, `service_workspace`, `minimal_ledger`, `courtyard`, `concierge`, `heritage_desk`, `night_shift`, `dispatch`, and `focus_console`. The original identifiers `slate_operations` and `graphite_night` remain valid.

Hotel super admins select and save the active theme in:

- QR Admin → Settings → Portal Appearance. The old staff settings URL displays the new portal location.

The setting applies to all properties in the super admin's hotel scope. It is stored in the database, not as a personal browser preference. Existing staff sessions refresh it every 30 seconds while visible and on window focus. A per-user browser cache prevents unnecessary flashes and retains the last successful theme if the settings service becomes unavailable. The page reports refresh failures and allows retrying. New staff sessions obtain the setting from the API.

Selecting an option does not activate it until Save succeeds. Failed saves retain the selection. General staff and property administrators may read the theme but cannot change it. Authenticated `GET /api/v1/staff/appearance` returns the saved theme. `PUT` requires a property-wide `group_admin` assignment, accepts only the eleven supported identifiers, and atomically records `staff_portal.theme_changed` audit events with the change. Other hotels and ordinary role assignments are excluded from the write scope. Newly created properties inherit their group's theme.

All themes cover the staff application shell, operational and management workspaces, forms, tables, kitchen and runner surfaces, finance, account security, drawers and validation messages. QR Admin and authentication screens retain their independent visual designs.

The dashboard uses real property service data and preserves role-scoped access. Filters include ready orders, both at-risk and delayed priorities, outlet and free-text search. Order drawers show item details. Order registers/cards and service boards share the same data and controls. Show more exposes every matching order rather than silently truncating a busy service queue. A cached theme survives route changes and temporary settings outages. Full/compact sidebars and icon rails remain fixed on desktop; tablet and phone navigation uses the existing accessible drawer. Icon navigation retains accessible names, native tooltips, a language picker and account-security access.

Apply `20261103160000_staff_dashboard_designs` before exposing the new QR Admin choices. It extends the database check constraint and preserves the active value. Deploy the API/contracts, staff and QR Admin bundles together. Rolling back to an older API requires first selecting an original theme, since older code cannot parse new identifiers.

Run `pnpm test:staff-designs` from `single/` for the QR Admin save/retry/reload flow, nine responsive dashboard interaction flows, live theme refresh, role restrictions and route-wide layout/contrast checks. The matrix includes 320, 390, 768, 1024 and 1440px widths, order drawers and outlet forms. `STAFF_DESIGN_BROWSER=firefox` or `STAFF_DESIGN_BROWSER=webkit` selects the alternative engine; install the Playwright browser runtimes first. Touch/RTL checks use Chromium's mobile emulation. API persistence and audit/tenant checks are in `apps/api/src/superadmin/staff-appearance.integration.spec.ts`; run these only against a disposable migrated database. `scripts/staff-theme-http-check.mjs` additionally exercises real HTTP authentication, validation and owner-only updates for every new theme and requires an isolated `hotelqr_theme_*` database.

The twelve staff authentication themes have independent form palettes and responsive layouts. Graphite Security uses a dark palette; the other eleven use light form surfaces. On narrow screens, decorative panels give way to the form; headings, long hotel names, inputs and recovery codes remain within the available width. The owner portal uses a compact brand header below 1000px, with the authenticator QR code scaling within its panel. Inputs remain at least 16px to avoid mobile browser focus zoom.

Staff password and badge sign-in transition to a separate authenticator form for the second factor. The email/password or badge/PIN fields are removed from the page; credentials are retained only in component memory for verification and cleared on Back or successful sign-in. Enrollment provides a locally generated QR code and a manual-key fallback. Existing authenticators accept six-digit TOTP or unused recovery codes. Invalid-code responses stay on the verification form with an error; a rejected sign-in session returns to the credentials form. Five failed credential/MFA attempts lock the account for 15 minutes. Users should check the correct HotelQR entry and automatic phone time, or use an unused recovery code once the cooldown ends.

Run `pnpm test:auth-responsive` from `single` to verify credentials, passkey failures, badge MFA, enrollment, recovery codes, activation/reset links, setup and SSO states at 320×568, 390×844, 768×1024, 1024×768, 1440×900 and 844×390, plus an intermediate-width sweep from 360px to 1920px. The suite checks overflow, clipped text, input sizing, auth palette isolation and automated accessibility for the four sign-in themes. It runs in CI alongside the owner authentication flow tests.

The overview uses real, existing property-scoped service data for authorized managers and administrators, refreshed every 15 seconds. The original Slate theme shows a table; the original Graphite theme shows order cards. All designs offer filters and order details, with the full service board linked for operational actions. Other staff receive role-appropriate workspace links. Missing data is shown as unavailable rather than fabricated zero totals; failed refreshes identify retained snapshots.

Verification includes database tests for persistence, role enforcement, hotel isolation, inheritance and audit records; desktop/mobile browser tests for all dashboard designs, failed saves, independent sessions, filters, dialogs and automated accessibility checks. These checks establish feature behavior, not certification of the entire platform or its external payment integrations.

Deployment requires the additive `20261002150000_staff_portal_theme` Prisma migration before starting the new API. The database constraint restricts the saved identifiers. Deploy the API, shared contracts, staff bundle and super admin bundle together. Old application code can continue operating with the additive column present.

The Caddy WAF explicitly permits PUT on the exact appearance resource; authentication, authorization, request inspection and method enforcement elsewhere remain enabled. The default CRS method list excludes PUT; see the [official CRS configuration](https://github.com/coreruleset/coreruleset/blob/main/crs-setup.conf.example). Public smoke checks must reach the API's authentication response for PUT, not just verify that GET loads.

## Slate Operations refresh

Slate Operations retains the `slate_operations` identifier and the existing hotel-wide selection. Its daylight palette now uses a light slate sidebar, cobalt navigation accents, white panels and a prominent dark slate active-order metric. The fixed header and sidebar, profile menu, notifications and page search remain available across staff pages. Shared forms, tables, operational tickets, drawers and security dialogs use the refreshed palette and component geometry.

The dashboard places the service register beside a priority rail on wide screens, with both panels reflowing on tablet and phone layouts. It offers three clear queue filters (All, Attention, Ready), the existing search/outlet selector, and a direct link to the service board. Outlet health rows are now toggle buttons: choosing an outlet scopes the queue and metrics, updates the outlet selector and moves keyboard focus to the service register. Choosing it again clears that outlet scope. Delayed and at-risk priorities have distinct labelled status treatments.

The QR Admin gallery's existing Slate card describes the new layout and shows its light navigation and primary metric. Authentication designs remain independent. Deploy the staff and QR Admin web bundles together; this refresh requires no migration, API restart or saved-theme change. Existing open tabs receive the new bundle when reloaded.

`staff-designs-e2e/slate.spec.ts` checks queue filtering, outlet toggles and focus, native order/outlet dialogs, seven viewport configurations including landscape, shared-page contrast and the QR Admin card. The refreshed dashboard and admin card are also checked in Firefox and WebKit. Original-theme and representative light/dark theme regressions retain coverage in the existing suites.

## Graphite Night refresh

Graphite Night retains the `graphite_night` identifier and its existing admin selection. Charcoal layers now distinguish navigation, page surfaces, panels and cards; mint accents identify actions and selected filters. The dashboard uses a unified metric strip, a responsive service-card grid and a separate priority/outlet rail. Cards show destination, outlet, two item lines, an additional-item count when needed, a labelled service status, elapsed time and an explicit View order action. Full item details remain in the native order drawer.

The three queue filters (All, Attention, Ready) work alongside search and outlet selection. Outlet rows toggle the queue scope and move keyboard focus to the service queue, while Open service board links to operational controls. Shared staff forms, menus, tables, kitchen/runner surfaces and dialogs inherit the same dark palette. QR Admin's Graphite card shows the new palette and metric/card treatment. Staff authentication themes retain their independent appearance.

This refresh changes the staff and QR Admin web bundles only: no migration or API restart is required. The active hotel theme is retained during release. `staff-designs-e2e/graphite.spec.ts` covers the dashboard, item summaries and full details, keyboard focus, seven viewport configurations, shared-page contrast and the admin preview; Firefox, WebKit and original-theme regression checks supplement Chromium coverage.

## Additional staff authentication designs

Eight designs from the ten-option staff auth preview are implemented with their original numbering:

| Preview | Identifier          | Design            |
| ------- | ------------------- | ----------------- |
| 1       | `slate_access`      | Slate Access      |
| 2       | `hospitality_sand`  | Hospitality Sand  |
| 3       | `graphite_security` | Graphite Security |
| 4       | `quiet_focus`       | Quiet Focus       |
| 5       | `shift_desk`        | Shift Desk        |
| 7       | `sage_courtyard`    | Sage Courtyard    |
| 8       | `ivory_identity`    | Ivory Identity    |
| 10      | `access_hub`        | Access Hub        |

All eight cover password sign-in, separate MFA verification, QR enrollment, recovery-code download/acknowledgment, invited-account activation, password reset, ownership setup handoff and SSO callbacks. Passkeys, badge/PIN and company SSO are offered only when enabled by the server. Quiet Focus progressively collects email and password; Shift Desk starts with badge access when enabled; Sage Courtyard exposes method tabs; Access Hub offers a method chooser. Graphite Security always uses its dark palette; the other seven use their own light palettes independently of the dashboard setting.

The hotel super admin selects **Staff authentication theme** under QR Admin → Settings → Portal Appearance. Each card links to the actual staff login at `/login?theme=<identifier>` in a new tab. A preview does not change the saved theme. Selecting a radio option also does not apply it until **Save authentication theme** succeeds. Failed saves keep the selection. The redesigned Aura, Scan, Prompt and Workspace also have preview cards. All twelve authentication designs are shown in the main gallery. There are twelve implemented authentication themes in total; preview options 6 and 9 are not implemented.

`GET` and `PUT /api/v1/staff/auth-appearance` require a property-wide `group_admin` role. Strict request validation accepts `{ "theme": "<supported identifier>" }` only. Changes update only the authenticated owner's hotel scope, preserve dashboard appearance, and atomically write `staff_auth.theme_changed` audit records. New properties inherit the group's override. Anonymous `/api/v1/auth/sso/status` returns the active theme with `Cache-Control: no-store`; login does not require a browser setting to obtain the theme.

Apply migration `20261103090000_staff_auth_themes` before deploying the API. The nullable override preserves `STAFF_AUTH_THEME` (default `aura`) until the admin saves a selection. In a single-hotel deployment, the oldest active property assigned to an active property-wide owner anchors the public theme. `STAFF_AUTH_PROPERTY_ID` can explicitly bind the public staff host; shared deployments require this binding (or the existing SSO default property) and otherwise use the environment fallback without looking up another hotel's settings. Deploy the generated Prisma client, shared contracts, staff and super-admin bundles, and exact-route Caddy PUT exception together.

The responsive Playwright suite includes all eight additional designs at six viewport sizes. `scripts/staff-auth-theme-http-check.mjs` exercises the built controller with real authentication/authorization guards and an isolated `hotelqr_theme_*` database. Never run database acceptance tests against the live hotel database.

## Aura refresh

Aura retains the `aura` identifier and the saved active-theme setting. It now uses a lavender and mint welcome panel, a focused white account card, a single hotel identity header, restrained typography, consistent line icons and visible keyboard focus. On tablet and phone widths, the decorative welcome panel gives way to the account form. Form fields retain 16px text and primary action buttons are at least 44px high. The design keeps its light palette independently of the dashboard's appearance.

The same Aura frame covers password and badge sign-in, separate authenticator verification, QR enrollment with a manual-key fallback, recovery-code saving, invitation/password-reset links, setup handoff and SSO callbacks. MFA stages remove email/password or badge/PIN fields; Back clears retained credentials. Password visibility is available on the sign-in form, and newly issued recovery codes require acknowledgment before continuing. Decorative artwork is static, and form transitions respect reduced-motion preferences.

Aura has a preview card in the admin authentication selector, with a link to `/login?theme=aura`. No migration or API restart is required for this visual refresh; deploy the staff and super-admin web bundles together. The twelve supported authentication identifiers are unchanged.

## Scan refresh

Scan retains the `scan` identifier and its badge-first behavior when badge access is enabled. The design pairs a dark green identity panel and restrained lime accents with a white form card, 52px primary controls, a single hotel header, visible keyboard focus and an explicit badge/email/passkey method switcher. The badge illustration is decorative and contains no usable QR code or personal details. At narrower widths, the form takes priority and the decorative panel is hidden.

Password sign-in, separate MFA verification, QR enrollment, recovery codes, activation/reset links, setup handoff and SSO errors use the same Scan palette. Disabled sign-in capabilities are omitted according to the public server configuration. The staff PIN is masked by default; modern badge forms provide an explicit visibility toggle. Badge and PIN fields disappear during MFA and are cleared on Back. Camera scanning offers manual/USB fallback when QR detection, media access or camera permission is unavailable. Streams are released after capture, when changing method, and when a pending camera request resolves after the form has been closed.

Scan has its own preview card in both admin authentication selectors. The twelve supported identifiers are unchanged. This refresh requires the staff and super-admin web bundles only; no migration, API restart or active-theme setting change is needed. Camera behavior is tested with browser API fixtures; live checks cover rendering and navigation without signing in or accessing a physical camera.

## Prompt refresh

Prompt retains the `prompt` identifier and its progressive sign-in flow. Its warm ivory canvas, restrained serif headings, white account card and persistent progress indicator guide staff through one question at a time. The decorative editorial column gives way to the form on narrow screens. A single hotel header, 16px form input text, 48px primary actions and visible keyboard focus cover all screen sizes independently of the dashboard palette.

The first step validates the email address locally; pressing Enter or Continue advances to password entry without submitting an authentication request. The password step displays the selected email, offers password visibility and lets staff change email. Returning to email removes the password field and clears its value. MFA uses a separate form, and Back clears credentials and returns to the first step. Verification is required according to the account's server policy. Enabled passkey, badge/PIN and company SSO options appear on the email step. Method changes clear method-specific errors, and badge entry has appropriate badge/PIN labels.

Enrollment, recovery-code saving, account invitations, password reset, setup handoff and SSO callback states share the Prompt design. The admin selectors now show Prompt as a preview card alongside Aura, Scan and the eight selected designs. Workspace remains available as the twelfth layout. Deploy the staff and super-admin web bundles together; no migration, API restart or active-theme setting write is needed for this refresh.

## Workspace refresh

Workspace retains the `workspace` identifier and its password sign-in flow. A white access panel sits beside a blue overview of the hotel staff portal, with restrained typography, consistent line icons, visible keyboard focus, 16px input text and 48px primary actions. On phone and tablet widths, the decorative overview is hidden and the form takes priority. The public design keeps its light palette independently of the dashboard setting.

The overview contains static service categories and abstract rows, with a role-based access explanation. It contains no fabricated guest requests, room numbers, activity timestamps or operational counts. It is excluded from the accessibility tree; all sign-in controls remain in the access panel.

Workspace now shares the modern authentication components for password visibility, passkeys, badge/PIN, separate MFA verification, QR enrollment/manual-key fallback, recovery-code saving, invitations, password reset, setup handoff and SSO callbacks. MFA removes the identity/password or badge/PIN inputs; Back clears retained credentials. Recovery codes require acknowledgment before continuing. Server capability flags control the available sign-in methods.

Both admin selectors now display all twelve themes as preview cards, including Workspace. The supported identifiers, hotel-wide saved choice and role restrictions are unchanged. Deploy the staff and super-admin web bundles together; no migration, API restart or active-theme setting write is required.

## Slate Access refresh

Slate Access retains the `slate_access` identifier and its original preview number, 1. The layout now balances a navy identity panel with a white sign-in card, restrained teal accents and a clearer account/security/workspace guide. A single hotel identity header spans the layout; the guide yields to the form below 900px. Inputs retain 16px text, primary controls are at least 48px high, and the public theme keeps its own light form palette independently of dashboard appearance.

The design covers password sign-in, enabled passkey and badge/PIN methods, separate MFA verification, QR enrollment/manual-key fallback, recovery codes, invitations, password reset, setup handoff and SSO errors. Verification removes login fields; invalid codes stay on the verification form, and Back clears retained credentials. The guide indicates when identity verification is required and does not fabricate account or operational data. Recovery codes require acknowledgment before continuing.

Slate Access remains selectable and previewable in both admin authentication galleries. Its preview card reflects the new proportions and colours. Deploy the staff and super-admin web bundles together; no migration, API restart or active-theme setting write is required for this visual refresh.

## Hospitality Sand refresh

Hospitality Sand retains the `hospitality_sand` identifier and preview number 2. A warm ivory canvas frames a focused white account area beside a sandstone courtyard illustration. Olive controls, consistent line icons and serif editorial copy give the theme a hospitality identity while form text remains in Inter. The courtyard is decorative SVG, contains no operational data and is hidden below 900px. One hotel header, 16px input text, 48px primary actions and visible keyboard focus keep the form usable across phone, tablet and desktop sizes, independently of dashboard appearance.

Password and enabled passkey, badge/PIN and company sign-in methods use the existing authentication flow. MFA has its own form; login fields disappear during verification, retries remain on the code form, and Back clears credentials. Enrollment, recovery-code download and acknowledgment, invitations/password resets, setup handoff and SSO errors share the palette. Both admin galleries show the updated preview and preserve the saved hotel-wide selection. Deploy staff and super-admin web bundles together; no migration, API restart or active-theme setting write is needed.

## Graphite Security refresh

Graphite Security retains the `graphite_security` identifier and preview number 3. Its centered account card uses layered charcoal surfaces, pale blue primary actions, softer borders, a compact security mark and consistent Inter typography. A single hotel header and restrained background guides keep the focus on account access. Inputs use 16px text, primary controls are 48px high, and the dark authentication palette remains independent of the dashboard selection. Phone and landscape layouts preserve the complete form with normal page scrolling.

Password sign-in, enabled passkeys and badge/PIN, separate MFA, QR enrollment/manual keys, recovery-code saving, invitation/reset, setup and company sign-in states share the dark palette. Errors and notices have distinct accessible colors; the QR itself retains a white background for scanning. Verification removes credential fields and Back clears them. Both admin theme galleries reflect the redesigned card and retain the hotel-wide selection workflow. Deploy the staff and super-admin bundles together; no migration, API restart or active-setting write is needed.

## Quiet Focus refresh

Quiet Focus retains the `quiet_focus` identifier and preview number 4. A neutral white card on a soft gray canvas removes the decorative column and keeps attention on the current question. A three-step email/password/verification indicator follows the existing progressive sign-in flow; it is omitted for badge access and account pages. The selected email and Change email action have distinct treatments. A single hotel header, restrained typography, 16px input text, 48px primary actions and visible keyboard focus support phone, tablet, laptop and landscape use independently of dashboard appearance.

Email validation advances locally without an authentication request. Password and MFA steps remove the fields from the preceding step, and returning clears sensitive values. Enabled passkey, badge/PIN and company sign-in options retain their existing availability and behavior. Enrollment, recovery-code acknowledgment/download, invitation/reset, setup and SSO error pages use the same palette. The admin gallery previews and saved hotel-wide choice remain supported. This refresh requires web bundles only; no migration, API restart or active-theme setting write is required.

## Shift Desk refresh

Shift Desk retains the `shift_desk` identifier and preview number 5. A compact mint method panel sits beside a white form with 52px primary controls, readable badge/PIN fields and a single hotel identity header. Badge entry is first when enabled, focuses the badge field for keyboard/scanner entry and includes USB/manual guidance. Camera scanning is an optional compact control. Email/password and enabled passkey access remain visible in the method panel without duplicating controls in the form. On narrow screens, the panel becomes a method row and the decorative introduction is omitted.

PINs remain masked by default and have a visibility toggle. Changing methods clears method-specific errors and removes entered fields. MFA removes badge/PIN inputs and the method selector, with Back returning to cleared fields. Camera fallback and stream cleanup are verified with browser fixtures. Enrollment, recovery codes, invitations/reset, setup and SSO error states share the palette. Both admin galleries show the updated preview and preserve the saved authentication choice. The refresh requires web bundles only; no migration, API restart or active-theme write is needed.

## Sage Courtyard refresh

Sage Courtyard retains the `sage_courtyard` identifier and preview number 7. A focused white account card sits beside a soft green garden panel with restrained serif editorial copy and a decorative courtyard-plan SVG. The panel is hidden below 900px so the form remains central on phones, tablets and narrow landscape screens. A single hotel header, clear email/badge/passkey choices, 16px form input text, 48px primary actions and visible keyboard focus keep the public design independent of dashboard appearance.

Enabled methods follow the server configuration. Switching methods clears stale errors and removes entered fields; returning to passwords restores masked entry. MFA hides the method selector and credential fields. QR enrollment, recovery-code saving, invitations/reset, setup and company sign-in states share the palette. The illustration contains no operational data or authentication code. The admin preview card and saved hotel-wide choice remain supported. Deploy staff and owner web bundles together; this refresh requires no migration, API restart or active-theme setting write.

## Ivory Identity refresh

Ivory Identity retains the `ivory_identity` identifier and preview number 8. A warm hotel identity band heads a single centered account card, with ivory surfaces, olive controls and restrained typography. The hotel name appears once rather than repeating across the page. Phone, tablet and desktop layouts share 16px input text, 48px primary controls, visible keyboard focus and a light palette independent of dashboard appearance.

Enabled passkey, badge/PIN and company sign-in methods retain their server-controlled availability. Method changes clear stale errors and entered fields, and restore masked password entry. MFA, QR enrollment, recovery-code acknowledgment/download, invitation/reset, setup and company sign-in use the same branded card. The admin gallery preview reflects the identity band and retains the saved hotel-wide choice. Deploy staff and owner web bundles together; no migration, API restart or active-theme write is required.

## Access Hub refresh

Access Hub retains the `access_hub` identifier and preview number 10. Clear blue entry cards present work email, enabled passkeys and enabled staff badges, with consistent icons and directional cues. Cards form a horizontal row on desktop and a vertical list on smaller screens. Selecting email or badge opens a compact account card; only the relevant fields and a return-to-chooser action remain. The hotel identity appears once, inputs use 16px text, primary actions are 48px high and keyboard focus remains visible independently of dashboard appearance.

Choosing email or badge does not submit authentication. Returning to the chooser removes password/PIN fields, clears method errors and restores masked entry. Passkey requests disable the chooser and show progress text. Disabled methods are omitted; an email-only configuration bypasses the chooser and retains company sign-in when enabled. MFA, QR enrollment, recovery codes, invitations/reset, setup and company callbacks share the layout. Admin preview and saved-choice behavior remain supported. This web-only refresh requires no migration, API restart or active-theme write.

## Authentication production browser audit

The authentication regression suite covers all twelve staff designs and the owner sign-in/setup pages at 320×568, 390×844, 768×1024, 1024×768, 1440×900 and 844×390. It exercises independent form palettes, password and badge/PIN methods, separate MFA challenges, QR enrollment/manual-key fallback, retry and Back behavior, recovery download/acknowledgment, invitations, password resets, expired links, setup and company callbacks. Credential and settings writes use isolated fixtures, without submitting production sign-ins.

The additional `single/auth-responsive-e2e/production-audit.spec.ts` checks 25 intermediate widths from 360 to 1920 pixels, touch controls, French/Arabic/Pidgin/English layout, reduced-motion and dark-OS preferences, font-face loading, icon/label collisions, and the CSS viewport equivalent of 200% browser zoom. Reset, expired-link, callback and recovery surfaces receive WCAG 2 AA automated checks. Screenshot review complements geometry and accessibility assertions. Browser coverage in this audit uses Chromium, including a mobile touch context; this does not replace physical-device or other-engine testing.

The audit corrected Access Hub's absolute arrow placement to use the inline end of each entry card and mirror in right-to-left layouts. This prevents arrows from overlapping method icons in Arabic direction. Theme identifiers, active hotel setting and authentication API behavior are unchanged.

## Firefox and Safari/WebKit compatibility

`single/auth-browsers.playwright.config.ts` runs the core theme/page matrix at six viewport sizes in either Firefox or WebKit, with deeper phone checks for camera fallbacks, keyboard entry, MFA, recovery, password resets, language direction and accessibility. Desktop checks cover the intermediate widths and recovery surfaces. Owner authentication and the complete admin theme gallery run on desktop and phones. WebKit phone/tablet/landscape projects enable mobile and touch emulation; Firefox uses mobile viewports and touch because Playwright does not support its `isMobile` option.

Install the browser runtimes with `pnpm exec playwright install --with-deps firefox webkit`. Run `AUTH_BROWSER=webkit pnpm test:auth-browsers` and `AUTH_BROWSER=firefox pnpm test:auth-browsers` from `single/`. The script builds both portal bundles first. Existing preview servers can be supplied through `STAFF_AUTH_BASE_URL` and `OWNER_AUTH_BASE_URL`; the owner fixture origin follows the latter.

The compatibility audit found that a theme preview could mount an editable email field before the enabled-method response arrived, then clear that field when the response initialized the form. Previews now wait for sign-in options, using the same readiness boundary as the active theme. Delayed-response regression coverage includes password, progressive-email, badge-first and method-chooser designs, plus a password fallback when the options endpoint is unavailable.

The camera fixtures replace the complete media-device facade after page initialization, ensuring WebKit exercises simulated capture and stream cancellation instead of invoking a native permission prompt. Inline link bounds remain checked, while scroll-width comparisons require a client box because Firefox reports zero `clientWidth` for ordinary inline elements.

Automated engine coverage uses WebKit 26.0 and Firefox 141.0 on Linux. WebKit/mobile emulation does not constitute a physical iPhone or native Safari run; Firefox mobile viewports do not constitute a physical Android run.
