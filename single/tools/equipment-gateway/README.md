# Connecting hotel equipment

One relay serves one hotel. Each named device has an independent transport and permitted actions. Assign different models or providers at different outlets. The sample names, device addresses and endpoints in `example.json` are placeholders. No provider account is enabled automatically.

## Install on the hotel network

1. Use a private Linux host with Python 3.11 or later. Give a dedicated service user access only to the required printer devices, its state directory and CUPS queues. Install CUPS with the correct printer driver for PDF counter receipts. Test the queue using a non-financial sample. Keep the printer network private.
2. Copy `example.json` to a protected file outside the repository. Set the IP address and port for each LAN printer or the local Linux device path for a USB or Bluetooth serial printer. One target may use both a raw transport for tests and a CUPS queue for PDF receipts. Use only ESC/POS-compatible mode for raw tickets. Set `realtimeStatus` only for models supporting DLE EOT queries. Without reliable status the console reports unknown. Confirm cash drawer voltage, cable, pin 2 and pulse compatibility with the manufacturer before allowing the drawer action.
3. Generate a unique random key with `openssl rand -hex 32`. Put it in the API and relay secret stores as `HOTELQR_GATEWAY_SECRET`. Set `HOTELQR_GATEWAY_PROPERTY_ID` on the API and worker to the exact property ID. Set `HOTELQR_GATEWAY_URL` there to the exact HTTPS URL ending in `/jobs`. Supply the secret to the worker too. Never put keys in QR Admin, the phone app or a URL.
4. Run the following in the relay directory under a service manager. Keep the SQLite journal on persistent local storage. Expose only POST /jobs through a private TLS proxy restricted to the API and worker, with request limits and timeouts. The process binds only to 127.0.0.1 port 8391. Use one process per journal. Keep the clocks synchronized. Signed requests expire after 60 seconds.

```sh
python3 -B -m unittest -v
python3 -B gateway.py /etc/hotelqr/devices.json /var/lib/hotelqr/jobs.db
```

5. In **QR Admin → Settings → Kitchen Printing** choose the ESC/POS provider and the same HTTPS URL. Under **Outlet routing**, open an outlet and assign the names from the JSON file. The kitchen falls back to `default`, so include that target if kitchen is blank. The bar falls back to the kitchen. Use an exact station name for each override. Unassigned counter and terminal fields keep those actions hidden. Save and complete verification. Check status and print a test ticket. Enable automatic tickets only when the routes and paper match. Existing queued tickets retain their destinations and bytes. Check outstanding placed orders before turning on ticketing.
6. In the staff workspace use **Print at counter** to send the authorised bill or receipt PDF. Choose the correct paper size in both receipt settings and the CUPS printer. A successful response means the spooler or socket accepted the data. Check physical output separately. A configured cash drawer pulses only for a newly recorded cash collection. If the drawer fails, verify the collection before opening the drawer manually. Never record the payment twice.

## Connecting terminals

Each provider profile specifies `provider`, `model`, `terminalId`, `endpoint` and the name of a server-side bearer-token environment variable. The endpoint must support presenting a payment amount over HTTPS and duplicate suppression using the Idempotency-Key header. The relay sends JSON with `reference`, `orderId`, `number`, `outletId`, `currency`, `amountMinor`, `provider`, `model` and `terminalId`. Use the optional fields map for simple key renaming. Amounts are always integers in the smallest currency unit. The response must include `{"accepted":true,"reference":"<same key>"}`. Use a provider-approved bridge for protocols that require a proprietary SDK, another authentication scheme, other response formats or a physical connection. No named bank or terminal has been certified.

The cashier opens **Cashier & payments**, selects an outstanding physical POS bill and sends the amount. Only the outstanding amount is transmitted. The relay never receives card data. Presentation does not mark the order paid. Verify approval and enter the terminal transaction reference through the existing confirmation form. Repeated sends for the same financial revision and amount reuse the same key. If the terminal declines, times out or is unavailable, reconcile before using the existing manual POS flow.

## Recovery

- Inspect the outlet counters in QR Admin and the print issue filter in the kitchen. Jobs retry automatically up to five attempts. A lost worker acknowledgement is held for review. A staff retry skips acknowledged stations.
- The relay records a digest and state for each key. A repeat with identical bytes returns the previous success. A changed payload or uncertain outcome returns HTTP 409. Investigate with `SELECT id,state FROM jobs WHERE state='uncertain'` in the protected SQLite database. Check the physical ticket, spool queue and provider journal before any corrective action. Keep the journal through restarts and upgrades.
- When a job is uncertain, stop the relay and back up the journal. An authorized technician can mark that one key sent if the operator confirms delivery. Remove only that uncertain row if the device and provider confirm nothing was received. Restart and retry the original job. Never clear the whole journal or repeat a sale to test connectivity.

### Optional network standby

On a network printer entry, set `"standby": "spare"` to name a second configured network printer with matching paper, department and permitted actions. The relay uses that printer for tickets and tests only when the primary connection fails before sending starts. Check both printers before issuing a marked copy after an uncertain write. Drawer pulses, card terminals and CUPS receipts remain on their assigned routes. Leave this unset until both printers have passed a supervised test.
