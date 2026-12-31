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
