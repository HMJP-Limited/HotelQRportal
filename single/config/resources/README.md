# Server Resources

QR Admin → Software & Devices → Server Resources shows the root disk, memory, CPU and network activity. The host checks disk use every 15 seconds and stores 24 hourly samples and up to 100 events. The 80%, 90% and 95% thresholds use the unrounded percentage of used blocks divided by used plus available blocks. Alerts appear in QR Admin and the system journal.

## Cleanup

The default daily check runs at 03:45 Africa/Lagos at 80% or higher. Weekly schedules use the selected weekday. A missed check runs once after startup. **Clean now** uses the saved selections and age limits even below the scheduled disk threshold. The API requires a property owner with fresh MFA for changes. Preview scans run in the background on startup, after changes and every 15 minutes. A run scans again before acting.

- Package downloads, npm logs and registry metadata use the original 7–180 day policy. Upgrades keep the existing schedule and threshold.
- Temporary builds, duplicate web assets, verified installer copies, test environments and development caches are individually selectable. They start enabled with a separate three-day minimum age, adjustable from 1 to 180 days. Modification, access and metadata changes all reset that clock.
- The isolated worker handles generated Android intermediates, Next.js webpack cache files, Node.js, Playwright and Turborepo caches, and content-named web assets in dated Docker staging directories. Identical staging files must match by name, length, permissions, group and every byte. They share storage using hard links. Both names remain usable. Treat archived build contexts as immutable and create each release in a new directory.
- Active release locks, open files, symlinks, unexpected hard links, other owners, writable shared paths and unexpected mounts exclude targets. Keep the production release lock at /srv/hotelqr-provisioning/production-release.lock and take it exclusively during deployments. A blocked worker reports an incomplete scan. No client can supply a path. Published installers, rollback payloads, Android packages, uploads, credentials and database files are excluded.

The monitor and build worker have separate systemd sandboxes. Only the monitor receives API requests. The root-only maintenance socket accepts a list of known groups, a retention value, an optional idle interval and a preview or cleanup flag.

## Release workspaces

- **Verified installer copies** inherits the existing duplicate staging preference on upgrade. The worker recognises numbered release directories such as `20261221-pos38/next/rc48-16` directly under a dated POS workspace or under its `next` directory. It also checks dated RC workspaces with a deploy log and workspaces with a separate `release/` directory, including short names such as `pay66`. Nested releases must have exactly one of `rollout/publish.log` and `rollout/published.log`. Both names require the same publication proof. When a rollout has already cleared all three private installers and origin links, the worker can still recognise that version for the two newest build slots. It requires matching public files, the three exact name sidecars, signed-package build checksums and a complete `download-check.log` with HTTP 200 and SHA-256 verification for each public URL. A partial set fails closed. Conflicting logs leave the workspace untouched. For the newer layouts it matches both installer checksum lists and the Auto Setup metadata against the three public names and file identities. It checks both package tests and the setup verification before considering extracted test files. A workspace with release outputs and a publication log that fails these checks is retained and reported as skipped in staging scans. Inspect the worker journal for the workspace name and add a regression fixture when the packaging format changes. A completed publication requires a committed publish log and production verification for both editions. Unverified folders, releases with a HOLD file and the two newest verified versions are protected. The age check covers the verification time and the individual files.
- Only the named Standard and Legacy installer outputs and Legacy Auto Setup output in the build folders are eligible. Each requires verified publication evidence, the correct public name, a byte comparison and a SHA-256 digest. The worker reads the public store through a read-only bind and never writes to it. Missing or mismatched evidence leaves the copy intact. A staged Legacy installer can also have exactly one additional link at `setup/payload/Legacy.exe`. Both paths must identify the same private staging inode. The pair counts as two files but its storage counts once. Links to the live archive never qualify. The worker checks at most 3 GiB of staging candidates per pass and reports deferred items as skipped. The original manifests, shared prerequisites, APKs, source, installed dependencies and database dumps stay in place.
- A completed older rollout may have removed its entire private `release/origin` and emptied `release/setup`. In that case the worker can compact private web output only. It requires the original checksums, both package checks, setup verification, a committed rollout, matching public names and files, and all three download verification pairs. Both installer folders must be clear of executables. These workspaces cannot displace either of the two protected build slots.
- When **Temporary builds** and **Verified installer copies** are both on, the post-build and scheduled scans also check a superseded `draft/` beside an older verified `release/`. Reserve this name for disposable packaging attempts. Place `HOLD` in the workspace before retaining a draft for investigation. The worker requires the same version, three distinct draft hashes with name files only in the private origin, no public reference to those hashes, and a verified replacement for every edition. It checks both draft binaries against their original checksums and the Legacy payload against the same private inode. Only the older draft Standard file and paired Legacy files qualify. The two newest verified releases, shared prerequisites, manifests and public files stay intact. Draft checks use at most half the 3 GiB hashing allowance.
- Temporary builds also compress old, private Vite debug maps in the allowlisted staff and admin build directories. The paired, fingerprinted script must reference the map. The worker verifies decompressed bytes before replacing an unshared map with a private gzip copy. To inspect a map, run `gzip -dc file.js.map.gz > /path/to/private-copy.js.map` in a private workspace. The live site and its deployed scripts stay in place. Each pass packs at most 1 GiB of input and defers the rest. Flat asset scans have a separate limit of 200,000 entries, counted once per directory even when both rules run. Check skipped counts if a large history approaches this limit.
- Duplicate matching includes hashed modules, fonts and selected older QA renderer and portal preview folders. It preserves both filenames. Neither rule retires an installer or changes the grace period. For capacity checks, compare actual free blocks before and after cleanup and count only recoverable bytes in the pending installer queue.
- Temporary build cleanup covers generated webpack packs in guest and repository staging trees and Android intermediates for selected native modules. It preserves installed package code. Duplicate matching also covers fingerprinted web output in edge, rollout, renderer and portal build directories. Only identical output with the same filename and permissions can share storage. This includes copied receipt sample images and version-matched libvips and TypeScript files in generated standalone guest bundles. Working dependency stores and original hotel images are excluded. Never edit a staged file in place after publication. Workspaces with POS release outputs must pass publication, age and version checks first. For older verified POS builds the worker can clear generated caches and disposable extracted test executables, Electron archives and test catalogue images. It does not remove offline journals, keys, login data or terminal profiles.
- The monitor requests the maintenance socket when it starts. If the worker is unavailable the page displays a warning and an incomplete estimate. Independent package and log cleanup can continue. Check both units and the worker journal before retrying. An incomplete estimate is not a complete inventory.

