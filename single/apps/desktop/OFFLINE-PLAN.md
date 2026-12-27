# Offline POS design notes for Ternopil Dew

**Release allocation.** See the [POS release roadmap](ROADMAP.md). RC47–RC50 are available for other changes. The hotel local server is deferred to RC51 and production resilience to RC52.

The selected architecture combines an independent database on each till with a hotel service for shared operations. The options and scenarios below record the original design proposal. For current operating instructions see [RC43 independent tills](RC43.md), [RC44 offline finance](RC44.md) and the [RC45 pilot](RC45.md).

## Choose the failure to cover

| Option                                       | What continues during an internet outage                                                                       | Main trade-off                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Extend the existing local cache              | Menu and price lookup, holds, permitted cash orders and local printing                                         | No common bill or kitchen view across devices                                          |
| Independent SQLite database on each till     | Above plus local order history, provisional shifts and an auditable queue of actions                           | Two isolated tills can sell the same last item or try to collect the same check        |
| Local hotel service plus SQLite on each till | Shared checks, kitchen routing, stock and till coordination over hotel Wi-Fi or Ethernet while the WAN is down | Requires a maintained local host on backup power, local networking and tested recovery |

Start with reliable per-till operation and add the local service for Pool Bar, Restaurant and Inner Bar. Keep each SQLite database local. SQLite WAL relies on processes sharing a host, as described in the [SQLite WAL documentation](https://www.sqlite.org/wal.html). The local service should expose authenticated requests and own the ordering of writes for the property. Do not put the SQLite file on a shared drive. Define one authority per check even when cloud connectivity is intermittent.

## Operator experience

- Add **Sync menu & prices** beside connection status. Display outlet, last successful sync in hotel time, menu version, number of pending actions and conflicts. Show separate states for cloud connected, local network only and isolated.
- While connected, fetch menu, category, images, modifiers, availability, tax, service rates, room pricing, destination and payment policies for the approved scope. Validate the full revision and activate it atomically. Keep the last good revision on failure. Download optional images in the background. Sync at sign-in, after changes, manually and after reconnection.
- Store the quoted revision and exact amounts on each order. Never silently change a price after collecting cash. Send mismatches to a manager. Set a configurable age limit for cached prices. After expiry permit drafting and prevent new collections.
- On isolated tills allow new local checks only, with a terminal-specific reference and a provisional print marked pending sync. Require explicit permission for offline cash, one open till and a valid operator session. Record cash and the print request with the local order in one transaction. A lost printer acknowledgement must offer a marked reprint.
- Keep live card authorisation, bank confirmation, room posting, refunds, duplicate cancellation, administrator actions, financial close and statutory submission online. Require online sign-in initially. If offline sign-in becomes necessary, pilot short-lived signed permissions on managed tills, bound to operator, device, outlet and shift. A disconnected till cannot receive immediate revocations.

## Recovery and reconciliation

1. Assign a unique durable ID to each operation before saving. Store device, operator, outlet, local sequence, parent order, expected revision, pricing revision and event time. Protect local records with device-bound keys. Do not cache passwords or raw card information.
2. On startup and reconnect, check the service and refresh authorisation. Replay pending actions in dependency order with bounded retry delays. The server must return the original result on repeated requests with the same ID and payload, even if the response was lost. Flag conflicting payloads.
3. Acknowledge locally only after the server commits. Download changes since the last confirmed cursor. Update the local records and cursor together. Preserve failures across reboots and operator changes without exposing another person's orders.
4. Route conflicting payments, closed shifts, price changes, uncertain stock and suspected duplicate orders to a supervisor. Do not merge purchases by matching a dish, price or timestamp. A cross-outlet preparation request should route the paid order number to the kitchen so a second sale is unnecessary.
5. Reconcile counts, cash, inventory, taxes, charges and printing against the cloud before closing the day. Keep a visible retry and exception history.

## Pilot acceptance

Test Windows 10/11 and the Windows 7 SP1 Legacy snapshot adapter independently. Simulate internet loss with the LAN intact, complete isolation, power loss after collecting cash, a lost server reply, concurrent bills, blocked staff, stale prices, storage exhaustion, a reboot with pending jobs and printer disconnection. Verify exactly one recorded sale, payment and stock movement per operation. Require zero unexplained differences before enabling more outlets.
