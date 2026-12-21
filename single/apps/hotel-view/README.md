# Hotel View 1.6 for Android

Hotel View is a standalone Java Android app with its own package, signing identity, installation registry, authentication token and encrypted storage. It shares HotelQR reporting data and owner identity. It does not require the staff app. Use Android 11 or newer.

## Owner setup

1. In QR Admin open [Software & Devices → Hotel View](https://qr-admin.ternopildew.ltd.ng/software/hotel-view). Select your property, review exception thresholds, report access and executive actions. Download the APK.
2. Install on a trusted device. Enter your owner email and password, tap **Continue**, then enter your authenticator or recovery code. An account with only an outlet assignment cannot sign in. The app follows the existing maximum and idle session limits. It locks when backgrounded and after about two minutes of inactivity.
3. Tap the property name to change hotels, the calendar to compare periods, an outlet to filter trading results, or the initials to manage appearance and alerts. Select **Show all outlets** to clear the outlet filter. Tap the eye beside completed sales to conceal amounts on the dashboard.
4. Under **Finance → Pending decisions** review expenses and manager requests. Review outlet controls from an outlet and staff access from the team directory. Executive changes require an authenticator code and a reason. Only eligible records can be changed. QR Admin can turn off executive actions.
5. Use **Reports** to create a report, search previous reports, schedule delivery, or export files. The existing report worker processes jobs asynchronously. Queued and processing reports update automatically while the library is open. A file saved through the Android document picker is outside app control.
6. To revoke a device, open **My Hotel View installations** in QR Admin and block the installation. Reinstallation generates a different ID. Use account security to revoke user access if credentials may have been exposed.

## Biometric sign-in

On a phone with a secure screen lock and a strong fingerprint or face credential, select **Enable biometric sign-in on this phone** during sign-in or tap your initials → **Sign-in & security → Enable biometrics**. Confirm with Android. All qualifying biometrics enrolled on the phone can unlock the app, so use a personal device. After upgrading from 1.0, use **Use device lock** once to reach your profile.

Tap **Lock now**, then **Sign in with biometrics** to test. **Use device lock** accepts the Android PIN, pattern or password as a fallback. A change in biometric enrollment can require setup again. To disable quick biometric sign-in, use **Turn off biometric sign-in** in the profile. To remove the saved session, sign out. The server still enforces owner access, revocation and session limits. Expiry requires full sign-in. Executive changes still require a fresh code.

## Keeping your place

Swipe left or right on a main screen or tap the bottom bar to switch tabs. Each tab remembers your scroll position. Use **Today**, **Week** or **Month** for the current period through today. **More** opens the other date ranges. Tap a sales bar for its time interval and amount, then tap again to clear the selection. The four shortcuts open your briefing, active orders, service requests and team activity.

Tap the selected tab to go to the top. The time beside the date picker reflects the latest dashboard check in the hotel time zone. Hotel View checks for changes while the dashboard is open. An unchanged check leaves the page in place.

A brief service interruption keeps available figures on screen with a read-only indicator. Hotel View checks again automatically, with longer intervals during extended outages. Waiting detail screens reopen when their data is available. Signing out or locking cancels pending checks. Decisions and report submissions are never automatically resubmitted. If a submission could not be confirmed, check its status before submitting again.

When copying a verification code from another app, you have one minute to return before the password is cleared. The app masks the password in the background and clears any previous verification code.

## Owner guide for 1.6

Install version 1.6.0 (build 7) over version 1.5.0. Both builds use the same signing certificate. This update uses the existing business days, stock, audit and reporting tables.

| Area | Where to go | What to check |
| --- | --- | --- |
| Trading | Insights → Profit & cash flow | Compare completed sales, net trading revenue, retained captures after recorded provider fees and deposits. The staff manager report uses placement dates. Hotel View uses delivery dates for completed sales. Collections use the day money was received. A timing difference alone does not establish a loss. |
| Cash | Insights → Cash control → choose a day → Open X / Z closeout | X shows a running day. Z shows the closed count and variance. Review shifts, orders and movements, then print or save a PDF. A deposit reduces unbanked cash. Provider fees reduce retained captures in reconciliation. These records have no effect on the original sale, counted cash or approved expenses. |
| Service | Insights → Live service board | Filter by urgency, timing or stage, then search by order, table or room. Apply filters to load the latest snapshot. Select a row for details, bill and timeline. Requests & breakfast shows service assignments and charges. Select all outlets to include unlinked breakfast records. |
| Exceptions | Insights → Revenue exceptions | Investigate staff activity, changes, payment evidence and variances. Set the high-value order threshold in QR Admin → Software & Devices → Hotel View. Zero disables this alert. |
| Supply | Insights → Stock reconciliation and Price history | Opening and closing units are reconstructed from movements. Available stock includes reservations. Price changes require catalogue audit history. Supplier totals reflect expense records. |
| Accountability | Insights → Staff scorecards and Manager follow-ups | Select a manager, priority and due time. Overdue assignments appear in owner alerts. Staff complete them in the Manager workspace with an outcome and optional evidence reference. |
| Reporting | Reports → Schedule owner statement | Choose a management report for the entire property or one outlet. Leave recipients empty for self delivery. Choose the trading figures, frequency, time zone, delivery channels and formats. The executive table is added to the management pack. Preview the next three deliveries before saving. |
| Personalisation | Insights → Arrange key figures | Tap a figure to add or promote it. Tap the first to remove it. Pin frequently used insights on their own pages. Profile → Navigation language changes tab and insight titles. Detailed copy remains in English. |

Only record completed deposits or actual provider fees from a verified statement. Choose **Record deposit or fee** on a closed day, enter a unique reference and confirm with your authenticator. Entries are permanent and do not initiate a transfer. Deposit references are checked within the business day and total deposits cannot exceed the counted cash. Check for duplicate expenses during reconciliation.

In **Report library**, open a ready report and choose it for comparison. Open a second report in the same group. Compare like dates, outlets, time zones and currencies. The comparison uses matching summary metrics. Sort and search a table, then apply **Search table** before printing its preview. Download the original file for all records.

The custom scheduled statement includes up to 13 trading figures. It is private to the owner and requires Hotel View controls and exports to remain enabled. The ad hoc statement also includes additional exception, product and forecast fields. The outlook range shows the lowest and highest observed comparable weekdays. It is descriptive, without a statistical probability guarantee.

## Executive reporting

| Where to go | What to check |
| --- | --- |
| Home → Operational checks | See which of the seven checks need review. Tap a check to inspect the figures. A lower score can reflect ordinary trading activity. |
| Sales → Trading patterns | Compare the last selected day with earlier days, tap four-hour blocks for hourly results, and group selected dates by week, month or year. The seven-day forecast requires at least three recorded matching weekdays for each estimate. It weights recent weeks more heavily and includes the comparable week last year. |
| Insights → Profit & cash flow | Compare with the hotel-day figures in QR Admin Finance and Staff Finance for the same dates, currency and outlet. Net sales exclude VAT, tips and service charges. Profit estimates exclude refund adjustments. Check for overlap between purchases and recorded product costs. |
| Insights → Financial statement → Budgets | Open a budget for the current hotel and drill into approved expenses for its full dates. A hotel-wide budget includes all its outlets. Spending lists individual approvals, categories, suppliers and recurring costs. |
| Finance | Review drawer differences, posted charges, recorded waivers and payment evidence. Offline settlements lists up to 100 batches, with pending batches first. Closing a pending batch requires a reason and authenticator code and permanently records a review without posting money. |
| Insights → Product intelligence | Filter by menu or SKU. Check sales, contribution, products without sales and missing costs. Stock cover uses fulfilled units, with other removals separate. Reorder quantities use available stock and assume unchanged demand. |
| Insights → Audit explorer | Search by staff member, action or target. Open linked order records for the transaction timeline. Revenue exceptions flag activity for review. |
| Insights → Manager follow-ups | Select an outlet, choose an eligible manager or property administrator and confirm with MFA. The assignee enters the outcome under Staff → Manager for that outlet. The owner sees the resolution and timestamp. |
| Reports → Build executive statement | Choose the metrics to include. The device remembers the selection. With report exports enabled and amounts visible, save PDF or CSV. For shared or recurring reports use the report centre. |

For paged insights, export either the visible page or all pages where offered. Narrow the dates if an export exceeds 100 pages or four million response characters. Data may change during a long export.

## Other reporting features

- **Insights → Profit & cash flow** shows the prior year and cost coverage. Missing cost records withhold profit estimates. **Dashboard preferences** lets you choose home sections and a property sales target. For periods of seven days or more the projection uses the selected daily average. It does not model seasonal effects.
- **Financial statement** includes payment methods, budgets, daily figures, exceptions and cashier variances. **Property portfolio** combines enabled hotels you own. Set the statement currency before comparing properties. There is no conversion between currencies.
- **Cash control**, **Settlement review**, **Spending**, **Refunds** and **VAT & service charges** separate collected payments, sales, outstanding balances and charges. A terminal that has not synced may still hold sales outside these totals.
- **Category performance** leads to products, sales lines and individual bills. **Stock control** covers the whole property. Open an individual balance for seven-day and fourteen-day estimates. Also check room and table demand, guest experience, staff performance, shift reports and system health.
- Add the Hotel View widget from Android's home screen for Briefing and Alerts shortcuts. It displays no sales figures. Use Profile → Alert rules & hotel hours to set the morning and end-of-day hours, quiet hours, alert groups and minimum counts. Weekly reminders open the prior Monday through Sunday. The morning window lasts four hours. Reminders require device notifications, an active session, background access and critical-only mode switched off.

## Report centre

1. Choose **Reports → Generate a report**. Select the pack, dates, outlets and required formats. An empty outlet selection covers the property. Access reports require property scope. With no recipients selected the owner receives the report.
2. In **Report library**, search and filter reports, or save filters in one of ten named local slots. **All reports** removes the dashboard date filter. Check preliminary warnings, source definitions and earlier revisions. Search a table preview or download the complete artifact. Formats depend on the original request and include PDF, Excel, CSV, JSON and ZIP.
3. Select **Download, print or share**. PDF offers the Android print service. Choose **Keep encrypted offline** for up to 12 files per hotel until expiry. Sharing gives the chosen app temporary access. A recipient can retain an external copy.
4. **Schedules** supports daily, weekly, monthly, quarterly, semiannual and annual delivery. Choose the local clock time, fiscal calendar, retention and closing grace period. Review recipients and permissions before enabling email. Changes to schedules, grants and other executive controls require fresh authentication.
5. **Delivery setup** checks the storage connection and email verification. Provider credentials and tracking are managed under QR Admin → Notification Settings → Email. Review failed or uncertain messages in **Delivery history** before retrying. A retry after an uncertain delivery may create a duplicate. **Report inbox** contains personal delivery preferences.
6. Report access and executive controls are separate property settings. Keep executive controls off on read-only deployments. A downloaded file or printed copy should be handled as confidential.

## Reporting conventions

Completed sales use delivery timestamps and the hotel time zone. A range ending today compares against the equivalent elapsed portion of the preceding period. Collected amounts use capture or cash collection dates. Refunds and payouts are displayed separately. Unpaid and live operations are current even when reviewing earlier dates. Home uses property base currency. Financial statements and portfolio reports use UTC days and show one selected currency at a time. Missing product costs prevent a reliable margin calculation. The executive briefing computes comparisons directly from the current dataset. No hotel data goes to an AI service.

## Alerts and offline access

The API needs its existing Firebase service account and matching project ID. In QR Admin choose the Android google-services.json for com.hotelqr.hotelview and confirm with MFA. Only client fields are sent. Never upload a private key. Enable Android notifications under the app profile on a device with a screen lock and Google Play services. Default quiet hours are 22:00–07:00 hotel time.

Firebase receives a generic wake-up event when the unread exception summary changes. Android checks the session and re-fetches data before notifying. Background checks do not extend the session. Android scheduling, quiet hours, connectivity and battery management can delay delivery. Counts describe alert groups. A replacement event with the same count in the same period can remain grouped with a previous alert.

A secure screen lock enables saved sign-in, a 24-hour offline copy of the latest unfiltered overview and encrypted report copies that you explicitly keep. Offline reads require local device authentication. Revocation takes effect on the next online request. Sign out to clear the local copy. Android device authentication may use a strong biometric or the device credential.

## Build and verification

Use JDK 17, Gradle 8.11.1, Android command-line tools (aapt2, zipalign and apksigner), Python 3, and the Android 35 platform jar. Supply ANDROID_JAR, R8 (D8 jar), HV_KEY (dedicated keystore path) and HV_PASSWORD through the build environment. RES_JAR optionally points to a platform resource jar compatible with the installed aapt2. Run `./build.sh`. Publish the verified APK and SHA-256 file together in QR Admin's static downloads directory. Keep the same signing key for upgrades. The pilot key must be backed up privately. No credentials or Firebase project file belong in source control.

For the isolated Android 15 test run `QA=yes OUT=build/qa ./build.sh`. The QA package uses loopback port 56277. Supply HV_QA_USER as a temporary JSON object containing the fixture email, password and current code. Run `./test.sh` against a disposable local hotel with one MFA owner, completed sales of 1,100,000 minor units and 100,000 minor units of service charge today. Tests cover sign-in controls, simulated biometric availability and fallback, totals, the briefing, five tabs, insights, library, report previews and downloads when a ready report exists, delivery controls, detail lists, dark mode, locking and sign-out. It refuses production URLs. Run API and QR Admin Vitest suites in their respective workspaces.

For new installations apply the existing Hotel View migrations. An upgrade from 1.5 needs no new migration. For rollout, publish the API, QR Admin and Staff together and verify the download hash. A rollback can restore the previous API and frontend images while retaining the additive tables. Check actual biometric unlock, offline recovery, notification delivery and exports on a managed Android phone before a wider release.