## Automatic cleanup

The owner can switch on each emergency threshold and post-build cleanup independently of the daily or weekly schedule. Upgrading preserves the schedule, age limits and category selections. The new switches start enabled.

- The 15-second disk sample triggers the highest enabled threshold reached. The 90% action has a six-hour cooldown. At 95% the monitor can act immediately even after a 90% run and then hourly. A jump directly to critical runs one scan. Cooldowns persist across restarts. Busy or failed emergency runs retry after five minutes while usage remains high. Emergency runs honour saved retention periods and exclusions.
- Every five minutes the host checks the selected development caches, verified installer copies and temporary test environments. The same check includes private web and print assets in verified POS releases outside the two newest build slots. It uses the saved idle interval of 30 to 1,440 minutes (default 60). **Temporary builds** enables compression of referenced private debug maps. **Duplicate staging files** enables consolidation of identical fingerprinted assets, compressed maps and copied PDF libraries in these releases. Other temporary builds and duplicate candidates keep the longer build age. This works even for builds launched outside CI. A preview with no eligible files does not start a cleanup. An active build or deployment defers work. The monitor verifies the settings revision, repeats the file checks and records the result in activity. The manual cleanup estimate uses the longer scheduled policy.
- The temporary test category covers generated Pilot8 and Menu emulator disks under dated or numbered pilot staging directories and the disposable Android 35 default x86_64 image in /tmp/hq-sdk/sdk. An unrecognised SDK package layout is left in place. The same category handles temporary `android-menu-test.XXXXXX` workspaces. An extracted SDK image without package.xml must match the complete revision 2 file list and SDK properties. A HOLD file at the workspace root excludes it. Reinstall that test image with sdkmanager before the next emulator run if needed. The SDK compiler, platform tools, installed emulator program and user profiles are outside this policy. Development caches include Metro.
- Take the exclusive production release lock for multi-stage builds and deployments, including pauses between commands. Activity detection is an additional safeguard. Do not store permanent files in temporary build paths. A cleanup can free zero bytes when only protected or recent files remain. Compare the post-build activity by category with the separate scheduled preview. The preview can be empty while post-build compaction is eligible. Capacity planning remains necessary. Budget for each unique published Standard, Legacy and Auto Setup bundle even after staging cleanup. Compare the first pending retention deadline and the recoverable bytes in Release Retention with the free space needed for upcoming builds. An external download link keeps its blocks allocated after an installer retires. Use the update origin URLs for distribution so new releases do not accumulate permanent duplicate download folders. If the retained set plus builds during the grace period exceed available storage, expand storage or migrate the store with integrity and download checks. Never expire a public binary based on staging age.

