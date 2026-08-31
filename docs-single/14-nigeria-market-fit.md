# 14 — Nigeria Market Fit

> **Doc control** — Status: Draft v1.2 · Owner: Product lead · Last reviewed: 2026-08-10 ·
> Variant: single-tenant per-hotel (Nigeria). Changelog in `12-srs.md` §5.

This document captures the adaptations required for a Nigerian-hotel-targeted platform
deployed via the per-hotel Docker fleet in `11-deployment.md`. The general
design (`01`–`13`) applies unless overridden here; this doc is authoritative for the
Nigerian operating context.

## 1. Currency, prices, and tax

- **Currency:** Naira (NGN). All money stored as integer **kobo** (1 NGN = 100 kobo) with
  explicit currency field — never floats. Display symbol `₦`.
- **Number formatting:** `₦1,250.00` (en-NG); comma thousands, two decimals.
- **VAT:** Nigerian VAT is **7.5%** on most F&B. Configure per property and disclose per the
  pricing rule below. **The platform implements FIRS e-invoicing as a committed requirement —
  see §1.1 and `12` Domain FE (§3.2.12).** The Nigeria Tax Act regime that took effect in 2026
  carries FIRS **e-invoicing** obligations under the **Merchant Buyer Solution (MBS)** model;
  it was mandatory for **large taxpayers (turnover ≥ ₦5bn/year)** from 1 Nov 2025 and is phasing
  to other taxpayers. Every chain 5-star in §11's GTM list clears the threshold at group
  level. The hotel selects its FIRS-licensed provider; the platform transmits. Nothing in
  this document is tax advice — the hotel holds its own FIRS registration and is the
  controller; the platform is the processor.
- **Service charge:** commonly 5–10% at 5-star properties — configurable per property, shown
  as a separate line item; **not** discretionary.
- **Gratuity / tip:** tip-**after-delivery** as in `03` — implemented because Nigerian
  tipping is common at premium properties and the tip-after pattern converts better.
- **Pricing display — the exact rule, because "tax-inclusive with tax as a line item" is a
  contradiction that will double-charge guests if left ambiguous:**
  - The **menu price is tax-inclusive**. What the guest sees on the card is what reaches the
    folio for that line.
  - The breakdown shows VAT as **"of which VAT ₦X"** — a *disclosure* of tax already inside
    the subtotal, **never added again**.
  - The **service charge is additive**, computed on the tax-exclusive base, and shown as its
    own line.
  - `total = items subtotal + service charge + gratuity`.
  - Worked example and field names in `08` §7; normative statement in `FR-CO-003`.
  Surprise final-folio charges are the worst review category globally and especially here.

### 1.1 FIRS e-invoicing — operational rule (authoritative for the build)

FIRS e-invoicing is implemented as a **pluggable adapter** (`12` §3.2.12 Domain FE). The
hotel **chooses its FIRS-licensed provider at provisioning**; the platform transmits each
invoice to FIRS MBS through that provider's API as a worker job. This is the same model as
the PSP and PMS adapters — the adapter interface is mandatory, hotels select their vendor,
and adding a provider never touches application code.

**Who is responsible for what** (the liability split — say it plainly in sales):

| Party | Holds |
|-------|-------|
| **Hotel (controller/taxpayer)** | FIRS registration, hotel TIN, MBS onboarding, the provider contract, the buyer TIN capture at the front desk for corporate folios, the FIRS compliance posture |
| **Platform (processor)** | The adapter, the transmission worker, retry/DLQ/reconcile, rendering the FIRS reference/QR on the receipt, B2B/B2G folio gating on clearance, the FIRS dashboard, schema mapping against the current MBS spec at integration time |

The platform **does not** hold the FIRS registration or the provider contract, and **does
not** represent itself as discharging the hotel's FIRS obligation — same split as NDPA
(§8).

**Two invoice paths at checkout — this is the part that changes the flow:**

| Path | When | Behaviour |
|------|------|-----------|
| **B2C** (most guest room-service, pool-bar, restaurant card/cash orders) | Buyer is a consumer | Fire-and-report: the invoice is transmitted to FIRS MBS **within 24h** of issuance. The order, the food flow, and the receipt are **not** blocked. Failures retry with backoff and a DLQ. |
| **B2B / B2G** (corporate folio, company-paid banquet, conference billing) | Buyer is a business or government entity; buyer TIN captured at checkout | **Pre-clearance**: the folio/receipt cannot be **issued to the customer** before FIRS validates and returns a reference. If FIRS rejects, the folio is blocked and the manager amends or voids. If FIRS is unreachable, the folio is held "awaiting FIRS clearance" with an audit-logged manual override for end-of-shift emergencies. |

