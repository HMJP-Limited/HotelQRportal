# Staff Android Pilot 15

Version 1.4.0, Android build 16. Sync the device and close any open till before updating. Install over Pilot 14 with the same signing identity. Avoid uninstalling or clearing storage while work is pending.

## Setup and operations

| Area | How to use it |
| --- | --- |
| Print centre | Select the correct outlet and open **Printers**. Configure receipt, kitchen and bar routes separately. Check paper, roll width and connection on each route. Under **Calibrate & test**, choose a width and density. Test both edges, feed and cut. Save only after reviewing the printed sample. Repeat after changing printers. |
| Backup printing | Use compatible paper and command sets. The backup may use a private LAN address, a paired Bluetooth device, a permitted USB device or the built-in SUNMI printer. If output may have started, inspect the paper and use a marked reprint when necessary. Do not retry an original blindly. |
| Documents | Use **Document** for automatic bill or paid receipt selection, preview, paper override and PDF sharing. Use **History** to find jobs requiring review. An Android spooler result or successful transport write still requires checking the paper. |
| Cashier | Use **Terminal recovery** to check unresolved requests on the original device. Check the original reference with the provider before manual confirmation. A timeout does not release a pending amount for another debit. An integrated bridge can release a declined or expired attempt by returning the matching reference, currency and amount with a final result. |
| Connectivity | Review **Sync centre** before ending a shift. Android schedules a connectivity job. A locked or stopped application can require opening and signing in again. Submit proof from the assigned runner account. Check queued photos within 30 minutes and confirm upload before delivery. |
| Ordering | Filter tracked stock at 2, 5 or 10 units. Under recent items, repeat an eligible basket into an empty cart. Check the destination and payment separately. Changes in price, options or availability block the repeat. Rebuild items with allergy warnings or notes. |
| Management | Check the named outlet above the catalogue and export. Switch the active outlet before editing. Property managers with property-wide access can select a property-wide shift for eligible staff. Use UTC for shift inputs. Home shows remaining scheduled time. |
| Workstation | Hold a workspace to pin up to five shortcuts. Use the profile for text size and incident reporting. Full screen is available from More and F11. F12 locks the active workspace on supported keyboards. Practice recovery scenarios in the training till. |
| Fleet | Check **QR Admin → Software & Devices → Mobile Updates** for recent device activity, printer checks, incident and exit details. Request a check on a managed device. Allow the device to check in before expecting an answer. |

## Release acceptance

The downloadable build uses the pilot certificate and an existing Android runtime with a rebuilt Hermes bundle, native printer code and manifest. Run `bash pilot-check.sh APK` to validate a signed package locally.

For a separate managed build, use a clean disposable checkout with locked workspace dependencies, the Android SDK and JDK. Supply the Firebase file by absolute path in `GOOGLE_SERVICES_JSON`. Supply `STAFF_KEYSTORE`, `STAFF_KEY_ALIAS`, `STAFF_STORE_PASSWORD`, `STAFF_KEY_PASSWORD` and the approved certificate digest in `STAFF_CERT_SHA256` through the build environment. Run `bash build-managed-android.sh /absolute/path/to/new-output`. A different certificate requires an installation transition. Recheck Firebase registration, passkeys and verified links before rollout.

Before hotel-wide use, verify actual roll widths and cutter behavior, paper faults and reconnection on each printer, Samsung cancellation and resume, an offline shift including proof uploads, background alerts with Google Play services, and approved, declined and uncertain transactions at the hotel terminal. Confirm device policies and operator sign-off. Keep test activity separate from real folios and guest payments.
