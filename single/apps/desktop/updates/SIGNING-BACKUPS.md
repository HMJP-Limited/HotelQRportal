# Windows POS signing backups

## QR Admin

Open **Software & Devices → Backup Settings**. This page protects the Windows signing identity only. The hotel owner signs in and completes MFA for changes and manual jobs. A local encrypted copy is always kept. The signing keys and the recovery secret never pass through the browser.

1. Choose a provider. Give the backup account access to a dedicated private folder or bucket. Enter a relative folder such as `HotelQR/Signing`. A blank secret retains a previously saved credential for the same account and endpoint.
2. Save settings, then choose **Test connection**. A random disposable file is written, read back and removed. Any settings change invalidates the previous test.
3. Choose **Make active** and confirm. The server verifies the local archive, writes the encrypted file if missing and checks its contents remotely. The previous destination stays selected if verification fails. Switching or removing settings keeps old backup files in place. To edit an active account, first activate another destination or Local only.
4. Choose **Back up now** or set a daily, weekly or monthly schedule. Times use Africa/Lagos. Monthly runs use days 1–28. After downtime the scheduler catches up once. Pausing also suspends scheduled local recovery checks.
5. Check **Backup history**. The latest 250 events show completion, actor, destination, verification outcome and the archive digest when available. Preserve the digest independently. An unchanged key set reuses the verified archive.

| Destination            | Connection requirements                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Hetzner Storage Box    | Enable SSH, use the account hostname, SFTP port 23, verified public host key and backup account password.         |
| Hetzner Object Storage | Use an existing bucket, its location, access key ID and secret key. The S3 endpoint is derived from the location. |
| OneDrive               | Use `rclone authorize "onedrive"` and the selected drive ID and type.                                             |
| Dropbox                | Use `rclone authorize "dropbox"`.                                                                                 |
| Google Drive           | Use `rclone authorize "drive"`.                                                                                   |
| SFTP                   | Use a public host, port 22, verified server host key and password.                                                |
| FTP over TLS           | Use explicit TLS on port 21 or implicit TLS on port 990 with a trusted certificate. Plain FTP is blocked.         |

Run OAuth commands on a trusted workstation. Use the same rclone client configuration as the server. Enter only the resulting token JSON in the masked field. Keep tokens out of tickets, chat, logs and screenshots.

## Host operations

Use `hotelqr-backup-manager.service` for scheduling and `hotelqr-signing-backup verify` for an independent local restore check. The legacy timer and CLI remote selection are separate and must stay disabled while the broker is in use. The default schedule is 03:15 Lagos. The API needs the hotelqr-broker supplementary group and a read-only mount of /run/hotelqr-backup. Only the server's pinned property may use the broker. Keep the property file, encrypted settings and settings key root-only in /etc/hotelqr-signing-backup. The isolated hotelqr-transfer identity runs /usr/local/libexec/hotelqr-rclone with temporary files on tmpfs. For a service rollback stop the broker and re-enable the old local verification timer while restoring the previous API and edge images. Reconfigure remote destinations through QR Admin after recovery.

## Independent recovery

The encrypted .tar.gz.gpg archives are in /var/backups/hotelqr-signing. The archive contains encrypted keys and their signing passphrases. The separate random GPG recovery secret is stored locally under /root/.local/share/hotelqr-escrow/20261218.pos.recovery. Never upload that recovery secret alongside the archive. Transfer it separately to a hotel-controlled offline password vault or encrypted removable drive under dual custody. Protect the root authority separately from the release server. This step requires a hotel custodian. Same-host copies alone cannot recover from loss of the server.

On an isolated, trusted recovery computer, verify the encrypted archive digest against the independent IT record. Decrypt with GnuPG into a protected temporary filesystem using the separately held recovery secret. Check the contents and key pairs before re-enabling signing. Restore the restricted root.key and root.pw to the escrow area. Restore the remaining files to the signing directory with owner-only permissions. Recreate the passfile symlink to sign.pw. Run the verification command and test a signed pilot release before publishing. Retain the previous signing identity and archive during certificate rotation. Do not remove the only working copy.

### Managed Storage Box identity

A server operator can provision a key-backed Hetzner destination. Store a root-only (0600) JSON file named `hetzner-identity.json` in the broker settings directory with the exact verified `host`, `user`, `hostKey` and absolute `identity` path to the protected SSH key. Set the Hetzner credential to `@managed-hetzner-key` and run the connection test. Leave the password blank on later folder edits to retain the binding. The broker checks the server, account and host key before handing a temporary copy to the transfer process. Do not put private key material in the form. Saving or testing does not change the active schedule or create database backups.