The classification is derived from the payment/folio target at checkout and is reviewable
by the manager before settlement (`FR-FE-002`). The vast majority of in-room dining and
walk-in F&B is B2C; the B2B/B2G path matters to conference/banquet billing and corporate
guests charging to a company folio.

**What changes for the receipt:** the receipt (printed, emailed, on-screen) renders the
hotel TIN, the FIRS invoice number, and the FIRS reference/QR returned by MBS; B2B/B2G
additionally renders the buyer TIN and name (`FR-FE-006`). The receipt is not issuable
before the FIRS record is `cleared` (B2B/B2G) or `reported` (B2C).

**Provider selection** (illustrative, not a recommendation — confirm current FIRS-licensed
partners before integration):
- Big Four advisory integrators (Deloitte, PwC, KPMG, EY) broker MBS onboarding and supply
  certified integration gateways.
- Specialist Nigerian tax-tech / e-invoicing vendors operate MBS gateway adapters.
- The adapter interface in `05` §4 abstracts the choice; provider credentials are vaulted
  per-hotel and never logged. Each provider's schema mapping is confirmed against the
  current FIRS MBS technical specification at integration time — the spec is versioned and
  will amend as FIRS extends coverage beyond ₦5bn taxpayers.

**Sub-threshold and non-Nigerian properties:** a property below the ₦5bn threshold, or a
property outside Nigeria, may disable the adapter (`FIRS_PROVIDER=none`); when disabled,
receipts emit without FIRS fields and the system skips all transmissions. The disabled
state is visible in the admin UI so it is not mistaken for an outage (`FR-FE-011`).

**Adapter sandbox:** every provider adapter supports a `sandbox/test` mode end-to-end
(`FR-FE-013`) so the hotel can rehearse transmissions and the team can run canary
synthetic-monitor orders without issuing real invoices to FIRS.

**Retention:** `FirsInvoiceRecord` and the provider raw response are retained per the
~6-year Nigerian financial-record period, included in the annual archival export (`11`
§4.7, `NFR-COMP-006`, `FR-FE-012`), and **never** exported to the central telemetry sink.

## 2. Payments

Nigeria is **card-then-USSD-then-transfer-then-cash**. Stripe works but is not the local
default. Build around local PSPs.

| Method | Implementation | Notes |
|--------|-----------------|-------|
| **Room charge (folio)** | Primary path for in-hotel guests. Adapter writes a row to the hotel's local ledger / PMS if it has one. | Most Nigerian 5-star properties *do* run a PMS (e.g. Opera at the chains like Eko/Hilton, more budget-tier properties run on local/proprietary tools or Excel). Provide a `local_ledger` adapter out of the box. |
| **Card (online)** | **Paystack** hosted checkout (default), or **Flutterwave** as the second-onboarded PSP. | Both are PCI-validated and keep card data off our servers (same SAQ-A posture as Stripe). Paystack supports cards, Apple Pay, and *Pay by Bank*. |
| **USSD** | Paystack / Flutterwave support USSD code generation. | A guest opts for USSD, sees a short code + their bank, dials, confirms. Critical for guests without card-on-file. |
| **Bank transfer** | Pay by Bank via Paystack/Flutterwave. | The guest sees a virtual account number for the order; settles on transfer received. |
| **POS / cash on delivery** | Not part of the digital flow; the runner records cash settlement in the runner app (`payment.collected= cash, amount=X`). | Common; trackable in the same ledger. |
| **Card-on-file (returning guest)** | v1 feature — optional token via Paystack. | Out of MVP scope. |

Settlement flow options:
- **Authorise + capture** (Paystack supports this): authorise on place, capture on
  delivered. **Recommended** so a cancelled/refunded order doesn't tie up the auth.
- **Immediate capture**: simpler, fine for small tickets; choose per property policy.

Idempotency, refund/void flows, webhooks, signature verification: as specified in
`09-security-compliance.md` §4 — apply identically with Paystack/Flutterwave specifics
(Body HMAC-SHA512 verification for Paystack; SHA512 for Flutterwave events).

## 3. PMS reality in Nigeria

