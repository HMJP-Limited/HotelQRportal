# LadyLynx POS | RC48.182 operating notes

## Storage

QR Admin → Server Resources estimates the time to the 5 GiB reserve from the earliest and latest samples. A release or cleanup can distort that estimate. The packaging preflight checks the destination, cache and temporary filesystem for 6.5 GiB before starting. Reserve additional capacity for overlapping jobs. Existing installer retention protects assignments and the rollback set.

## Archive and restore

Run the command from single/ with Node 22 and the API dependencies installed. Use a private profile outside the repository. Supply a raw 32-byte key in a separate access-controlled file. Escrow it independently before archiving anything irreplaceable. Use a separate profile and prefix or bucket when changing keys. The digest names refer to the plaintext. Use a dedicated private temporary filesystem with space for at least three copies. Keep the profile, key and storage credentials out of logs and tickets.

```json
{
  "keyFile": "/run/secrets/archive-key",
  "stores": [
    { "directory": "/mnt/independent-archive" },
    { "bucket": "example-backup", "region": "us-east-1", "endpoint": "https://storage.example.org" }
  ]
}
```

Verify the independent mount before using a directory. For S3, use the operator's SDK credential chain and an endpoint supporting conditional writes. Test a disposable file and retrieval before enabling a schedule. The command handles individual, nonempty files within the single-object PUT limit.

```sh
node apps/api/vault.mjs save /secure/profile.json before.dump
node apps/api/vault.mjs verify /secure/profile.json before.dump "$DIGEST"
node apps/api/vault.mjs restore /secure/profile.json new-check.dump "$DIGEST"
```

Save and verify require every destination to pass. Restore tries each destination and refuses to replace an existing file. Keep a separate digest inventory. Restore database dumps to a disposable instance and compare critical records before a recovery decision. The utility never replaces the running database, retires releases or changes device assignments. The release does not provision storage or schedule off-site transfers.

## Workforce controls

Use the illustrated guide from the library for the new forms. Delegate recruitment and welfare preparation separately from HR approval. Property comparisons require current group administrator scope for each other property and show lifetime record counts. The local insights grant does not open another property.

The attendance page must already be loaded and signed in. Geolocation requires a secure origin and device permission. The browser signs the employee reference, local clock and reported location. These signals cannot prove physical identity. Reconnect promptly and submit saved evidence within seven days. Local storage holds location data until submission. Use a dedicated, access-controlled profile. HR verifies evidence before entering worked hours. A replacement profile needs a new registration.

Cycle calculations support approved hours, distinct worked dates or fixed amounts. Review deductions separately. These are independent calculations with no automatic transfer, tax filing or monthly adjustment. Never release the period amount a second time through monthly payroll. POS commission uses eligible direct sales and excludes split sales. Check later refunds separately. Gateway quotes compare the full original run. Resolve outstanding transfers against the original references before considering a new route.
