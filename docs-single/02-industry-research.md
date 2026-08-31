# 02 — Industry Research: How 5-Star Hotels Do QR Ordering Today

> **Doc control** — Status: Draft v1.2 · Owner: Product lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5. No substantive
> changes in v1.2; reviewed and confirmed consistent with the FIRS adapter addition.

This document summarises how leading 5-star properties and the dominant vendor platforms
run QR ordering, so the design is grounded in real industry practice rather than guesses.

> ## ⚠ Evidence quality — read before citing anything below
>
> **Every source in this document is vendor marketing or a tertiary reference.** No primary
> research, no dated studies, no sample sizes. That is a problem well beyond documentation
> hygiene, because figures from this page have been promoted into binding requirements:
>
> | Figure used here | What it drives |
> |---|---|
> | "~2.5 seconds to load before guests bail" | `NFR-PERF-001`, the entire guest frontend architecture, and the CI performance budget |
> | "60–80% of orders shift to QR in the first quarter" | `01` §5 adoption target, KPI-004, the business case |
> | "photos lift orders 25–30%" | menu design, `01` §5 revenue metric |
> | "87% of full-service restaurants", "73% of travellers", "433% scan growth" | the market-timing argument in the sales narrative |
>
> Vendors selling QR ordering platforms are not disinterested parties on whether QR ordering
> works. **Before this document or `12-srs.md` leaves Draft**, replace these with dated
> primary sources — hospitality-industry research bodies, published web-performance studies
> for the latency threshold, and the vendors' own case studies only where they name the
> property and the period. Where a figure cannot be substantiated, either drop it or restate
> it as an internal assumption to be validated at the canary property, which `14` §11 already
> plans a full quarter for.
>
> Treat everything below as a **starting hypothesis set**, not as evidence. Tracked in
> `12-srs.md` §4.5.

## Sources reviewed (all vendor or tertiary — see the warning above)
- Intermenu — *"QR Code In-Room Ordering — Replace the Paper Card (2026)"* — vendor operator
  playbook covering the 5 system components, language, routing, allergens, PMS/POS.
- FluuexQR — *"Hotel QR Ordering System"* — vendor feature/workflow teardown of an
  all-in-one hotel QR ordering + KDS + billing platform.
- Roomeo — vendor: smart hotel room QR service platform (digital menus, room service,
  housekeeping, concierge, contactless automation).
- food-ordering.com — vendor: hotel room service ordering system (QR menus in 144 languages,
  room-charge integration, poolside ordering, KDS).
- Ordin — vendor: hotel room service QR (multilingual focus, 24/7 ordering).
- Wikipedia — QR code (adoption, mechanics, restaurant ordering, payment). Tertiary.

**Sources still needed:** an independent web-performance study for the abandonment
threshold; a hospitality-industry survey for the adoption and traveller-preference figures;
at least two named-property case studies for the QR-shift benchmark.

---

## 1. The shift that makes QR room-service viable now

- **QR scans rose 433% globally since 2021 and have not retreated.**
- **87% of full-service restaurants** now use a QR menu as the default, not an experiment.
  Guests have been trained, every meal out, that scanning is how you get a menu — they do
  it on autopilot.
- **73% of travellers** are more likely to choose a hotel with self-service technology,
  and ~50% now prefer smartphone-driven checkout over a front-desk interaction. The QR
  room-service menu now sits inside what guests *expect*; properties that lack it are
  increasingly punished in reviews.
- The economics flipped: a laminated room-service card costs **$4–$8/room to replace**, is
  reprinted whenever the menu changes, and cannot be meaningfully translated. A QR card
  costs **~$0.50 to print, once**, and the menu behind it updates in seconds at zero
  marginal cost.
- Behavioural benchmark after launch: **60–80% of in-room orders shift to QR within the
  first quarter**; the remainder holds to phone orders (predominantly older guests and
  special requests).

## 2. The 5 components of a working in-room QR system

Best practice (per the operator playbook) is that a complete system has **five
components** — a missing one is the most common failure mode:

1. **The QR code itself (placement).** Three placements convert: the bedside nightstand
   (the late-night order), the desk (the daytime / work-from-room order), and the bathroom
   mirror or back of the door (the post-shower order). The room-service *tray* card is the
   worst placement — guests scan it *after* they already ordered. The playbook recommends a
   **single dynamic QR per property**, not one per room, on the grounds that the menu does
   not change room-to-room and one code is easier to re-target.

   > **We depart from this.** A property-wide code cannot resolve the room, which would
   > break `G-05`/`FR-GS-001` ("guest never types the room number") — the single biggest
   > friction reducer in the product. We use **per-room and per-table** codes and solve the
   > re-targeting problem differently, with a stable printed identifier whose validity is
   > resolved server-side (`07` §4, `FR-AC-006`). See `07` §1.

2. **The mobile menu (speed + photos + scroll length).** The menu has **~2.5 seconds to
   load** before guests bail. Photograph the top ~10 items only (every photo costs page
   weight). Group by daypart (all-day / late-night / breakfast) and surface the right group
   based on time of day. Keep scroll length short — 15 swipes and guests give up and dial
   the front desk.

3. **Multilingual auto-detection.** The phone already knows the guest's language — use it.
   A Tokyo, Amsterdam, or São Paulo guest scans and sees Japanese, Dutch, or Brazilian
   Portuguese automatically, with a manual fallback. Dish names need careful handling
   ("Beef Wellington" must not become a literal-translation oddity), and **allergen data
   must be accurate in every language**.

