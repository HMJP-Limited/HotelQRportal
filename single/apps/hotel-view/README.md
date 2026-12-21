# Hotel View 1.3 for Android

Hotel View is a standalone Java Android app with its own package, signing identity, installation registry, authentication token and encrypted storage. It shares HotelQR reporting data and owner identity. It does not require the staff app. Use Android 11 or newer.

## Owner setup

1. In QR Admin open [Software & Devices → Hotel View](https://qr-admin.ternopildew.ltd.ng/software/hotel-view). Select your property, review exception thresholds, report access and executive actions. Download the APK.
2. Install on a trusted device. Enter your owner email and password, tap **Continue**, then enter your authenticator or recovery code. An account with only an outlet assignment cannot sign in. The app follows the existing maximum and idle session limits. It locks when backgrounded and after about two minutes of inactivity.
3. Tap the property name to change hotels, the calendar to compare periods, an outlet to filter trading results, or the initials to manage appearance and alerts. Select **Show all outlets** to clear the outlet filter. Tap the eye beside completed sales to conceal amounts on the dashboard.
4. Under **Money → Pending decisions** review expenses and manager requests. Review outlet controls from an outlet and staff access from the team directory. Executive changes require an authenticator code and a reason. Only eligible records can be changed. QR Admin can turn off executive actions.
5. Use **Reports** to create a report, set up daily, weekly or monthly in-app summaries, or save completed PDF, Excel and CSV files. The existing report worker processes jobs asynchronously. Queued and processing reports update automatically while the library is open. A file saved through the Android document picker is outside app control.
6. To revoke a device, open **My Hotel View installations** in QR Admin and block the installation. Reinstallation generates a different ID. Use account security to revoke user access if credentials may have been exposed.

## Biometric sign-in

On a phone with a secure screen lock and a strong fingerprint or face credential, select **Enable biometric sign-in on this phone** during sign-in or tap your initials → **Sign-in & security → Enable biometrics**. Confirm with Android. All qualifying biometrics enrolled on the phone can unlock the app, so use a personal device. After upgrading from 1.0, use **Use device lock** once to reach your profile.

Tap **Lock now**, then **Sign in with biometrics** to test. **Use device lock** accepts the Android PIN, pattern or password as a fallback. A change in biometric enrollment can require setup again. To disable quick biometric sign-in, use **Turn off biometric sign-in** in the profile. To remove the saved session, sign out. The server still enforces owner access, revocation and session limits. Expiry requires full sign-in. Executive changes still require a fresh code.

## Keeping your place

Swipe left or right on a main screen or tap the bottom bar to switch tabs. Each tab remembers your scroll position. Use **Today**, **Week** or **Month** for the current period through today. **More** opens the other date ranges. Tap a sales bar for its time interval and amount, then tap again to clear the selection. The four shortcuts open your briefing, active orders, service requests and team activity.

Tap the selected tab to go to the top. The time beside the date picker reflects the latest dashboard check in the hotel time zone. Hotel View checks for changes while the dashboard is open. An unchanged check leaves the page in place.

A brief service interruption keeps available figures on screen with a read-only indicator. Hotel View checks again automatically, with longer intervals during extended outages. Waiting detail screens reopen when their data is available. Signing out or locking cancels pending checks. Decisions and report submissions are never automatically resubmitted. If a submission could not be confirmed, check its status before submitting again.

When copying a verification code from another app, you have one minute to return before the password is cleared. The app masks the password in the background and clears any previous verification code.

## Reporting conventions

Completed sales use delivery timestamps and the hotel time zone. A range ending today compares against the equivalent elapsed portion of the preceding period. Collected amounts use capture or cash collection dates. Refunds and payouts are displayed separately. Unpaid and live operations are current even when reviewing earlier dates. Figures use property base currency. Missing product costs prevent a reliable margin calculation. The executive briefing computes comparisons directly from the current dataset. No hotel data goes to an AI service.

## Alerts and offline access

The API needs its existing Firebase service account and matching project ID. In QR Admin choose the Android google-services.json for com.hotelqr.hotelview and confirm with MFA. Only client fields are sent. Never upload a private key. Enable Android notifications under the app profile on a device with a screen lock and Google Play services. Default quiet hours are 22:00–07:00 device time.

Firebase receives a generic wake-up event when the unread exception summary changes. Android checks the session and re-fetches data before notifying. Background checks do not extend the session. Android scheduling, quiet hours, connectivity and battery management can delay delivery. Counts describe alert groups. A replacement event with the same count in the same period can remain grouped with a previous alert.

A secure screen lock enables saved sign-in, a 24-hour offline copy of the latest unfiltered overview and the last downloaded report up to 4 MB. Offline reads require local device authentication. Revocation takes effect on the next online request. Sign out to clear the local copy. Android device authentication may use a strong biometric or the device credential.

## Build and verification

Use JDK 17, Gradle 8.11.1, Android command-line tools (aapt2, zipalign and apksigner), Python 3, and the Android 35 platform jar. Supply ANDROID_JAR, R8 (D8 jar), HV_KEY (dedicated keystore path) and HV_PASSWORD through the build environment. RES_JAR optionally points to a platform resource jar compatible with the installed aapt2. Run `./build.sh`. Publish the verified APK and SHA-256 file together in QR Admin's static downloads directory. Keep the same signing key for upgrades. The pilot key must be backed up privately. No credentials or Firebase project file belong in source control.

For the isolated Android 15 test run `QA=yes OUT=build/qa ./build.sh`. The QA package uses loopback port 56277. Supply HV_QA_USER as a temporary JSON object containing the fixture email, password and current code. Run `./test.sh` against a disposable local hotel with one MFA owner, completed sales of 1,100,000 minor units and 100,000 minor units of service charge today. Tests cover sign-in controls, simulated biometric availability and fallback, totals, the briefing, five tabs, detail lists, dark mode, locking and sign-out. It refuses production URLs. Run API and QR Admin Vitest suites in their respective workspaces.

For rollout, back up the database, apply both Hotel View migrations, publish the API and QR Admin together and verify the download hash. A rollback can restore the previous API and frontend images while retaining the additive tables. Check actual biometric unlock, offline recovery, notification delivery and exports on a managed Android phone before a wider release.