Most national-chain 5-stars (Transcorp Hilton Abuja, Eko Hotels & Suites, Federal Palace
Lagos, Sheraton Lagos, Radisson Blu Anchorage/Anchorage-VI/Ikeja, Intercon Lagos, etc.)
run **Oracle Opera** or an equivalent tier-1 PMS — folio posting here works the same as in
`05/07/08`. Independent 5-stars/boutique properties often run lighter tools (Cloudbeds,
Mews, local/proprietary, or simple Excel-ledger). To serve the whole market without
customising code per hotel:

| Adapter | What it does | Default setting |
|---------|--------------|-----------------|
| `oracle_opera` | Posts folio via Opera REST/SOAP | chain 5-stars |
| `mews` / `cloudbeds` | Posts via cloud REST | lifestyle & boutique 5-stars |
| `local_ledger` | Writes a row to per-hotel `folio_ledger` table; exports CSV for the front desk | independent properties without a formal PMS (common in Nigeria) |
| `none` | In-room flow restricted to **card-only** at checkout | small/early-tier properties |

`PMS_ADAPTER` is a per-hotel env var; the platform code stays identical. `local_ledger`
lets any hotel without a PMS still run room-charge — front desk gets a daily CSV + screen.

## 4. Languages and locale

- **Default guest language:** **English (en-NG)** — every guest menu includes it.
- **Optional guest languages** — Nigerian local languages most likely to matter at premium
  properties: **Yoruba (yo)**, **Hausa (ha)**, **Igbo (ig)**, **Nigerian Pidgin (pcm)**.
  Per property opt-in via `GUEST_LANGUAGES`.
- **International guests:** 5-star properties serve international travellers — include the
  broader baseline set (FR, DE, ES, PT-BR, ZH-CN, JA, AR) at chain properties.
- **Allergen accuracy across all languages**: human-reviewed, versioned translations per
  `09` §5 — never machine-translated for allergen fields. Local languages are an investment;
  start MVP with English + Pidgin, expand as fluency/quality reviewers permit.
- **Time zone:** Africa/Lagos (UTC+1) per property; daypart times in WAT.
- **Date / number formatting** via ICU per locale.

## 5. Notifications — SMS, not just push

Web Push works at premium properties but **SMS is far more reliable** in Nigeria for guests
on data-throttled or feature-phone-only plans, and it's what hospitality guests already
expect for confirmations. **Default dual-channel: SMS + push; push-only at the upper SKU.**

- **SMS provider:** Termii (Lagos-based, hospitality-friendly, sender IDs per property) is
  the default. Alternative: Twilio.
- **What triggers SMS (default):** order confirmed with ETA, order out for delivery, runner
  at door.
- **Consent is opt-***in***, not opt-out.** Sending an SMS requires a phone number, and a
  phone number is personal data — so the guest supplies it with an explicit, versioned,
  withdrawable consent at order placement (`FR-GS-008`, `08` §1 *Consent*). The number is
  encrypted at rest, excluded from telemetry, and erased after
  `GUEST_PHONE_RETENTION_DAYS` (default 30) or immediately on withdrawal (`FR-GS-009`).
  This is the platform's **main guest-privacy surface** — earlier drafts described the
  session as holding no personal data at all, which SMS makes impossible. Withdrawal must be
  as easy as granting, and a `STOP` reply must be honoured.
- **Encoding:** GSM 7-bit; concatenate messages rather than truncating; keep ETA lines
  short (96 chars body budget with sender ID).
- **Cost:** Termii sends at local rates; bundle SMS spend per property into pricing (it's
  per-message charge-by-default — bake into the subscription or pass-through as a
  per-order line on the customer invoice).
- **Receipt:** skip SMS for the receipt; send only on tip-after-delivery if requested.

## 6. Hosting & latency

Latency matters more in this variant than it would on a global edge platform, because the
guest HTML is rendered by the hotel's own origin rather than at an edge PoP (`05` §2.2).
Region choice is a product decision, not just an ops one — and it is the **largest single
swing in per-hotel cost** (`11` §6).

