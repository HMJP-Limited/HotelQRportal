# Windows POS releases from RC21

## Repair from RC35 onwards

Signed Standard and Legacy installs include an offline repair tool for that edition. An automatic update installs it too. The updater itself stays running during a silent upgrade. Repair is optional and never runs as part of routine checkout or startup.

1. Finish the shift, sync orders and review any pending print jobs in every profile. Wait for any update or recovery to finish.
2. On Home or an empty order, open **POS terminal → Repair updater**. Confirm **Close POS and repair**. If the app will not open, close POS in all sessions and choose **HotelQR Updater Repair** from Windows Start.
3. Have an administrator approve the Windows prompt and verify the hotel CA fingerprint with IT. Confirm the repair. The tool checks the installed edition, registered service location and signed payload. It restores the previous binary if starting the replacement fails.
4. Reopen POS as a normal user and choose **Check for updates**. No new terminal approval is necessary. Use QR Admin diagnostics to confirm the service is reporting.

If the signed tool is missing, damaged or from a different version, reinstall the matching full setup. The separate QR Admin download supports RC26 through RC35 as a fallback. A missing service registration requires full setup.

For release testing, run the extracted helper with `/verify` and compare the embedded updater with the signed service for that package. Exercise cancellation, pending work, administrator approval and service startup on a Windows test terminal before a fleet rollout.

## Diagnostics and older installations

Use **Software & Devices → Software Updates**. For an approved Windows terminal, open **View failure log** or **Diagnostics**. The owner can download the selected report or confirm **Run diagnostics** with MFA. A request expires after 24 hours. The updated service picks it up on the next successful check, including checks initiated from the app. It checks the machine certificate stores and up to two cached installers. A missing cache is normal before the first download.

For a managed computer running RC26 through RC32, install the new service before relying on failure reports. A silent application update preserves the running service. Historical failures from older services cannot be reconstructed remotely.

1. Finish transactions and printing. Sync and close POS in every Windows session. Let any active installation or recovery finish.
2. Download the signed repair utility from Software Updates. Check the file SHA-256 against the release record and verify the publisher. Confirm the CA fingerprint below with hotel IT before accepting machine-wide certificate trust. Stop on a mismatch.
3. Run as administrator. Repair detects the installed edition, checks the registered service location and replaces only the updater. It restores the prior service binary if startup fails. If prerequisites or the existing service are missing, use the matching full interactive setup.
4. Run diagnostics. If nothing arrives, check terminal approval, network access, the HotelQRUpdates service and its local log. An unapproved terminal cannot upload. Check the diagnostic result before approving a fresh assignment for the appropriate edition. Retry retains the current target. Start with one till and verify the new installed version in QR Admin before expanding the rollout.

Only structured updater events are sent. They contain time, version, job or diagnostic request ID, stage, installer digest and numeric results. The service queues up to 128 reports locally, sends up to eight per cycle, and discards reports older than 30 days. The API deduplicates reports by terminal and ID. The owner sees the latest 100 reports within 30 days. Diagnostics have no authority to install software or change a terminal's approval.

Build the repair package on the signing host with `bash updates/build-repair.sh STANDARD_SERVICE LEGACY_SERVICE OUTPUT_DIRECTORY` from apps/desktop. Pass the two signed HotelQRUpdates.exe files extracted from their respective builds, in that order. Verify timestamps, compare the embedded resources with the two release services, and run the package with `/verify` before publishing. Deploy migration `20261220190500_pos_diagnostics` and the API before distributing the new service.

## Hotel IT

