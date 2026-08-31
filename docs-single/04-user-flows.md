# 04 — User Flows & Order Lifecycle

> **Doc control** — Status: Draft v1.2 · Owner: Product lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

## 1. Guest journey (end to end)

```
Arrive in room ── scan QR (nightstand/desk/bathroom) ──▶ menu loads in their language (<2.5s)
        │                                                          │
        │  (no app, no login — session token from QR)              │  daypart auto-selected
        ▼                                                          ▼
 browse / search / filter "safe for me"  ── tap item ──▶ dish page (photo, allergens, modifiers)
        │                                                          │
        │  86'd items hidden in real time                           │  allergen-conflict guard
        ▼                                                          ▼
 add to cart  ── set modifiers + special instructions ──▶ review cart (price breakdown w/ tax+service+tip)
        │
        ▼
 checkout  ──▶ pay by room charge (name verify) OR card (PSP hosted fields)
        │
        ▼
 order placed ── ETA shown ── status tracker opens (accepted → preparing → ready → on the way → delivered)
        │
        ▼
 push: "runner is at the door"  ──▶ receive order  ──▶ push: tip prompt  ──▶ rate + receipt
```

Key real-time beats to design for:
- The kitchen ticket appears within **< 1s** of "place order".
- The guest's tracker updates without polling (WebSocket).
- KDS "86 item" toggles disappear from every guest menu within seconds.

## 2. First scan / session model

1. QR encodes `https://order.<hotelbrand>.com/r/{ref}` (in-room), `/t/{ref}` (table), or
   `/o/{ref}` (standing outlet, e.g. pool bar).
2. `{ref}` is a **stable opaque identifier** accompanied by a server-minted HMAC. It is
   deliberately **not** short-lived: a printed bedside card must keep working across key
   rotation (`FR-AC-006`). Validity, rotation lineage, and revocation live server-side in
   `QrToken` (`07` §4), so the operator can rotate or revoke instantly without a reprint.
   The code resolves to `{propertyId, outletId, roomId | tableId}` and **never** embeds the
   guest's identity.
3. On first request, the server issues a **guest session** (opaque, HttpOnly cookie +
   header token) bound to that room/table. The cart and "safe for me" preferences live on
   the session.
4. The guest never logs in. Optional "remember this device" (`G-06`) writes only a local
   preferences blob. The session holds **no guest personal data except an SMS phone number**
   supplied under explicit consent at checkout, which is retention-bounded and erased on
   withdrawal (`FR-GS-007..009`, `14` §5).

## 3. Order lifecycle state machine

```
                  ┌──────────────────────────────────────────────────────┐
                  ▼                                                      │
   [cart_pending] │ guest still adding items; nothing sent to kitchen     │
        │ placeOrder                                                    │
        ▼                                                              │
   [placed]        │ validated, priced, room/name verify passed           │
        │ kitchen/manual accept (or auto-accept if enabled)             │
        ▼                                                              │
   [accepted]      │ KDS shows ticket; ETA computed and sent to guest   │
        │ kitchen advances                                            │
        ▼                                                              │
   [preparing]     │ toggle per-item; aggregated ETA refinement          │
        │ all items ready                                              │
        ▼                                                              │
   [ready]         │ runner notified; appears in runner queue           │
        │ runner claims → "on the way"                                  │
        ▼                                                              │
   [out_for_delivery] │ guest push: "runner at the door"                │
        │ runner marks delivered                                       │
        ▼                                                              │
   [delivered]     │ tip-after-delivery prompt fired                    │
        │ tip captured + settled                                       │
        ▼                                                              │
   [completed]     │ receipt / rating; analytics ingest                ──┘
```

### Exception transitions
| From | Event | To | Notes |
|------|-------|-----|-------|
| `placed` | kitchen rejects / can't fulfil | `cancelled` | `POST /staff/orders/{id}/reject` (`FR-KT-009`). Reverses authorisation; mandatory reason logged; guest notified with reason + apology |
| `accepted`/`preparing` | guest cancels within grace window | `cancelled` | Configurable grace; after grace → manager approval |
| `preparing`/`ready` | item unavailable | `partial_void` | Specific lines voided/refunded; rest proceeds |
| any | manager voids | `voided` | Audit-logged with reason; folio/PSP reversed |
| `delivered` | dispute / comp | `completed_with_comp` | Manager approval; refund issued |

