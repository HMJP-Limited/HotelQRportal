# LadyLynx POS kitchen operations

RC48.383 bundles the following ten changes for the staff portal and Standard desktop. No workstation targets, printer rules or user assignments change on installation.

| Focus | Where to verify | Expected result |
| --- | --- | --- |
| RC48.374 | Kitchen → Ready & handover | Select a collector, enter a reference and record collection. Confirm delivery with a second reference. Repeated collection is rejected. Runner retains responsibility for guest delivery proof. |
| RC48.375 | Ticket history | Search by number, product, outlet or staff. Check status, original order time, exceptions and accountability. Flag a live problem with a reason. A reviewer can record its resolution. |
| RC48.376 | Print centre | Inspect the local Windows queue, select a fallback and review amendment or cancellation notices. Direct KOT originals and copies use the existing print service. |
| RC48.377 | Live orders | Compare direct orders, incoming splits and approved executive work. The split ticket keeps its own revision and destination. Pending executive requests remain on the preparation screen until authorised. |
| RC48.378 | Team & timing | Set default, category or product minutes. Product takes precedence and the longest item sets the ticket target. Amber begins at 80%. The live register highlights late work and queues delay escalations while open. Review the Escalated filter. |
| RC48.379 | Team & timing | Management can select an existing kitchen employee, choose a duty preset and change individual permissions. These duties supplement existing portal roles. A station limit narrows access. Managers and administrators retain their existing management scope. |
| RC48.380 | Kitchen stock | Submit a shared stock request. Follow approval and dispatch in Stores. A separate staff member records the actual receipt. Opening and closing counts show observed variance without changing the balance. |
| RC48.381 | Kitchen stock | Property administrators maintain recipes with one SKU=quantity per line and a portion yield. Choose on-sale, during-production or estimate-only costing. Production and substitution requests use Stores review. Inspect batches in expiry order. |
| RC48.382 | Kitchen stock | Record quantity, waste reason and reference. Reviewers can compare posted movement, unit costs, waste value and physical count differences. Missing costs display a dash. |
| RC48.383 | Reports & sign-off | Choose day, rolling week, month, dates or a staff shift. Review chef, ticket, exception and printer breakdowns. Export PDF, print A4 or POS, or open the XML workbook in Excel. Stock has its own export. Handover covers the whole selected period even when a search is applied. A different reviewer certifies after period end. |

## Printing safely

Start Kitchen on the designated Windows PC and confirm automatic printing is on. Keep Desktop signed in. An enabled session can continue on other pages. Existing printer settings, automatic acceptance and executive approval rules still apply. Original printing begins with newly accepted work. Check split receiver settings separately.

If a Windows queue is missing, Desktop checks for an installed fallback and retries availability before submitting a direct ticket. Windows submission does not prove paper output. Inspect the physical printer and spooler before authorising another copy. A reviewer can release an uncertain change notice for retry after one minute with a verification note. Browser and practice sessions cannot perform automatic Windows printing.

## Release checks

Run the kitchen operations, printer, POS operations, commerce, workforce, shift report and Stores integration tests against a disposable migrated database. Run staff unit tests and the Kitchen Playwright suite against the production build. Verify the extracted Standard payload, Authenticode timestamp and update path from RC48.373. Compare deployment configuration and assignment snapshots before and after publication.