4. **Order routing — kitchen, runners, billing.** The order has to land somewhere: print
   to the kitchen the same way a phone order does, route a runner notification, and post
   the charge to the PMS folio. Three integration points dominate:
   - **PMS posting**: Oracle Opera, Cloudbeds, Mews, SIHOT. *"It exports a CSV" is not
     posting* — that just shifts labour to the front desk.
   - **Kitchen printing / KDS**: direct ticket at the pass.
   - **Tip routing** (where the property tips).

5. **Post-order — ETA, push, tip flow.** The order does not end at "send". Send an ETA the
   moment the kitchen confirms. Push when the runner is at the door. Surface **tip after
   delivery**, not before — pre-tipping suppresses tip generosity meaningfully. This is
   the part most legacy systems skip and the part guests value most.

## 3. Operational practices to mirror

- **Don't kill the phone line on day one.** Keep voice ordering as an exception path for
  at least a quarter. Older guests still default to it; deep-night orders sometimes route
  through the night audit; service recovery sometimes needs a human voice. Mental model:
  *QR becomes the default, phone becomes the exception.* Track the split monthly.
- **Daypart the menu.** Surface the right group (all-day / late-night / breakfast) by time
  of day so guests don't wade through irrelevant items.
- **Allergen disclosure as structured data, not footnotes.** Per-dish allergen tags
  (EU-14 per EU Regulation 1169/2011 in the EU, US-9 per FDA major-food-allergen list in
  the US) plus halal/kosher/vegan/gluten-free dietary filters on top. Let guests filter
  the menu to "show me what's safe for me". Allergen incidents are a real lawsuit risk for
  hotels.
- **Real photos, not stock.** Burgers that aren't *your* burger read as cheap/dishonest.
  Photos lift orders of the photographed dish by roughly **25–30%**, largest on
  unfamiliar items — exactly the international-guest situation.
- **Transparent pricing.** Show tax, gratuity, and service charge as separate line items
  on the menu. Surprise folio charges generate the worst-category reviews.
- **One menu, many outlets.** A modern QR platform supports multiple outlets under one
  property — different menus per outlet but shared dish data, allergens, and translations.
  This is the pattern most hotels are converging on.

## 4. Common implementation mistakes (avoid these)

- One QR placement only (use three: nightstand, desk, bathroom — all resolving to the same
  room, per `07` §1).
- No language detection (guests see an English-only menu and abandon).
- Allergens as a footnote rather than per-dish structured tags.
- No ETA after order (silence suppresses repeat orders).
- Prices hidden or unclear (surprise folio charges → bad reviews).
- Killing the phone line on launch day.
- No PMS posting (labour moves from kitchen to front desk — not a win).

## 5. Vendor feature benchmark (what off-the-shelf platforms already do)

A review of FluuexQR, Roomeo, Intermenu, Ordin, and food-ordering.com surfaces the feature
set that 5-star hotels now consider table-stakes. Our platform must meet or exceed this:

| Capability | Why it matters |
|------------|----------------|
| Mobile-browser QR ordering (no app) | Guests won't install an app for a one-off order |
| Table QR ordering | Exact table number sent to the kitchen |
| Hotel **room QR** with auto room-number detection | No guest needs to type a room number |
| Multi-property + multi-outlet admin | One account, many properties/outlets, shared dish data |
| Multilingual auto-detect (144 languages on the top end) | International guest mix is the core use case |
| Structured per-dish allergen/dietary tags + guest filters | Compliance + guest safety + conversion |
| Dayparted / availability-window menus | Right items at the right time |
| Instant sold-out ("86") propagation to the menu | Stops guests ordering unavailable items |
| **Kitchen Display System** (accept / preparing / ready / served) | Removes paper tickets, removes transcription |
| Runner / server delivery queue with room/table location | One-tap delivered; cuts delivery time |
| Waiter / service calling from the guest side | Guests request help/bill without waiting |
| Real-time orders (no manual refresh) | Kitchen + staff must see new tickets instantly |
| Billing + invoice printing | Clean records, branded receipts |
| Staff roles (admin / kitchen / runner / delivery) | Separation of duties, least privilege |
| Delivery tracking (map navigation for runners) | Faster, accurate delivery |
| Analytics / reports (popular items, peak hours, delivery times) | Operational and commercial insight |

## 6. PMS / POS integration landscape

| System | Role |
|--------|------|
| **Oracle Opera** | Dominant PMS in large/chain 5-star hotels — folio posting is the headline integration |
| **Mews** | Modern cloud PMS, strong API — common in newer/lifestyle 5-star properties |
| **Cloudbeds** | Cloud PMS popular with independents and smaller groups |
| **SIHOT** | Common in Europe, especially Germanic markets |
| **Kitchen printers / KDS** (Epson/Star thermal, Autec, Agile, etc.) | Order ticket output the kitchen already trusts |

Vendor-evaluation heuristic (apply to ourselves too): a platform that hands you a hosted
menu but **no PMS posting** is not solving the problem — it is shifting labour to the front
desk. Direct folio posting is a v1 requirement, not a v2 nicety.

## 7. Implications for our build

- The architecture **must** include: dynamic QR + signed session tokens, a fast SSR/edge
  cacheable menu, a translation/dish-name layer, a real-time KDS + runner layer, PMS folio
  posting, and a post-order ETA/push/tip flow. Skipping any one is the classic failure.
- The data model needs per-dish structured allergen tags, multilingual translations stored
  as data (not auto-translated at runtime for accuracy-critical fields), and outlets shared
  under a property.
- Performance is a product feature: 2.5s menu load is a budget, not a wish. The stack must
  support SSR/SSG + CDN + image optimisation natively.
- Real-time (WebSockets) is non-negotiable for kitchen/staff dashboards.
- Security: dynamic codes on a domain the hotel controls, signed session tokens — never
  generic third-party redirectors (spoofable).

Detailed design consequences are carried through `03-features.md` → `14-nigeria-market-fit.md`.