# LadyLynx POS RC48.86

## Opening certification

Installing the release leaves hotel activation and terminal assignments unchanged. The readiness report describes the hotel's evidence. A successful software deployment does not certify the books.

1. In Accounts, choose the entire property and open **Opening certification**. Use the last completed business day in the hotel's time zone. The seven dates shown include that day.
2. Resolve each failed check at its source. Post a verified opening journal, map accounts, check menu costs and routing, register suppliers and storekeepers, and countersign physical openings. Complete seven consecutive days of parallel accounting and stock reconciliation. Never fill missing costs or counts with estimates to pass a check.
3. Use **Review statements** to open the matching date range. Reconcile outstanding bills, bank exceptions and ledger discrepancies. Submit the period for independent approval. A different period's approval cannot satisfy the check.
4. Return to **Opening certification** and refresh. Export the **Readiness PDF** for the review record. Check dates, references and control totals before signing. A changed ledger, count, statement review or signer eligibility can require fresh approval.
5. Accounts certifies, another authorised manager reviews and a third authorised owner activates with identity verification. Management can return the review before activation. Keep the reference for the signed snapshot. A later report for a different date does not replace that snapshot.

The API enforces property scope and duties on each action. A stock-only role sees the stock checks. A count-only session cannot sign off. A stale page must be refreshed before retrying.

## Desktop delivery

Open **QR Admin → Software Updates**. Filter **Deployment overview** to compare each terminal's reported version, assignment, eligible release and rollback. Check connectivity separately. Investigate failed jobs, missing packages and holds before issuing a new assignment. A published download alone does not install an update.

Use Standard on supported x64 Windows 10 or 11 terminals. Legacy Auto Setup is for the Windows 7 SP1 x64 compatibility pilot. Keep the internal Legacy update package available. Verify file sizes, SHA-256 and signatures against the release record. Retain previous installers and honour the retirement grace period.

## Deployment maintenance

- Build both portals and the API from the same revision. Reuse a known immutable runtime while dependencies are unchanged. To prepare a new baseline, run `python3 scripts/consolidate-deployment.py api-runtime SOURCE NEW_TAG` on a trusted offline image. The baseline omits application and contract outputs. Copy both fresh outputs into a new image and test it in isolation before rollout.
- Run `python3 scripts/consolidate-deployment.py compose EDGE_CONTAINER NEW_FILE api=API_TAG edge=EDGE_TAG` with a new absolute output path. It preserves non-image settings and compares the full resolved configuration. Save the returned argument array and overlay for subsequent deployments. Keep the previous configuration and images for rollback.
- Confirm all retained mobile files, live mounts, environment, health checks, portal hashes and authenticated routes. Restore the previous images and configuration if a check fails. Compare terminal targets and job settings before and after publication.
- Update checks reuse a bounded, process-local cache of successful signature checks. Identity, version, property and validity checks still run. When measuring this optimisation, report signature verification separately from network and database latency.