Rules:
- Only `cart_pending` and `placed` can transition back to allow edits.
- Any transition that touches money emits a **payment event** (see `07-data-model.md`).
- All transitions are persisted as append-only `order_events` for audit + analytics.
- **FIRS e-invoicing sits alongside the order lifecycle, not inside it** (`12` §3.2.12,
  `14` §1.1):
  - **B2C** (most guest orders) — fire-and-report within 24h: a FIRS worker transmits the
    invoice on `delivered`/`completed`; the receipt is issuable once `reported`. Order and
    food flow are never gated by FIRS.
  - **B2B/B2G** (corporate folio, banquet, billed-to-company) — pre-clearance: the folio
    cannot be **issued to the customer** until FIRS has returned a reference and the
    `FirsInvoiceRecord` is `cleared` (`FR-FE-004`). The kitchen and runner still proceed —
    only the folio/release-of-receipt is gated. A `awaiting_firs_clearance` state on the
    order blocks the receipt endpoint with a 409; an audit-logged manual override exists for
    end-of-shift emergencies (`FR-FE-007`).
  - In either path, a FIRS provider outage does not stop order placement, kitchen, delivery,
    or tip capture.

## 4. Kitchen workflow (KDS)

1. New ticket arrives as a card in the **active column**, audible + visual alert.
2. Ticket shows: outlet, room/table, items with modifiers, **allergen badges**, prep-time
   estimate, guest ETA already displayed elsewhere, guest's free-text allergy warnings in
   red.
3. Chef taps **Accept** (auto-accept optionally enabled per outlet) → ticket moves to
   **Preparing**, ETA is locked and pushed to guest.
4. As each item is plated, chef taps the item → per-item done. When all items done →
   **Ready**: ticket moves to runner queue, runner notified.
5. 86 an item from the menu: chef taps "86" on any ticket item → broadcasts to all guest
   menus; outstanding carts containing the item are flagged or blocked.

## 5. Runner workflow

1. Runner opens app — sees **Ready** queue ordered by age + floor/section.
2. Taps **Claim** → ticket locked to that runner; "on the way" status fires; guest push:
   "Your runner is on the way".
3. At the door (or approaching) taps **Arrived** → final guest push: "runner is at the
   door".
4. Hands over order → taps **Delivered** → guest tip prompt fires.
5. If an item is missing/substituted on arrival → **sub-flow** opens void/refund + re-fire
   (escalates to manager if under policy threshold).

## 6. Manager workflow (live ops)

- Live board: all in-flight tickets across an outlet, colour-coded by age vs promised ETA.
- One-tap **pause ordering** for an outlet (kitchen spike) → guest menu shows a graceful
  "taking a short break, back shortly" overlay; outstanding orders unaffected.
- One-tap 86 / re-enable any item (broadcasts to all menus + KDS).
- Refund/void/comp with mandatory reason; large comps require group-admin approval.
- End-of-shift report: order count, AOV, void %, comp %, p50/p95 delivery time, top
  items, peak-hour heatmap.

## 7. Admin workflow (configuration)

1. Define **property** → **outlets** (in-room dining, lobby bar, pool bar, restaurant…).
2. Build the **dish database** (shared): name/description per language, allergen tags,
  dietary tags, modifiers, photos.
3. Per outlet: select dishes, set prices (currency per property), set availability/daypart
   windows, set min-order/lead-time.
4. Generate **QR codes** per outlet (dynamic, one per outlet) → print-ready PDF for
   nightstand/desk/bathroom/table tents.
5. Configure **integrations**: PMS (folio posting), payment provider(s), kitchen
   printer/KDS endpoint.
6. Configure **policies**: tax, service charge, default gratuity, cancel grace window,
  tip-routing.
7. Manage **staff + roles**; SSO for group IT.

## 8. Error & recovery paths

| Situation | Recovery |
|-----------|----------|
| Kitchen printer down | KDS is primary; auto-fallback configured; ops alerted |
| WebSocket drops (guest) | Client reconnects with backoff; status polled on reconnect; cart preserved locally |
| WebSocket drops (KDS) | Local ticket queue persists in browser; re-sync on reconnect; audible alert if stale |
| PMS folio post fails | Order held in `placed`; auto-retry queue; manager notified; manual post fallback |
| PSP payment fails | Order not created; cart retained; clear retry message in guest's language |
| Menu catalog call fails | Last-known menu served from cache (PWA); ordering disabled with graceful message |
| Runner no-show on ready ticket | SLA timer escalates to manager; auto-reassign option |
| Allergen incident | Outbreak protocol: mark guest, freeze/void ticket, escalate to F&B manager, audit-log entry |