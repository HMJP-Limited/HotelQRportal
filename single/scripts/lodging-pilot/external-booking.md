# External booking synchronisation • P09-11 through P09-15

This adapter serves one configured partner and property pair per installation. Leave it disabled until the selected partner supports this protocol or a tested translation service is available. A partner must be able to stop sales when inventory expires and wait for an applied reservation before promising a room.

## Set up and stop sales

1. In QR Admin → Booking & Room Management → External booking synchronisation, save the two identifiers while disabled. Use authorised workspace configuration access, fresh identity verification and a management approval reference.
2. Generate a signing key. Transfer the displayed string through an approved secret channel and hide it. Changing identifiers destroys the prior key. Disable before rotation. Never record the secret in the tracker, tickets or logs.
3. Assign an active reviewer. Enter one mapping per line, for example `DOUBLE|BAR|DLX|FLEX|exclusive|21,22`. Fields are external category and rate, local type and plan, tax treatment (inclusive or exclusive), then room numbers. Rates sharing a category draw on the same inventory. Never add availability across rate plans.
4. Verify the reception writer, Lagos dates, NGN prices, room readiness, planned refresh (1–60 minutes), horizon (1–31 nights) and delivery limit (1–8). Exercise F10 in a test installation before activating production.
5. To suspend, stop the partner first, disable the policy and reconcile all in-flight revisions. Keep existing bookings. Resolve gaps and compare inventories before reopening. Disabling stops new ingestion. Agree how the partner retains and retransmits messages during downtime.

## Transport

POST application/json over HTTPS to `/api/v1/channels/{propertyUUID}`. Use the exact UUID from the admin page. Limit the body to 128000 bytes. Supply Unix time in whole seconds as x-channel-time (10 digits, within five minutes). Use the displayed secret as UTF-8 text. Compute x-channel-signature as lower-case hex using the original bytes.

```js
const signature = createHmac('sha256', secret)
  .update(propertyUUID + '\n' + timestamp + '\n')
  .update(rawBody)
  .digest('hex');
```

Use an envelope like the following with synthetic identifiers. Amounts are integers in kobo. Dates are local and departure is exclusive. Identifier fields use 1–64 letters, digits, underscores, dots or hyphens with a leading letter or digit. The guest token must be opaque and stable. Do not send personal data, card details or documents.

```json
{"partner":"TEST","hotel":"LAB","data":{"action":"create","event":"E1","external":"B1","revision":1,"guest":"G1","category":"DOUBLE","rate":"BAR","arrival":"2027-01-02","departure":"2027-01-04","guests":2,"currency":"NGN","total":4000000}}
```

## Delivery and reconciliation

- For an amendment, send the full updated stay with action `amend`, a new event ID and the next revision. For a cancellation send only `{"action":"cancel","event":"E3","external":"B1","revision":3,"guest":"G1"}` as data.
- Inspect the response body even after HTTP success. Applied confirms that revision. Duplicate means the identical revision was already applied. Neither proves that a later revision has not superseded it. On a timeout retry the identical event with a fresh signature. Waiting requires missing revisions. The recovery worker checks every 15 seconds. For other exceptions review the local booking before sending a corrected event with a new ID at the expected revision.
- Poll with `{"action":"pull"}`. Apply the newest complete snapshot atomically. The price is a one-night, one-guest quote. A full-stay request is repriced under lock. Honour stop, zero availability, null nightly price and validUntil. An unchanged reply never extends expiry. Stop on expiry even if offline. Acknowledge only after durable application with `{"action":"ack","sequence":"17"}` using the returned string sequence. Unacknowledged snapshots are eligible for redelivery on pulls after 10, 20, 40, 80 then at most 120 seconds, subject to expiry and the attempt cap.
- For each date, category and rate submit a complete comparison of confirmed reservations and their deposit payments. Use at most 500 bookings and 500 payments per scope. Partial lists produce false discrepancies. Example data follows.

```json
{"action":"compare","date":"2027-01-02","category":"DOUBLE","rate":"BAR","available":0,"nightly":null,"bookings":["B1"],"payments":[{"reference":"P1","external":"B1","kobo":2000000}]}
```

- Compare returns a difference count. Review open exceptions in QR Admin. Reassign to an active reviewer if needed. Verify any payment against independent settlement evidence using existing finance controls. Recheck the affected date and record the reconciliation reference. Closing a case does not retry an event, move a room, issue a refund or post money. Refresh to see the next cases after the oldest 100.
- Before launch, test a missing revision, replay, a mismatched guest, a late cancellation and a competing walk-in for the last room. Verify one valid claim or a documented refusal. Test missed acknowledgements, stale feeds, key replacement, outage recovery and an orphaned deposit with no automatic credit. Record partner witness, evidence and stop-sale authority separately.