### When the disk remains above the warning threshold

Compare the latest scheduled and emergency results with allocated space in the published store. Installer names in the public store, build tree and download folders can point to the same inode. Count these once. An empty preview after a successful cleanup means the eligible work is exhausted. Lowering the age limit cannot reclaim unique releases. At roughly 650 MiB per three-file release, 100 releases require about 64 GiB before other growth. Keep the active store and rollback endpoints available while planning a larger volume. Check the hashes, public download lengths and terminal targets before and after any storage migration.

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
systemctl enable hotelqr-resources.service
systemctl restart hotelqr-resources.service
systemctl is-active hotelqr-build-cleanup.socket hotelqr-resources.service
systemctl start hotelqr-archive.service
systemctl list-timers hotelqr-archive.timer
journalctl -u hotelqr-archive -u hotelqr-resources -n 25
```

Check the saved schedule, preview, activity and recovery card. For a service downgrade preserve the current state file, restore the previous version of the service and its matching state snapshot, and disable the new timer and socket. There is no database rollback step.

## Windows Release Retention

QR Admin → Software & Devices → Release Retention operates the global update store. Set the single operator property to match /etc/hotelqr-resources/property. Only a hotel-wide group administrator for that property can change policy, request a scan or manage holds. Changes require fresh MFA. The host checks requests every minute under the production release lock. A missed or busy scan retries. The daily scan uses UTC, a catalogue change triggers a publication scan and pressure checks run at most hourly. Clean now works with automation disabled and observes the grace period. Preview never starts a grace period. A policy edit resets pending periods.

Keep at least three Standard, Legacy update and Legacy Auto Setup versions. The larger Legacy count applies to the pair. Every terminal version, previous version and target is reserved across properties, including blocked and paused terminals. Release pins, workspace HOLD files, repair packages and the newest release per channel also stay. A new reference invalidates the queued date immediately. Maintain the signed manifests and renew them before expiry. A missing required release, invalid signature, changed inventory, open installer or unsafe file stops retirement. Investigate host faults in the systemd journal.

The active catalogue excludes archived packages. The original signed manifests, notes, checksums, retirement details and operator events remain in PostgreSQL. There is no automatic restoration of a retired binary. Its old direct URL can stop working. Reinstall older systems from a retained edition. Before downgrading the API, retain the catalogue exclusion query so an older API cannot offer archived releases. Never republish an archived version over an existing digest. Publish a new signed version instead.

The worker commits catalogue exclusion before unlinking. It retries interrupted retirements. Only content-addressed installers and recognised staging names that point to the same inode qualify. The worker preserves the historical downloads directory and reports only allocated blocks whose last link was removed. Other host writes can change the filesystem free-space delta. Do not give the API a Docker socket or shell access.

Apply the release retention migration and deploy the API and admin bundle first. Create the singleton with the operator property and requested set to preview. Install the worker and run a manual preview before enabling the timer.

```sh
node --test retention.test.cjs
install -m 755 retention.cjs /usr/local/libexec/hotelqr-retention.cjs
install -m 644 hotelqr-retention.service hotelqr-retention.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start hotelqr-retention.service
journalctl -u hotelqr-retention.service -n 10
systemctl enable --now hotelqr-retention.timer
```

Stop the timer to suspend host processing. Wait for an active pass to finish before changing the deployment. Never backdate an eligibility timestamp or bypass a hold to reclaim space.

### Release lifecycle

Run build-inventory.py to enumerate image references and shared build dependencies. Preserve rollback bases and tagged recovery images. Do not automate image removal based on running container references alone. Use BUILD_VOLUME on a dedicated scratch mount with sh isolated-job.sh COMMAND to serialize packaging and clear private temporary output. Keep finished output outside TMPDIR. The external vault procedure in docs/workforce-182.md supports encrypted copies and retrieval checks. Run release-space.py after publication with no flags for a preview. The --apply option checks open files, holds, content hashes and current retention eligibility under the deployment lock.

Run retire-stage.py without options for a preview under the production lock.
Use --apply only during an idle build window and redirect stdout to a private
JSONL manifest. Preserve canonical builds. Pipe the manifest to restore-stage.py
under the same exclusive lock to recreate missing files. Existing conflicts
abort recovery. Never retire dependency trees or prune shared images here.
Install release-audit.py as /usr/local/libexec/hotelqr-release-audit.py alongside
the hourly release service. The monitor reads only aggregate statistics.

The hourly release-space service also checks idle queued staging copies under the production lock. Restore a release with the matching lines of /var/lib/hotelqr-resources/retired-stage.jsonl piped to python3 -I /usr/local/libexec/hotelqr-stage/restore-stage.py under the same lock. The recovery source must still match its recorded hash.

Hourly retirement verifies private QA extractions by re-extracting each file from its retained installer. Recover using the archive and member from /var/lib/hotelqr-resources/extracted.jsonl and verify both SHA-256 values.
Image retirement retains referenced images, the three newest People images per service, images younger than seven days and releases on HOLD. It requires a trusted root-owned receipt under /var/lib/hotelqr-resources/verified-images/<image hex ID>.json with restoredId (including sha256 prefix), offsite location and verifiedAt (Unix seconds within one day) from an independent offsite restore. Without this evidence it skips the image. Review the service journal for actions.

For optional differential recovery mount a private encrypted external volume.
Run python3 vault.py /mnt/vault standard installer.exe --quota 21474836480
with the approved per-edition byte ceiling. Save the returned manifest digest with
the signed release metadata. Restore to a fresh file with python3 vault.py
/mnt/vault standard recovered.exe --restore EXPECTED_SHA256 --base previous.exe.
The digest must come from trusted release metadata. Compare newBytes with bytes
to measure reuse. This operation never installs software, changes update targets
or authorizes deletion. Keep a second independent recovery copy.

### Bounded release staging

Run `python3 compact-assets.py` for a preview. With `--apply` the tool shares storage for matching private web build outputs at least three days old. A held build, mounted path, open file or unmatched digest is excluded. Keep these content-named outputs immutable. Rebuild in a new directory. Count freed blocks only after checking the filesystem.

Use `consolidate-edge.sh BASE_IMAGE PUBLIC_TREE REVISION NEW_IMAGE` with a fixed, tested Caddy image and a staging tree containing staff and superadmin assets. Include prior cached chunks needed by active clients and retain the download mounts. The new image adds one layer to the base even after repeated releases. Verify its asset hashes and production health before retiring the previous image. This limits layer growth. It does not reclaim retained images or replace external backup storage.

### Idle API builds

Run `python3 archive-builds.py` for the candidate list. With `--apply` the job serialises with deployments, archives idle untracked API build outputs older than two days in each release root and checks the archive against the original files before removal. Restore with `tar -xzf archived-api-build.tar.gz` in an empty recovery directory. Storage monitoring uses a 30 GiB target. A blocked scheduled sweep retries after two minutes.

### Compact web releases

For every portal release build a clean base from the exact running image using
`edge-runtime.Dockerfile` with RUNTIME set to that image. Compare the Caddy
binary and module list with the live server. The compact image runs as UID and GID 10001. Before switching an existing site, stage private copies of its data and
config volumes with that ownership, verify certificate access and test the
listeners in isolation. Keep the original volumes with the rollback image.
Static files must be readable and parent directories traversable by UID 10001. Refresh this Dockerfile when
the pinned runtime changes. Use `compact-edge.py CONTAINER NEW_DIRECTORY RECEIPT...`
with the configured number of previous sealed release manifests. It reads
only the listed assets and public download sidecars. Overlay the two new
dist trees and check every file hash in the candidate image. Keep existing
rollback images intact. Never recursively copy the live /srv tree for testing.

Hand off only closed, disposable test directories by atomic rename into
/srv/hotelqr-provisioning/completed-workspaces/NAME.ready. The directory must be root
owned, free from open files, links and mounts, and below 512 MiB. Never hand off
live sources or production data. HOLD blocks retirement. Install retire-workspace.py
and a root-only box SSH wrapper in /usr/local/libexec/hotelqr-completed.
The hourly timer respects the testing cleanup switch. It encrypts to the recovery
recipient and an ephemeral key, reads back the remote copy and verifies each
file before removal. Keep the recovery key separately. To restore, verify the
SHA-256 in the archive name and decrypt the archive to an empty directory.