| Option | Use case | Latency | Direct cost/hotel | Notes |
|--------|----------|---------|-------------------|-------|
| **AWS `af-south-1` (Cape Town)** | Default cloud | ~30–60ms | **~US$42–57/mo** | Closest AWS region; the recognised default for Nigerian SaaS. **3–4× the budget tier** — price §10 against this column, not against Hetzner. |
| **In-country hosting** (MDX, Layer3, Gat Lookup, Norsemen, etc.) | Lowest latency; data-residency-preferred | <20ms | varies | Best latency and the strongest residency story. Diligence the provider's uptime record before committing a paying property. |
| **Hetzner / OVH** (EU) | Canary and internal only | 150–250ms | ~US$10–18/mo | Fine for canary; **not customer-facing** at this latency. |
| **On-prem appliance** (`11` §2.2) | Poor WAN, contractual data-on-site, premium SKU | <5ms LAN | ~US$300–600 one-time | Strong differentiator — but read the WAN-outage caveats in `11` §2.2 before selling the offline guarantee. |

**CDN** for menu assets and PWA shells: Cloudflare is the pragmatic default — has Lagos
PoP, cheap, and the closest thing to an automatic edge network. Use Cloudflare R2 for
per-hotel object storage to minimise per-hotel configuration.

## 7. Internet and power resilience

- **Offline-first menu** is more than a nice-to-have in Nigeria — guests may be on
  throttled bandwidth. PWA service worker caches the menu catalog and "safe for me"
  allergen filters; ordering requires connection.
- **Kitchen LAN**: the KDS tablet reaches the `api` container over the hotel LAN — so on the
  on-prem variant **a WAN failure does not stop the kitchen**, because the API and DB are
  local. This is the flagship differentiator.
- **What a WAN failure *does* stop, and you must say so in the sale:** card payment (PSP),
  SMS (Termii), Web Push, and posting to a cloud PMS. Orders continue via `local_ledger` and
  reconcile when the link returns. And **guest phones do not reach the local box by
  default** — the branded domain is public DNS with a public certificate, so the appliance
  SKU needs split-horizon DNS plus a long-lived certificate, configured per property at
  install (`11` §2.2). Sell "the kitchen keeps running", not "everything keeps running";
  the first is true and defensible, the second will be tested during an outage.
- **Power resilience** (on-prem variant): the mini-PC + UPS sized for the kitchen shift
  keeps food flow running through an outage. Don't spec a system without UPS in Nigeria.

## 8. Data protection & compliance

- **Nigeria Data Protection Act 2023 (NDPA)** + the older NDPR govern personal data, with
  the **NDPC** as supervisory authority. Guest sessions are minimal by design — the only
  guest personal datum is the SMS phone number, held under explicit consent and erased on a
  retention timer (§5, `FR-GS-007..009`). Staff data is employment-related. The platform's
  **per-hotel data isolation** gives the strongest posture for procurement and audit.
- **Each hotel is the data controller** and is responsible for its own **NDPC registration**
  and DPO appointment; we are the processor. Confirm current registration thresholds and
  filing obligations with Nigerian counsel — do not imply in a sales conversation that
  deploying the platform discharges the hotel's own obligation.
- **Retention:** financial records per current Nigerian tax practice (typically 6 years).
  Order data retained per property policy; short retention on cart-abandonment; long on
  financial records.
- **DPO contact**: each hotel should appoint/have a DPO (often contracted); your platform
  surfaces the data export/erasure workflow on the admin UI to support DSARs.
- **Consent:** the SMS-opt-in and analytics-consent flags carry their own consent record
  with version (per `09` §6) — these map directly onto NDPA lawful-basis obligations.
- **On-prem variant + NDPA**: the strongest pitch to procurement — guest data never leaves
  the property's network; only anonymised telemetry is dialing home.

## 9. Local operational considerations

- **Branded subdomains** (`order.<hotelbrand>.com`) per property; Nigerian properties value
  brand fidelity — branded email/SMS sender IDs reinforce trust.
- **Local support hours + on-call**: Nigerian 5-star properties expect human escalation
  during peak meal hours (06–09 breakfast, 19–23 dinner). The team's on-call must rotate
  WAT business hours; alerts route to that on-call.
- **SMS opt-out culture**: respect opt-out labels rigorously; unsolicited marketing SMS is
  regulated and reputation-bruising.
- **Print-QR-card partners**: Lagos has several high-quality print vendors; bundle the
  print-ready QR PDF into your onboarding deliverable so the property can print onsite or
  via your preferred vendor.
- **Network/Wi-Fi at premium properties is usually fine** — captive portals excepted. Water
  + EM interference around pools and bars tends to throttle range uplinking; on-prem boxes
  lower latency for those venues too.