- Install the signed all-users package once per computer. Extract the entire setup ZIP, verify its digest against the independently supplied release checksum and run Install-HotelQR.cmd as administrator. It checks the three files, installs the private code-signing root and publisher in the machine stores, validates Authenticode and the timestamp, and starts the interactive installer. Trust only on managed hotel computers. Removing POS does not remove machine trust.
- For RC21 the root certificate SHA-256 is `d2e9fb3aa5099c1fec02c9bf56baca838b744b343091354fc31e2e6fe68b63bf`. The publisher certificate SHA-256 is `d06f9866ec0d924aaa81c0204306fe243b214363913ce9e7dd6bd466bc71aa84`. An administrator can distribute both through managed Windows policy. End users should never receive private keys.
- Use Windows x64 with .NET Framework 4.8 and Windows PowerShell. Keep clock synchronization enabled. Allow outbound HTTPS to staff.ternopildew.ltd.ng and updates.ternopildew.com from the machine account. The update service uses direct connections. Keep enough free space for both installers and the expanded app.
- A new till requires approval in POS Terminals. A shared computer should have one approved hotel. The service refuses ambiguous registrations. Upgrading in place preserves registration. Uninstallation removes it.
- Under **Software & Devices → Software Updates**, wait for the installed version, choose the signed release and installation timing, select eligible computers and confirm with owner MFA. Start with one pilot. Review Update History and log in before expanding. Publishing alone never authorizes installation.
- Default check-in is 30 minutes. Use Update Policies for the hotel-local window (default 02:00–05:00). The service can stage packages earlier. As soon as safe bypasses the time window only. Reconcile shifts, clear print issues, sync pending work and close POS in every Windows session. Leave Windows running. The update service does not start a cashier session.
- Pause before installation if needed. Use Roll back to restore the previous verified release. Both versions must be eligible and catalogued. A roll back affects installed files only. It leaves payments, orders, device identity and operator data intact. Use backward-compatible server and local data migrations.
- On failed file verification after installation, the service uses its recovery record and checked prior package. An interrupted update is retried as a restore when the service restarts. A successful installation check verifies version and payload hashes. A cashier sign-in still belongs in the pilot acceptance test.
- Check **Update History**, the Windows **HotelQRUpdates** service and `C:\Program Files\HotelQR Updates\update.log`. Investigate before retrying. If repair is needed, close all sessions and use a known-good signed all-users installer interactively. Preserve the existing registration and profiles. Keep a copy of the previous release.

## Release operator

1. Deploy migration `20261218001000_pos_updates`, the matching API and QR Admin. Keep release publication separate from rollout authorization.
2. Use a protected build environment. Set HQR_SIGN_DIR for signing as described in the desktop README, including the public root, publisher certificates and manifest public key. Set HQR_TIMESTAMP_URL to an approved HTTPS RFC 3161 service. Install Mono mcs and set HQR_NET48_REFS to the Windows .NET Framework 4.8 reference assembly directory. Never compile against Mono runtime libraries. Use a fresh OUT_DIR for every version.
3. Build from apps/desktop with `bash build.sh`. Verify the installer, application, device helper, service, timestamps and extracted payload hashes. Run the tests on an isolated property. Prepare the setup folder with the installer and `node updates/bootstrap.cjs /path/to/installer.exe /path/to/setup`. Do not distribute any signing directory.
4. Sign and stage the release with `node updates/release.cjs "$OUT_DIR" pilot "Release notes" "$ARTIFACTS"`. Use the separate encrypted RSA signing key with manifest.pub, manifest.key and manifest.pw. Release candidates must stay on pilot. Treat publish.cjs and Update-HotelQR.ps1 as pre-RC21 tooling.
5. Verify the SHA-256 via the public URL and compare it with the signed metadata. Register the envelope with an authorized database operator using bound parameters for version, contents of release.json as JSON, and property UUID in `INSERT INTO pos_releases (version, envelope, "propertyId") VALUES ($1, $2::jsonb, $3)`. A null property publishes to every hotel. Never reuse a version for a different payload. Check Release Management before approving.
6. Retain the source and recovery releases. Renew manifest signatures ahead of expiry (maximum one year). The RC21 manifest expires 18 December 2027 UTC. The pinned certificate expires 17 December 2028 UTC. Schedule a supervised interactive service upgrade before changing the signing keys or publisher. Silent updates retain the running verifier. Keep the CA offline and restrict release signing access. Back up keys and credentials separately.
7. For withdrawal, pause rollout, remove affected releases from the catalogue once safe recovery is available, remove affected origin files and purge their exact URLs from the CDN. Never overwrite content-addressed URLs.

## Cloudflare Tunnel

