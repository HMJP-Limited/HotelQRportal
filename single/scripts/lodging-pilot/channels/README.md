# Channel agreement preparation • P09-01 to P09-05

Use a restricted operations account. Run from this folder with Python 3.10+ and psql.
Keep real credentials, guest data and contract files outside this folder.

    psql -XqAt -v property_id="$PROPERTY_ID" -f inventory.sql
    python3 -B rehearse.py
    python3 -B -m unittest test_rehearse

The read-only query reports the configured HTTPS host, cumulative handoff counts,
room exceptions and rate coverage for one installation. A missing property stops
the query. A matched rate only shares a local category. It does not prove valid
dates, partner mapping, tax agreement or saleable capacity. The report always
holds activation because external contracts and allotments cannot be verified
from local counts. It never changes site settings or disables existing sales.

The fixture is one synthetic channel, one mapped pool and seven messages.
Its dates, two units, one protected unit and 300-second freshness limit are
test inputs only. Run each scenario from an empty model. A stale snapshot
stops subsequent events for manual reconciliation. No network or database
connection is used by the simulator. Rejected events require review.
This rehearsal does not authenticate a provider or replace the reservation
engine, durable replay tests, external account testing or certification.

Before any live integration, record the authoritative writer, signed scope,
room-night allotments, rate and tax mapping, cancellation terms, support,
data transfer, stop-sale acknowledgement and independent reconciliation.
Use the P09 fallback register to record the provider reference, revision,
action, affected nights and acknowledgement. Check the existing diary before
any manual action and preserve pending payments. Never replay a manual entry
until the provider and local records have been compared. Escalate unresolved
differences and keep sales paused until authorised resumption.

## Operational acceptance • P09-16 through P09-20

Use [the supervised desk drill](acceptance.md) and the [partner protocol](../external-booking.md). The two P09 integration cases in foundation.integration.spec.ts require a disposable integration database. Do not run them on hotel data.

### Offline accounts comparison

    python3 -B -m unittest
    python3 -B settlement.py settlement-demo.csv

For a real exercise, make a separate restricted CSV outside the repository. Keep the header. Use anonymous batch IDs, one agreed currency (NGN), integer kobo, identical dates and the same payout scope. Confirm all expected batches against the payout register first. Use one row per source and batch.

- control comes from the independently reconciled booking schedule, contractual commission, refund evidence and earned revenue schedule approved by accounts.
- partner comes from the provider statement. Leave revenue blank if unavailable.
- accounts comes from the ledger and bank statement. Populate all amounts.
- gross is the agreed collected batch amount before deductions. Separately compare booked value and outstanding balances to the diary. Split out collections that the hotel retained directly. Never treat every reserved night as money received.
- Enter refunds and commissions as positive deductions. Record other documented credits or deductions as signed adjustment, or zero. Expected payout equals gross less commission and refunds plus adjustment. Control settlement may be blank. Recognised revenue is supplied independently under approved accounting rules. A deposit alone does not establish revenue. Check the tax and timing basis separately.

Exit 0 means submitted amounts agree, 2 indicates differences or missing sources, 1 indicates invalid input. This local tool cannot detect omitted batches or prove that a statement is authentic. Investigate every delta, including one kobo. Preserve evidence before correcting data. It never posts to a folio or authorises release.