- **Kitchen staff device charging and screens**: Provide guidance on UPS-backed PoE or
  at least device battery care for KDS tablets; power-cuts during service are routine.

## 10. Pricing model (business side)

One illustrative structure — adjust to your team's GTM:

| Line | Suggested | Notes |
|------|-----------|-------|
| **Setup fee** | ₦150,000 – ₦400,000 one-time | Config, integrations, branded QR cards, KDS install + training; higher for on-prem variant with hardware. |
| **Monthly subscription** | ₦40,000 – ₦120,000 per property per month | Fleet overhead + hosting + support; tier by outlets (in-room vs in-room+restaurant+pool). |
| **On-prem hardware** | ₦300,000 – ₦600,000 one-time (capital) | Recoverable across 18–24 months; only the on-prem SKU. |
| **SMS pass-through** | cost-per-SMS billed monthly | At a small markup or as a bundled monthly allowance. |
| **Payment processing** | paid by the property directly to the PSP; the platform charges nothing extra | Smaller professional friction during sales. |
| **Custom integrations** | billable quote | For chains with bespoke PMS or ERP. |

**Check this against the real hosting column.** Direct per-hotel cost is ~US$10–18/month on
the budget tier but **~US$42–57/month on AWS `af-south-1`** (`11` §6), which §6 above makes
the default. At the low end of the subscription band (₦40,000/month) the AWS tier still
leaves a healthy gross margin, but the gap is roughly 3× narrower than the earlier
"~US$15–25/month" figure implied — and it does not yet carry per-node Portainer licensing or
SMS spend. Model those two explicitly before quoting the bottom of the band.

The team's growth-limiting constraint remains onboarding capacity (sales + setup), not
hosting.

## 11. Go-to-market alpha list

Properties commonly referenced when sketching the early pipeline in Nigeria for the
per-hotel Docker model (illustrative, not exhaustive — reach in person to verify fit):

- **Lagos 5-star / upper-upscale:** Eko Hotels & Suites, Federal Palace Hotel, Radisson Blu
  Anchorage, Radisson Blu Ikeja, Intercontinental Lagos, Sheraton Lagos, The Wheatbaker,
  Lagos Continental Hotel, Four Points by Sheraton VI.
- **Abuja 5-star:** Transcorp Hilton Abuja, Sheraton Abuja, Fraser Place, Nordic Hotel.
- **Other major-city premium:** Ibom Hotel & Golf Resort (Uyo), Obudu Mountain Ranch
  (Cross River State), Le Meridien Ibom, Protea Hotels (multiple cities).

A realistic alpha is **one friendly boutique 5-star in Lagos** as the canary property,
expanded to **2–3 premium properties in Lagos/Abuja** for the staged-rollout cohort before
proactive sales. Use the canary property to harden the cold-start path (scan, place order,
PSP, KDS, runner delivery, tip) under real guest load for a full quarter before pricing
scales.

## 12. MVP adaptations specifically for Nigeria (consolidated)

From `03-features.md` MVP scope, the Nigerian-context deltas are:
- Payments MVP adds Paystack (and Flutterwave as a near-MVP second adapter) **in addition
  to** Stripe — Stripe alone won't convert at Nigerian properties.
- SMS via Termii is **MVP**, not v1 — push alone is insufficient.
- Allergen compliance stays EU-14 / US-9 configurable; English + Pidgin as first batch of
  reviewed translations, with Yoruba/Hausa/Igbo prioritised next.
- `local_ledger` adapter is **MVP**, not custom-build territory — without it the majority
  of independent 5-stars can't go live.
- On-prem appliance variant is **MVP for premium chain SKU** — it's a foreground selling
  point for the on-prem differentiation, not a later feature.
- VAT 7.5% as a one-click tax policy template per property, on top of the configurable rate.
- **FIRS e-invoicing adapter is MVP for any property at or above the ₦5bn threshold at group
  level** — at least one concrete FIRS-licensed provider ships in MVP; the pluggable adapter
  interface ships on day one so further providers are added in v1 without app-code changes
  (`12` Domain FE, this doc §1.1). B2C reporting ≤24h is MVP; B2B/B2G pre-clearance folio
  gating is MVP. Properties below the threshold or outside Nigeria may disable the adapter
  (`FIRS_PROVIDER=none`) and still ship.

Everything else from `12-srs.md` MVP cut-line stands.