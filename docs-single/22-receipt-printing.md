# Receipt printing

QR Admin → Settings → Receipt Printing controls the hotel's active receipt design, default
paper and POS roll edge margins. Six designs are available: Grand Classic, Signature Hotel,
Pure Minimal, Business Ledger, Compact POS and Heritage Frame. Selecting a card is a draft;
only **Save receipt settings** activates it. Concurrent edits return a conflict rather than
overwriting another owner's setting.

## Paper and output

- 58 mm, 76 mm and 80 mm rolls use monochrome artwork and 2–6 mm margins per side.
- Roll PDFs trim to their content. Exceptionally long orders continue in bounded 508 mm
  segments with receipt references and page numbers.
- A5, A4 and US Letter use fixed physical page dimensions and pagination.
- The guest receipt download defaults to the saved paper. Guests may choose another supported
  paper size; they cannot override the active design.
- Downloaded PDFs must be printed at actual size (100%) using matching printer media. These
  are PDF downloads, not an ESC/POS device driver or an automatic cash-drawer/cutter integration.

The admin proof is a fictional, clearly marked sample with the saved hotel identity. PDF.js
renders the exact downloaded PDF bytes on the page. Design-card illustrations are explicitly
labelled as illustrations. Previewing never creates an order or changes the active settings.
The viewer and worker are self-hosted and loaded only when the receipt preview is used.

## Data and access

Only an unrestricted hotel owner (`group_admin`) can read, preview or update settings within
their authorised hotel/group scope. Property administrators and other staff cannot activate
receipt designs. Changes update only receipt-specific property fields and create an audit
entry in the same transaction. Guest receipt ownership and payment/FIRS issuance checks
remain in force.

The header separates hotel identity, receipt reference/payment state, service details and
billing recipient. Print time, timezone and financial revision appear in the footer. Items,
saved modifiers, notes, VAT-inclusive subtotal, included VAT, service charge, gratuity,
payments, refunds, room postings and current-revision invoice metadata remain visible as
applicable. Payment records retain their original currency; only eligible captured amounts
in the order currency contribute to settlement. Cancelled or refund-pending orders do not
assert a new payable balance. Historical modifiers without saved labels are not reconstructed
from today's menu.

Receipt fonts, layout code, catalogue, settings and revision counter are independent from QR
cards, staff ID cards and reports. The shared hotel identity is an input, not a shared layout.

## Deployment and acceptance

Apply migration `20261201140000_receipt_print_settings` before deploying the new API. It adds
receipt-only fields and database constraints, retaining A4 as the initial default. Deploy the
API, QR Admin and guest applications together. The migration and integration tests must first
pass on an isolated database. Do not apply a destructive down-migration while the new API runs.

Validation covers all 36 design/paper combinations, long narrow-roll content, financial
states, owner boundaries, concurrent settings updates, print independence, and responsive
browser controls with the portal CSP. Before live use, print a sample on the hotel's actual
hardware and confirm edge clearance, readable logos/text, feed length and page cutting.
Hardware printing, real provider settlement and a dedicated staff receipt-reprint workflow
require separate acceptance; the settings page does not certify them.
