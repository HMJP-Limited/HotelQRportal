# HotelQR POS release roadmap

**Decision after RC45 · 22 December 2026 · Standard and Legacy**

RC46 covers barcode sales. RC47 covers breakfast management, period reports and the category picker. RC48 through RC50 are open for other changes. The hotel local server moves from **RC46 to RC51**. Production resilience moves from **RC47 to RC52**. Both are deferred until the hotel is ready. No delivery dates have been set.

This is the current plan for Windows POS releases. It supersedes the original offline sequence in the RC43 and RC44 guides and the subsequent RC46 and RC47 schedule. Published version numbers, downloads, update assignments and rollback packages stay unchanged.

## Release allocation

| Release         | Status             | Scope                                                                                                                    |
| --------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| [RC42](RC42.md) | Delivered          | Offline foundation, menu and price sync, image cache and connection monitoring                                           |
| [RC43](RC43.md) | Delivered          | Independent tills, offline PIN access, orders, guest checks, kitchen tickets, local printing and recovery                |
| [RC44](RC44.md) | Delivered          | Offline payment recording, verification, shifts, daily summaries and reconciliation                                      |
| [RC45](RC45.md) | Published pilot    | SKU and barcode support, incoming order details, multi-outlet Till, daily and breakfast reports, Owner / Director orders |
| [RC46](RC46.md) | Published pilot    | Barcode sales, camera input, selling unit selection and order line audit                                                 |
| [RC47](RC47.md) | Published pilot    | Breakfast management, calendar reports and photo categories                                                              |
| RC48            | Open               | Scope to be selected                                                                                                     |
| RC49            | Open               | Scope to be selected                                                                                                     |
| RC50            | Open               | Scope to be selected                                                                                                     |
| RC51            | Deferred from RC46 | Hotel local server and shared operations during internet outages                                                         |
| RC52            | Deferred from RC47 | Production resilience for shared operations                                                                              |

## Working through RC48–RC50

Choose changes for each release independently and update its row when the scope is agreed. Link its release notes when published. The three open numbers carry no commitment to a particular feature or date.

- Keep both editions usable without a hotel server. Continue testing sign-in, offline orders, local printing, payment reconciliation, updates and rollback as changes ship.
- During an outage, tills work independently. Designate one collector per bill, use local ticket references to prevent duplicate preparation and reconcile after reconnecting. The multi-outlet Till view does not share disconnected orders.
- Owner / Director requests and approvals still require connectivity. Follow the [RC44 shift procedure](RC44.md) and [RC45 order guide](RC45.md).
- Continue fixing any defects affecting current service, integrity or recovery as they arise. RC52 covers the additional controls for the shared system.

## RC51 · Hotel local server

**Goal.** Keep outlets working together over the hotel network when the internet connection fails.

- Share orders and checks across authorised tills. Coordinate changes between outlets and route requests to the correct kitchen or bar against the original order.
- Coordinate inventory across outlets, keep one authority for each check and synchronise with the cloud after reconnection.
- Preserve independent operation when a till loses the hotel network too. Keep each till's SQLite database local and use the hotel service for shared writes.

**Readiness review.** Confirm the local host, backup power, network coverage and IT support arrangements. Agree which outlets will pilot the service and how staff will handle a disconnected till.

**Pilot check.** Enter a Pool Bar order for preparation in the Restaurant during an internet outage. Check that the kitchen receives it once, another authorised till sees the same check and reconnection produces one sale, one payment and one stock movement per item.

## RC52 · Production resilience

**Goal.** Make shared operations manageable and recoverable before wider rollout.

- Extend QR Admin with local-server health, synchronisation status and controls. Give authorised reviewers a history of conflicts and their resolutions.
- Cover backup, restore and recovery of the local service, including pending transactions and print jobs.
- Test internet and local network failures, host restart, power loss, full storage, printer interruption, simultaneous bill changes and duplicate replay.

**Readiness review.** Use RC51 pilot results to identify failure scenarios. Agree who monitors and resolves incidents, where backups are stored, and acceptable recovery time and data loss.

**Recovery check.** Restore a test backup, reconnect tills with pending work and reconcile orders, payments, stock, tickets and shift totals. Investigate any unexplained differences before expanding to more outlets.

Review readiness with the hotel before starting each deferred release. Reaching RC51 or RC52 alone does not trigger deployment. See the [offline design notes](OFFLINE-PLAN.md) for architecture and recovery scenarios.
