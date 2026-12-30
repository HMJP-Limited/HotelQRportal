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