Use a public hostname of updates.ternopildew.com with the path blank and service HTTP to hotelqr-updates:8080 on the shared Docker network. Keep the public connection HTTPS-only. Run origin.cjs as a non-root service with a read-only /artifacts mount. No public host port is required. Allow machine GET and HEAD requests to /health and /windows/<lowercase-sha256>.exe without a browser challenge. Do not mount the signing directory. Health returns HotelQR Updates OK. The separate device check-in API at staff.ternopildew.ltd.ng/api/v1/staff/pos-updates controls assignment. No Cloudflare token goes into the installer.

See [signing backup operations](SIGNING-BACKUPS.md) for destination selection and recovery.

### Portal downloads

Allow GET and HEAD on `/downloads/<lowercase-sha256>/<filename>` for staff downloads. The final path component must match the published name exactly. Existing `/downloads/<lowercase-sha256>.exe` links remain valid. Publish the release tool's matching `<sha256>.name` file next to the executable. It supplies the version, edition, supported Windows versions and architecture in the browser's attachment filename. A missing or invalid name disables that manual download. For the separately signed Legacy Auto Setup, publish its own hash and matching setup filename and pin the embedded payload hash in QR Admin.

Keep the machine update and recovery path on `/windows/<lowercase-sha256>.exe`. Only the signed inner Legacy update belongs in the rollout catalogue. Never assign Auto Setup as an unattended upgrade.

### RC28 terminal workflow

Open **POS terminal → Check for updates**. An unassigned pilot can use **Request update** to ask the owner for the latest eligible release. After a failure, use **Request retry**. Requests are recorded once for the current terminal and release and do not assign, resume or retry an installation. The hotel owner must approve a rollout or retry in QR Admin under **Software Updates**. Staff see the approval when they refresh or while the request dialog polls.

Use **Start update** on an approved release to wake the Windows service. If a scheduled check already started the download, follow its progress. The service verifies the installer and the recovery copy before **Close POS and install** appears. Finish the active till shift, resolve pending prints, sync saved work and close all other POS sessions. Windows rechecks approval and the maintenance window before installation.

For a failed RC26 or RC27 service, record the last staging error from `C:\Program Files\HotelQR Updates\update.log` before repair. An interactive all-users installation updates the machine service. A silent rollout retains the existing verifier. Only the RC28 service and later report the failure category to QR Admin. The staff host provides a secondary GET and HEAD path at `/api/v1/staff/pos-updates/files/<sha256>` to the same signed files. It requires the edge container and hotelqr-updates to share a network.

### RC30 unattended maintenance

RC31 includes the RC30 changes and waits for an explicit restart helper readiness message before unattended closure. Choose RC31 for new installations. RC30 can remain closed after an update. Reopen POS manually in that case.

1. Approve an edition-matched target per PC in QR Admin. The default window is 02:00–05:00 in the property time zone. "As soon as safe" only bypasses the time window. Leave Windows running and online. No staff session is required for the Windows service.
2. Before RC30, finish work and exit POS once. Earlier applications cannot display the RC30 countdown. Machine-wide silent upgrades preserve the running verifier. An interactive RC30 installation by IT gives the new service byte progress even when POS is closed. With older services, the RC30 app can also report partial download size while open.
3. Starting with RC30, the app checks that it has the exact staged release, that the service checked in recently and that the server permits installation. After two minutes without input, a clean sign-in screen, Home or empty order can show a one-minute countdown. Postpone delays another countdown for 30 minutes. Drafts, modal dialogs, other workspaces and print reviews require attention. Check pending work in every Windows profile.
4. The interactive app starts a user-level waiter before closing. It returns to fresh sign-in after the installer finishes, including a successful recovery. The waiter also returns to sign-in if installation never starts after four minutes. It never launches over a recovery or an installation and expires after 30 minutes. If POS was already closed, it stays closed. An unattended reboot does not sign anyone in.
5. The latest explicit print report for each operator on each PC supersedes older session counts. RC30 also protects unresolved jobs in the local profile. Check the paper before marking an output reviewed. Pending payments and sync records are never discarded.
6. QR Admin shows transient progress and blockers from the current job. Download percentage measures the target installer. Windows separately verifies the recovery copy. Service restarts may temporarily clear progress hints. They cannot change deployment approval.
