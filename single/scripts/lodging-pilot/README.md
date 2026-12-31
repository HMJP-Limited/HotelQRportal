# Lodging migration rehearsal and recovery

Use the installation's supported backup process. Record the build revision, migration history, staff release targets, device versions and last contact separately. A database restore does not prove recovery of binaries, external files, provider credentials, encryption keys, cluster roles or device enrolment. Keep these under the site's restricted recovery procedure.

## Two independent trials

Restore the same consistent backup into two isolated PostgreSQL databases without external integrations. Deploy the candidate migrations on each. Use the local PostgreSQL service configuration for the restored databases. Run from the single directory.

```sh
umask 077
psql -Xq -d trial1 -f scripts/lodging-pilot/rehearse.sql >first.csv
psql -Xq -d trial2 -f scripts/lodging-pilot/rehearse.sql >second.csv
python3 scripts/lodging-pilot/compare.py first.csv second.csv
python3 -B scripts/lodging-pilot/test_compare.py
```

Each rehearsal inserts a property-scoped mapping twice under a reserved negative revision, compares all rows with the source projection, exports aggregate amounts in minor units, then rolls back. The comparator fails on different grouping keys, counts, amounts, exception counts or content fingerprints. Review each property independently. Matching exceptions still need investigation. Never add the ledger to deposits or outstanding debt. Never infer external balances from an empty table.

## Pilot procedure

1. Under QR Admin → Booking & Room Management → Pilot and continuity, assign a fallback owner, record approval and pause. Publish only within an authorised window. The pause creates an immutable baseline. The existing workflow remains in force until explicitly changed.
2. With workspace configuration and pilot export authority, authenticate and download the restricted JSON. Check all exceptions and amounts against independent sources. Use room inventory for verification and approval. Confirm guest identities and departure dates with the desk. Never derive names from digests. Only approved document links are included. The file contains no scan payloads.
3. After reconciliation, publish Reception only with a new evidence reference. The writer flag does not authorise sale. Keep room activation and individual task permissions under separate control.
4. To rehearse fallback, pause again, export and reconcile changes by property, revision and sequence. Each export includes the cumulative change register. Use the sequence to deduplicate. Compare source records by table key and use the protected original records for full reconstruction. The register contains selected fields for reconciliation and cannot replace a full backup. Amounts in the mapping are minor units. The majorTotal field on control changes is in major units.
5. Record management approval before resuming reception or selecting Legacy fallback only. A new pause requires another export. Do not overwrite later bookings or verified payments. Writer controls apply to lodging, not general POS trades. Recovery and opening-data sign-off remain hotel responsibilities.

## P08-06 through P08-10

Run `bash scripts/lodging-pilot/power-drill.sh` on a Docker test host with PostgreSQL 17 Alpine. It creates a disposable, network-isolated container, interrupts the database while one synthetic write is open and restarts only that container. E001 must survive, E002 must roll back and then replay once, and E003 must conflict. The script removes its own volume. This measures database restart only. Verify site power, disconnected clients and external backups separately.

Use a migrated, isolated database with a name ending in `_test` for the API integration suite. The foundation tests cover competing holds and expiry. Shift stock covers last-unit contention and repeated voids. Android offline finance covers bank evidence, duplicate reconciliation and revocation. For a restore exercise, snapshot after posting the synthetic POS batch, restore into a separate offline database and resubmit the same batch and review identifiers. Compare payment count and minor units before and after two retries.

Run the staff-workspaces Playwright tests for reception, department print, order parity, hotel operations and shift stock on both profiles. Use a synthetic runner, an authorised print lead and a legacy manager without extra duties. Retain build IDs and sanitised results. Require physical paper inspection, device recovery and hotel authorisation before cutover.

### 31 December 2026 pilot evidence

See [the 19-case register](p08-06-10.csv). Runtime 3d1d11e6 retained the existing writer. No site activation or client release was requested by these tests. Seventeen isolated cases passed. Keep R10 and F07 open. A foreign finance actor's download was refused by the reporting service, but querying the target property's audit count before and after showed no new entry. Check the separate denial trail before acceptance. Witness one complete QR order through room transfer, fulfilment and marked physical reprint.

Across runs, 585 distinct API integration cases passed. The initial run had 510 passes, nine database naming guard failures and one missing POS fixture. All 73 guarded cases passed on a disposable database ending in `_test`. Signed Standard and Legacy manifests covered the remaining POS case. The new room-night race adds one case. All 150 tests in the three changed integration suites passed. Both Playwright profiles passed 38 checks in total after separating print lead access from a stored legacy manager identity. No extra grants were applied.
