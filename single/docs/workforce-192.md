# LadyLynx POS · RC48.192

## Operations

Use the Guide Library entry “Workforce planning and reconciliation” for screenshots of the People, Payroll, Settlement and Roster pages. Keep existing per-property permissions. Approval and submission must be separate. A reviewer receiving an incentive cannot approve that pool.

The staffing shortlist ranks employees from the outlet contract by monthly scheduled minutes. It excludes staff with recorded unavailability, active leave or existing duties on the date. Check skills and local requirements before entering a duty. Weekday demand estimates use approved times on prior matching weekdays with records. The exception table compares completed roster days with approved time. No time or pay is posted by the table.

Period payment reconciliation records a payment already confirmed by the bank. Enter its unique reference, date and exact net amount after checking evidence. The credit reduces remaining monthly net pay. Rebuild any stale preview before reconciliation. Do not use this feature for a payment already recorded as an advance. Costs and statutory estimates remain monthly. The exit worksheet does not initiate a payment. Hospitality pools take verified amounts supplied by payroll. Sales and tips collected elsewhere require reconciliation before entry.

The transfer comparison applies the seven simulated scenarios to the most recent approved rehearsal. It cannot certify provider access. Keep credentials and live instructions outside rehearsals. Use Compliance for the separate audit trail.

## Release host

Install config/resources/release-space.py as /usr/local/libexec/hotelqr-release-space.py and the matching systemd service and timer. Inspect the preview first. The hourly worker respects post-build and duplicate preferences and rechecks the retention queue. Disable the timer to suspend this additional cleanup. Keep the main retention worker enabled. The private staging copy is dispensable only when the published origin and its verified checksum still exist. No database, Docker image or release archive is deleted by this worker.

The operating target is 20 GiB free. The packaging minimum remains 6.5 GiB. Building on a separate machine and off-site storage both require infrastructure provisioning.
