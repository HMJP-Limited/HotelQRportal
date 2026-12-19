# Staff Android Pilot 17

Version 1.6.0, build 18. This is a pilot-signed Android release. Finish pending work and close the till before upgrading. Keep the existing installation and encrypted storage. Install the APK from the staff portal or QR Admin and verify the checksum alongside the download.

## Operator guide

| Area | How to use it |
| --- | --- |
| Document printing | Set the hotel paper size and design in QR Admin. Confirm the outlet and route in Print centre. Check paper width before using Android printing. The adapter requests the PDF size and warns when the selected width differs on thermal paper. Full jobs retain the original PDF. Selected pages are rendered into a new PDF. Android print services can override media and scaling. On Android 10 or later, Save PDF places the document in Downloads. Remove it when finished. |
| Queue recovery | Under Sync centre → Printing, pause automatic retries while fixing a fault. This affects the current employee and outlet on this device. Check the paper first. Use Retry unsent job, Use Android printing or Cancel unsent job while online. The supervisor view shows the last 30 outlet requests. These are operator actions and do not confirm physical output. Review uncertain output separately and use a marked copy with a reason if needed. |
| Device profiles | Under QR Admin → Software & Devices, select the approved Android device. Upgrade before enabling managed operations. The defaults are automatic layout, 30 seconds before the first retry, 3 attempts, 5 minutes for automatic recovery, 8 hours for offline orders and a 15 minute order alert threshold. Shortening a limit can put older work into review. Keep the device online when changing its profile. |
| Order workspace | In Sync centre → Equipment, choose Phone, Tablet or Compact POS where the profile permits. A narrow screen keeps the basket separate. Review pending orders before starting a replacement or switching users. |
| Cash and settlement | Use quick cash increments, clear or exact cash. For a statement, select a provider and paste up to 200 rows with the columns reference,currency,amount. The header is optional. Use decimal amounts without thousands separators. Review duplicate references before submission. |
| Products | Filter missing costs and stock tracking. Use the period buttons to set service windows. Select an outlet and check the prices. Print, share or save a list or detailed cards. The app uses the staff catalogue model and print styles. Unavailable images can be replaced by placeholders. Detailed exports include sensitive cost information. |
| Reports and support | Saved report views include the outlet. Page through results and the preview rows supplied by the server. Use Equipment to check device health and share a summary of app version, device capacity, policy and queue counts. |
| Alerts and training | Android uses separate vibration patterns for newly created order, collection, payment and supervisor channels. Existing channel settings are controlled by Android. Use Practice till for recovery and privacy drills. |

## Rollout

Check a real bill, paid receipt, kitchen and bar ticket, backup route, status, cutter and cash drawer at each station. Test release recovery, locked-screen push delivery and payment reconciliation with the assigned devices before rollout. Pause distribution if a job is duplicated or output is unclear. Follow the [recovery procedure](PILOT-16.md) using a higher unused build number and the same signing identity. No database migration is needed for this release.
