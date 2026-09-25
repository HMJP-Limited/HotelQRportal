# Backup and restore runbook

The fleet overlay uses WAL-G 3.0.9 for continuous WAL shipping and a nightly physical base
backup. It also uploads a compressed logical `pg_dump` into daily, weekly, monthly, and
annual retention classes.

## Encryption and retention

- WAL-G encrypts data client-side with a generated 32-byte libsodium key and also requests
  S3 server-side AES-256 or KMS encryption.
- Logical dumps require S3 server-side AES-256 or KMS encryption. For AWS, keep the sample
  `aws:kms` setting and use a hotel-backup KMS key. Prefer an instance role over static
  access keys.
- Apply `bucket-lifecycle.json` to the dedicated backup bucket. Its object-tag rules retain
  daily dumps for 7 days, weekly dumps for 35 days, monthly dumps for 370 days, and annual
  dumps for about 6 years. Logical dumps use PostgreSQL's compressed custom format.
- Enable bucket versioning, deny unencrypted uploads in bucket policy, and use Object Lock
  where the provider and financial-retention policy require immutability. Lifecycle rules
  are not a substitute for an immutable copy.
- WAL-G PITR objects are intentionally not deleted by the logical-dump lifecycle. Define a
  separate, restore-tested WAL-G retention procedure before pruning a base-backup chain.

The application also creates a purpose-built annual financial archive through the privacy
worker. Configure `FINANCIAL_ARCHIVE_S3_BUCKET` as a versioned bucket with Object Lock
enabled before the first upload; the worker requests AES-256/KMS encryption and GOVERNANCE
retention through the property's `financialRecordDays`. On startup it idempotently catches
up the prior completed calendar year, and thereafter runs every 2 January. Property admins
can inspect integrity hashes/retention dates and trigger a completed year from the Catalog
screen. This archive complements operational database backups; it does not replace restore
drills or WAL retention.

Example lifecycle installation:

```sh
aws s3api put-bucket-lifecycle-configuration \
  --bucket "$BACKUP_S3_BUCKET" \
  --lifecycle-configuration file://config/backup/bucket-lifecycle.json
```

The backup service waits for PostgreSQL, creates a WAL-G base backup, creates the logical
dump, uploads each due retention copy, and tags it. A failed upload exits the current
process so the failure is visible to Compose and the fleet dashboard; the next container
attempt follows `BACKUP_RUN_ON_START` and the configured local schedule.

## Quarterly point-in-time restore drill

Never run a drill against the production data volume. Use an isolated host, dedicated named
volume, and dedicated Docker network with a unique internal DNS name.

```sh
docker volume create hotelqr_restore_drill
docker network create hotelqr-restore-drill

docker run --rm --env-file hotel.env \
  -e RESTORE_TARGET_DIR=/restore/postgres \
  -e RECOVERY_TARGET_TIME='2026-08-30 12:00:00+00' \
  -v hotelqr_restore_drill:/restore \
  "$HOTELQR_BACKUP_IMAGE" hotelqr-restore-prepare

docker run --rm --name hotelqr-restore-drill \
  --network hotelqr-restore-drill \
  --network-alias hotelqr-restore-postgres \
  --env-file hotel.env \
  -e PGDATA=/restore/postgres \
  -v hotelqr_restore_drill:/restore \
  "$HOTELQR_BACKUP_IMAGE" postgres -D /restore/postgres
```

Run verification clients on `hotelqr-restore-drill` and connect to
`hotelqr-restore-postgres:5432`; do not publish the restored database to the host.

`hotelqr-restore-prepare` refuses any target outside `/restore` and refuses a non-empty
target. It fetches the latest base backup, installs `restore_command`, adds
`recovery.signal`, and optionally sets `recovery_target_time`.

For the drill evidence:

1. Choose a recovery time after a known marker row was committed and before a later marker
   was committed.
2. Wait for PostgreSQL to promote, then prove the first marker exists and the later marker
   does not.
3. Record hotel ID, source backup name, target time, first/last WAL segment, duration,
   PostgreSQL/WAL-G versions, verifier, and result in the incident system.
4. Separately download the newest logical dump, run `pg_restore --list`, restore it into an
   empty database, and compare critical table counts.
5. Stop the drill container and remove the dedicated drill volume only after evidence is
   captured.

Run this quarterly on a randomly selected hotel and after any backup image, bucket policy,
KMS key, PostgreSQL major-version, or WAL-G change.
