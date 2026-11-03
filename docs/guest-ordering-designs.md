# Customer ordering designs

HotelQR supports ten customer ordering designs: **Express, Boutique, Bistro, Gallery, Garden, Spotlight, Concierge, Market, Mosaic and Resort**. Each uses the existing signed guest session, live menu, cart, payment flow, order tracker and receipt. The separate hosted Design Lab remains a prototype; it does not submit orders to this application.

## Choose and apply a design

In the **Hotel Super Admin portal → Hotel configuration**, use **Customer ordering design**. The current hotel release also provides a dedicated **Customer ordering designs** page at `/settings/guest-ordering`. Managers cannot change these settings. The older catalog administration layout retains the same shared editor where that layout is deployed.

1. Select **Hotel default**, or choose an outlet in **Apply to**.
2. Choose a design. The unsaved preview uses your catalog's actual photo URLs.
3. Choose hotel branding or the preset palette, spacing, photo ratio and photo fit.
4. Optionally choose a featured dish and enter a welcome heading/description for each guest language. English and Nigerian English share a fallback; other languages retain their own text. The guest language must also be enabled in `GUEST_LANGUAGES`.
5. Configure descriptions, dietary tags, search, hotel services, the configured reservation link, and the basket bar.
6. Select **Apply guest design**. Refresh an existing guest page or scan its QR again to see the saved configuration.

Outlet settings are complete overrides. Changing a hotel default does not alter an outlet with an override. Select **Use the hotel default for this outlet** and apply to remove the override. A hotel's featured dish is selected only when available in the current menu; otherwise an available featured or first available item is used.

**Reload saved design** fetches the current configuration and discards unsaved changes. A concurrent configuration change returns HTTP 409 and requires a reload. Saves retain hotel branding, check that referenced outlets/dishes belong to the hotel, and record `admin.guest_experience.updated` in the audit trail.

## Try every design

Open an existing valid guest QR link with `?next=designs`, or visit `/designs` after scanning a QR. The gallery links to all ten complete ordering flows. Each selection lasts for one hour in this browser and survives cart, checkout, tracking and reloads. **Use hotel design** removes the preview. Previewing never saves a hotel or outlet setting; use the authenticated admin editor to do that.

The preview uses the actual hotel menu and backend: **orders placed from it are real hotel orders**. Item availability, prices, payments, guest scope and authorization keep their normal enforcement. The gallery requires an ordinary signed guest session. Only the ten validated preset names are accepted, and preview redirects use a fixed relative path.

## Photos and order clarity

In **Hotel Super Admin → Hotel configuration → Manage dish photos**, edit and save existing dish photos. In **Staff Portal → Catalog & QR**, enter **Dish photo URL** when creating a dish, or use the dish's **Photo URL** and **Save photo**. Use a reachable HTTPS image showing that actual dish. Clear the field and save to remove it. These controls manage URLs; they do not upload files or verify that an image accurately represents a dish.

All designs include item photo areas. Missing, invalid and failed images show an accessible placeholder. Photos appear on item details, cart, checkout and the persisted order. Standard card photos can be square or landscape; circular and featured treatments retain their design's shape. **Show the whole image** avoids cropping.

New orders snapshot the photo URL and kitchen notes along with the existing order item snapshot. Later catalog changes do not replace the URL recorded on an order. This preserves the reference, not the remote file itself: the hotel's image host must retain historical assets. Orders created before this feature show a placeholder when no photo was recorded.

## Ordering safeguards

Allergen labels and required acknowledgements remain mandatory and cannot be hidden by a design. Payment availability, minimum/maximum order values, prices, currency conversion, taxes, fees, cancellation eligibility, verified payment state and order transitions continue to follow existing API rules. Hiding service or reservation controls affects presentation, not authorization or configuration of those services.

The cart shows the API-calculated breakdown before checkout. Checkout repeats the item photos, notes and totals, while optional scheduling, loyalty, business billing and SMS controls are grouped together. The tracker displays genuine backend progress; it does not invent kitchen status or a countdown. Repeat ordering appears after a terminal status.

## Configuration and verification

Settings are stored under `Property.branding.guestExperience`, using a `default` presentation and an `outletOverrides` map. No database migration is needed. Guest context includes only the resolved presentation, not other outlets' configurations. The audited admin endpoint is `PUT /api/v1/admin/properties/{id}/guest-experience`; the shared Zod/OpenAPI contract rejects unsupported settings.

Regression coverage lives in:

- `single/packages/contracts/src/schemas/guest-presentation.spec.ts`: presets, defaults, strict validation, inheritance and safe photo URLs.
- `single/apps/api/src/admin/guest-experience.integration.spec.ts`: real database persistence, references, branding preservation and stale edits.
- `single/apps/api/src/auth/guards/roles.guard.spec.ts`: write permissions and property route precedence over query/body filters.
- `single/apps/api/src/order/commerce-flow.integration.spec.ts`: existing commerce safeguards plus immutable photo and notes snapshots.
- `single/e2e/design-preview.spec.ts`: browser-local preview gallery, authenticated owner settings and photo persistence, all ten real ordering flows and default preservation.
- `single/e2e/guest-designs.spec.ts`: real MFA, admin saves and guest cash orders through each design, photos, quantities, totals, tracking, receipts and outlet inheritance.

Use the disposable database, named application origins, real MFA fixture credentials and signed seed URL described in [testing](testing-and-evidence.md). The test image is synthetic jollof photography served only for the corresponding disposable fixture dish. Local cash orders do not prove external payment settlement or production readiness.

## Running application screenshots

These captures use disposable hotel data and the real application. Missing catalog photos deliberately show placeholders; only the synthetic jollof fixture has a photo. The [manifest](../docs-evidence/guest-designs-20261103.json) records source revision, viewport, capture time and image hashes.

![Garden customer menu](images/guest-designs/garden.png)

- [Express screenshot](images/guest-designs/express.png)
- [Boutique screenshot](images/guest-designs/boutique.png)
- [Bistro screenshot](images/guest-designs/bistro.png)
- [Gallery screenshot](images/guest-designs/gallery.png)
- [Garden screenshot](images/guest-designs/garden.png)
- [Spotlight screenshot](images/guest-designs/spotlight.png)
- [Concierge screenshot](images/guest-designs/concierge.png)
- [Market screenshot](images/guest-designs/market.png)
- [Mosaic screenshot](images/guest-designs/mosaic.png)
- [Resort screenshot](images/guest-designs/resort.png)

![Hotel Super Admin customer design settings](images/guest-designs/admin-settings.png)

## Security maintenance

The follow-up [security and live-release report](../docs-evidence/guest-designs-security-20261103.md) supersedes the initial dependency-audit blocker. Dependency audit overrides and runtime image patches remain enforced; no audit threshold or authentication rule was disabled.

## Current hotel release

The ten-design release is deployed at `order.ternopildew.com`, with owner settings at `qr-admin.ternopildew.ltd.ng/settings/guest-ordering`. The supplied test QR uses Palm Court's existing published menu. Its three items currently have no photo URLs, so they display placeholders; other outlets' catalogue items remain inactive or pending review. An administrator can add photographs and activate reviewed items through the normal catalogue controls. Deployment did not approve draft product prices or change availability.
