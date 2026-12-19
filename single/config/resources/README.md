# Server Resources

QR Admin → Software & Devices → Server Resources shows the root disk, memory, CPU and network activity. The host checks disk use every 15 seconds and stores 24 hourly samples and up to 100 events. The 80%, 90% and 95% thresholds use the unrounded percentage of used blocks divided by used plus available blocks. Alerts appear in QR Admin and the system journal.

## Cleanup

The default daily check runs at 03:45 Africa/Lagos at 80% or higher. Weekly schedules use the selected weekday. A missed check runs once after startup. **Clean now** uses the saved selections and age limits even below the scheduled disk threshold. The API requires a property owner with fresh MFA for changes. Preview scans run in the background on startup, after changes and every 15 minutes. A run scans again before acting.

* Package downloads, npm logs and registry metadata use the original 7–180 day policy. Upgrades keep the existing schedule and threshold.
* Temporary builds, duplicate staging files and development caches are individually selectable. They start enabled with a separate three-day minimum age, adjustable from 1 to 180 days. Modification, access and metadata changes all reset that clock.
* The isolated worker only handles generated Android intermediates, Next.js webpack cache files, Node.js, Playwright and Turborepo caches, and content-named web assets in dated Docker staging directories. Identical staging files must match by name, length, permissions, group and every byte. They share storage using hard links. Both names remain usable. Treat archived build contexts as immutable and create each release in a new directory.
* Active release locks, open files, symlinks, existing hard links, other owners, writable shared paths and unexpected mounts exclude targets. Keep the production release lock at /srv/hotelqr-provisioning/production-release.lock and take it exclusively during deployments. A blocked worker reports an incomplete scan. No client can supply a path. Releases, executable installers, rollback payloads, Android packages, uploads, credentials and database files are outside the cleanup rules.

The monitor and build worker have separate systemd sandboxes. Only the monitor receives API requests. The root-only maintenance socket accepts a list of known groups, a retention value, an optional idle interval and a preview or cleanup flag.

## Automatic cleanup

The owner can switch on each emergency threshold and post-build cleanup independently of the daily or weekly schedule. Upgrading preserves the schedule, age limits and category selections. The new switches start enabled.

* The 15-second disk sample triggers the highest enabled threshold reached. The 90% action has a six-hour cooldown. At 95% the monitor can act immediately even after a 90% run and then hourly. A jump directly to critical runs one scan. Cooldowns persist across restarts. Busy or failed emergency runs retry after five minutes while usage remains high. Emergency runs honour saved retention periods and exclusions.
* Every five minutes the host checks for idle development caches and temporary test environments. This works even for builds launched outside CI. An idle interval of 30 to 1,440 minutes (default 60) applies to these two selected groups only. A preview with no eligible files does not start a cleanup. An active build or deployment defers work. The monitor verifies the settings revision, repeats the file checks and records the result in activity. The manual cleanup estimate uses the longer scheduled policy.
* The temporary test category covers generated Pilot8 emulator disks under dated pilot staging directories and the disposable Android 35 default x86_64 image in /tmp/hq-sdk/sdk. An unrecognised SDK package layout is left in place. Reinstall that test image with sdkmanager before the next emulator run if needed. The SDK compiler, platform tools, installed emulator program and user profiles are outside this policy. Development caches include Metro.
* Take the exclusive production release lock for multi-stage builds and deployments, including pauses between commands. Activity detection is an additional safeguard. Do not store permanent files in temporary build paths. A cleanup can free zero bytes when only protected or recent files remain. Capacity planning remains necessary.

## Database recovery archive

An independent ten-minute timer maintains the existing PostgreSQL archive without changing database settings, recovery commands or file names. It checks the named volume against the database container's archive mount. A network-isolated, read-only Node.js container runs as UID and GID 70 with only the archive volume writable. The source database, active WAL and Docker socket are never mounted in the worker.

Only completed, single-link, 16 MiB WAL segments with the expected name, owner and mode, at least ten minutes old, are eligible. Each run checks up to 32 fully allocated segments. The worker writes a sparse temporary file on the same filesystem and keeps the original until the data has been flushed, byte-compared and SHA-256 verified. It rechecks the original before atomic replacement and flushes the directory. An interrupted write leaves the original intact. The next check can discard the private interrupted copy. No recovery segment expires. Logical sizes remain unchanged. Use allocated storage when measuring savings.

QR Admin marks a check overdue after 25 minutes. Check the timer and service journal if this happens. Verify the archive mount and free disk space before retrying. Stopping the timer leaves normal PostgreSQL archiving in place. This maintenance does not replace a tested base backup or an independent backup copy.

## Installation and verification

On this Linux host the property UUID lives in /etc/hotelqr-resources/property. The API mounts /run/hotelqr-resources read-only and uses the hotelqr-broker supplementary group. Install the scripts and units as root from this directory. The archive job uses the local Node.js image pinned for this task. Provision a compatible Node.js 22 image before enabling the timer on a new server.

```sh
python3 -m unittest
node --test archive.test.cjs
docker image tag "$(docker inspect -f '{{.Image}}' hotelqr-updates)" hotelqr-local/archive-runner:node22
install -m 755 monitor.py /usr/local/libexec/hotelqr-resources
install -m 755 build_cleanup.py /usr/local/libexec/hotelqr-build-cleanup
install -m 755 archive-run /usr/local/libexec/hotelqr-archive-run
install -m 644 archive.cjs /usr/local/libexec/hotelqr-archive.cjs
install -m 644 hotelqr-*.service hotelqr-*.socket hotelqr-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now hotelqr-build-cleanup.socket hotelqr-archive.timer
systemctl restart hotelqr-resources.service
systemctl start hotelqr-archive.service
systemctl list-timers hotelqr-archive.timer
journalctl -u hotelqr-archive -u hotelqr-resources -n 25
```

Check the saved schedule, preview, activity and recovery card. For a service downgrade preserve the current state file, restore the previous version of the service and its matching state snapshot, and disable the new timer and socket. There is no database rollback step.
