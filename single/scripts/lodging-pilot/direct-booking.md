# Direct website booking • P09-06 to P09-10

## Before publication

The hotel website can link to `/api/v1/direct/<property UUID>` on its public HotelQR
origin. The HTML page uses same-origin POST requests. Keep the existing enquiry
destination until the hotel approves publication. The page has no partner feed.
Closing the direct channel stops new sales and preserves status lookup.

1. Reconcile sources and allotments. Confirm reception is the only active writer.
2. Open QR Admin → Booking & Room Management → Direct website bookings.
   Use an authorised account with fresh authentication and an approval reference.
3. List approved room numbers and public rate codes separated by commas.
   Exclude externally committed rooms. Verify seasonal dates, fees, tax and capacity.
4. Set the unpaid hold limit and payment window. Review cancellation and privacy text.
   Zero deposit confirms immediately with payment due at the hotel. Positive deposits
   require the approved live Paystack merchant. Only enable after hotel approval.
5. Approve service email and test the sender first. An accepted email is not proof
   of inbox delivery. Check failed messages and ambiguous sends before retrying.
6. Compare website and desk offers, including the last room. Test on a physical
   phone before publishing links. Keep personal data and access codes out of logs.

## Reconciliation

The room hold is separate from the five-minute quote. Payment is initialised once
per hold, for the server-calculated amount. An ambiguous gateway response must be
checked against the original gateway reference. Do not create another receipt.
The background worker checks attempted transactions with increasing intervals.
Guest refresh reads the current record. It cannot submit a payment result.

In QR Admin compare the reference, amount due, verified amount and booking state.
Check the provider settlement for any Review item. Never restore an expired room
claim. Record the reviewer and evidence in Web payment review. Use the hotel's
authorised correction, refund or fresh booking process. Contact inspection requires
additional rights and is audited. No automatic refund or reallocation occurs.

After loss of a guest access code, use the hotel's verified identity process.
A public booking reference alone cannot retrieve the reservation. Amendments and
cancellations are handled through reception. On failure, disable new sales and
reconcile outstanding holds, provider transactions and undelivered notices before
resuming. The continuity pause remains authoritative.
