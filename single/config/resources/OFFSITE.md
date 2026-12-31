# Offsite publication and recovery

Use the pinned Storage Box identity through the service credential directory. The public update container has no SSH key. The signed installer names, installed versions and assigned update targets stay unchanged.

1. Stage signed EXEs by digest with their approved .name files on a memory-backed build volume. Stage Android packages using the approved product filename.
2. Run box-publish.cjs on this directory to upload into the private Storage Box and compare remote SHA-256 values. Existing mismatches stop publication. Run again with --activate after signing and installer tests. Only pointers and approved names are written to the origin.
3. Start hotelqr-box-origin.service before switching the update origin. Check the manual link and the updater link against the original signed digest. Archive signed envelopes separately. Do not change targets when publishing.
4. For recovery, fetch the inventory JSON by its digest, validate it, retrieve each digest from the sha256 directory and compare size and SHA-256 to the independent release manifest. Recreate approved pointers only for active releases. Retiring a pointer leaves the offsite archive intact.
5. The relay verifies bytes in bounded temporary memory before serving. During a Storage Box outage downloads return a retryable failure. Existing apps continue to operate. Monitor failed downloads and test recovery from an independent host.
6. Run the encrypted database backup worker before deployment. It streams the dump through age, verifies the SFTP read-back and applies retention only after success. Keep recovery keys outside production. Restore to an isolated database and compare ledger counts before cutover.

## Signing backup and Android cutover

Use the backup manager to test and activate Hetzner and confirm a remote readback. Preserve any historical encrypted signing archives on the Storage Box first. Install hotelqr-backup-offsite.conf as a systemd drop-in on the backup manager, reload systemd and restart the manager between backup jobs. Run another scheduled-provider check manually. Its private temporary directory vanishes at restart. Remove this override before any deliberate return to local-only recovery.

Keep a signed Android package's published filename and checksum sidecar. Add its digest to the staff site download map after remote verification. Verify the public response type, size and SHA-256 before retiring old mounts. Never publish QA or held inventory. Retain the prior container and configuration through rollback testing.

### Independent image recovery

Export a single immutable image with docker image save on an authorised host. Encrypt the stream with age to the recovery recipient before copying it to the recovery directory on Storage Box. Record the encrypted SHA-256 separately. Never upload an unencrypted image.

On the recovery machine use a disposable, empty Docker daemon with no production network or mounts. Run verify-image.py with --image (full sha256 ID), --remote (relative recovery path), --digest (encrypted SHA-256), --identity (recovery key file), --transport (pinned Storage Box SSH wrapper accepting cat and the remote path), --scratch (temporary directory) and --socket (absolute dedicated daemon socket). No image is executed. Destroy that disposable daemon after verification. The independent operator must review the returned JSON against the release inventory before installing it as root, mode 0600, under /var/lib/hotelqr-resources/verified-images/ followed by the image ID without its prefix and .json. Never accept unauthenticated receipts. The retirement job also checks age, references, holds and recency. No receipt means no retirement.

Closed disposable test workspaces use a root-owned .closed-for-retirement file containing the directory basename. Only mark retired, independent test data. Wait for inventory refresh and the idle period, then approve in QR Admin. The hourly service rechecks identity, open files and every restored byte. Inspect workspace-log.jsonl for the archive location.

For automated Docker verification install recovery-worker as /etc/hotelqr-image-recovery/worker (root, 0700) with a pinned recovery host alias in the adjacent ssh_config. Install recovery-check and verify-image.py on the dedicated host. Provision an empty disposable daemon for every call, a read-only Storage Box transport and the recovery key there. Restrict SSH to the check command. The production host retains images until a matching recent receipt arrives.

Use isolated-job.sh with BUILD_VOLUME pointing to disposable build storage. The QR Admin workspace budget limits transient output. Reuse the same read-only dependency tree for identical lockfile, runtime, platform and native dependency versions. Never remove linked inputs. Keep the peak usage JSON with release verification records.
