# HotelQR Staff for Android · Pilot 32

Version 3.1.0, Android build 35. This is the native React Native application. Install it over a pilot signed with the same certificate. Sync orders and reconcile open offline shifts before changing devices. Uninstalling or clearing app storage destroys unsent data.

## Sign-in

The version appears below the sign-in heading. Choose **Keep me signed in** on a personal device. Choose **Require biometrics to reopen** to protect the saved sign-in with Android's enrolled biometrics. The profile also has a biometric switch for remembered sessions on supported phones. Never enable this on a device with another person's fingerprints enrolled. On shared stations choose **Shared device · this session only**.

Remembered sign-in keeps a device-bound credential in the platform vault. The API stores a verifier for one account per device. A restart or session timeout requests a new access token for the same family. Server role, device, MFA and revocation checks still apply. Device lock applies on return from background. Replacing biometrics, clearing storage, losing the device cookie or blocking the device can require full sign-in. Sign out before transferring a device.

In QR Admin open **Staff Management**, select the operator, enter the reason and use **Revoke sessions**. This invalidates the credential even after the ordinary session has expired. A disconnected device cannot receive revocations until it reconnects.

## Service interruption

1. On an approved single-outlet Android station with offline cash enabled, sign in online using a saved station PIN. Use the remembered option only on a dedicated, access-controlled station. Accounts requiring MFA do not receive an offline PIN grant. Open **Shift readiness** and **Prepare for offline service**. Check menu, business day and till timestamps.
2. During an outage use the current session or **Work offline** with the same PIN. The local grant expires after 12 hours, five unsuccessful attempts or clock rollback. The offline-only screen locks after five minutes of inactivity or when backgrounded. It cannot call staff APIs. A prepared menu is valid for up to 24 hours. The till must still match the business day.
3. Save an unpaid order using an available cash, terminal or transfer method. Under **Saved** print the provisional check or the relevant preparation tickets. Local numbers are temporary. Check paper before requesting copies. Compare the local ticket with the server ticket to avoid preparing twice.
4. Use one cashier per bill. Enter tendered cash or the terminal or bank reference. Confirm credit before reconciliation. A local slip is never proof of payment. Offline collection does not authorize cards or room charges.
5. Reconnect and open the saved online session. Check the original request in the queue before accepting price changes. Confirm every saved order has synced, check the cash count and verify each electronic transaction before posting the batch. Use **Shift readiness** for the local history and outstanding print checks. The device retains the new local history for 30 days.

## Release checks

The API migration adds native_resume. Roll out the migration and API before distributing the APK. Existing web timeout policies and original receipt reservations are unchanged. The QR Admin and staff portal downloads use the same signed file and SHA-256 sidecar.

Before hotel-wide rollout, test upgrade and restart, biometric cancellation and enrollment changes, background notifications, admin revocation, disconnected ordering and reconnect on the hotel's Android equipment. Check actual line wrapping, paper feed, cutter, route selection, paper-out behavior and duplicate markings for every printer model. Keep cash and stock movements in a test property during acceptance.
