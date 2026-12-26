# HotelQR database recovery

QR Admin → Software & Devices → Backup Settings manages PostgreSQL separately from Windows signing. The server-bound group administrator must reauthenticate for changes. The dump covers the complete hotelqr database including all properties. Keep this control bound to the deployment administrator. External objects, cluster roles, server configuration and signing material need separate recovery plans.

## Provisioning and verification

1. Install age, OpenSSH client, Python 3.11+ with timezone data and the dependencies of the signing backup broker. Verify the production container and database identifiers in hotelqr_database.py. Provision the hotelqr-transfer service user and the broker's property and hetzner-identity.json binding under /etc/hotelqr-signing-backup with a pinned Ed25519 host key and root-only SSH identity. The recovery key and SSH login key are different.
2. Generate a dedicated age identity with age-keygen on a secure workstation. Keep the private identity in a private, unshared Dropbox folder with independent recovery access. Verify a separate download. Use age-keygen -y on the identity to produce database-recipient.txt and install only that public recipient into the broker configuration directory. Never send the secret to Hetzner, the browser, a repository or a log.
3. Install hotelqr_database.py next to /usr/local/sbin/hotelqr-backup-manager before updating the broker from backup_manager.py. Install both hotelqr-database-backup units in /etc/systemd/system and reload systemd. Restart the broker when idle. The scheduler only requires the public recipient. It uses a private 2 GiB temporary filesystem for the encrypted dump and readback. Monitor archive growth and available memory before increasing capacity.
4. Before enabling the schedule, perform a supervised initial dump using hotelqr_database.create(snapshot) from a trusted root process. Supply an exported PostgreSQL snapshot from an open read-only repeatable-read transaction. In that same transaction run database-compare.sql with psql -XAtq -v ON_ERROR_STOP=1 and save stderr as the protected comparison manifest. Use UTC on both connections. Keep the transaction open through the dump. Save the returned archive metadata and verify the restore below.
5. Only after matching the manifest, use the module's state(write=True) context under the administrator account to append the returned metadata once to copies and set restore with at (ISO timestamp), key (identity_id) and tables (verified count). Record escrow with key and at only after independently retrieving and verifying the private Dropbox copy. These attestations are server-only. Never discard an older identity while any retained archive still requires it.
6. Enable hotelqr-database-backup.timer with systemctl enable --now, then select the schedule in QR Admin. Time is Africa/Lagos. A missed slot runs once on recovery. Scheduled failures retry three times at 15-minute intervals. Investigate failures using QR Admin history and journalctl -u hotelqr-database-backup. A manual job is picked up within about a minute.

## Restore drill

Use a clean isolated PostgreSQL 17 instance with the required roles, extensions and an empty hotelqr database. Disable networking, background workers and outbound notifications. Verify the target independently. Never run a drill against production.

1. Download the selected .dump.age archive over host-key-verified SFTP from TernopilDew/HotelQR-Database under the property UUID. Compare its SHA-256 with the recorded verified digest. Retrieve the matching private age identity separately from private Dropbox into a protected temporary directory. Confirm its public recipient matches the recorded identity before decrypting.
2. Set ARCHIVE and KEY to local file paths and DRILL to the disposable container name. Run in Bash.

~~~bash
set -euo pipefail
umask 077
age -d -i "$KEY" "$ARCHIVE" |
  docker exec -i "$DRILL" pg_restore --exit-on-error -U hotelqr -d hotelqr
docker exec -i "$DRILL" psql -XAtq -v ON_ERROR_STOP=1 -U hotelqr -d hotelqr \
  < database-compare.sql 2> restored-rows
cmp snapshot-rows restored-rows
~~~

3. For a supervised drill, require exact agreement on counts and sorted row digests across every public table. For an ordinary recovery without a same-snapshot manifest, validate application migrations, sales, payments, reporting totals and business cutoffs independently. Record results and destroy disposable resources and temporary key material. Require a separate cutover decision before serving a restored database.
4. Each successful upload is read back and checked before publication. Pruning happens only after success. It only targets tracked archives past retention and checks the three most recent verified names on storage first. Untracked archives, other directories and pre-launch copies are outside this policy. Protect the broker metadata separately for recovery of schedules and history.
