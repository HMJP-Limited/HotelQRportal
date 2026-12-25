# Staff portal access and route review

The right-side Access control is available to a directly assigned hotel Super Admin. Access groups shows fixed defaults for the current page. Individual access adds tasks to an existing assignment. Select the staff member and outlet, check the additional tasks, enter a reason and the authenticator code, then save. Clear a task to revoke that grant. Other assignments and fixed rights continue to apply.

Assignments use the existing hotel and outlet boundaries. A hotel-wide task needs a hotel-wide assignment. Account security, payment confirmation, historical breakfast corrections, deletion and approval safeguards are retained. Breakfast exceptions use the existing QR Admin controls. Reports still need explicit sharing. The four catalogue views share one product permission.

## Current routes

| Staff route | Page | Available | Requirements and gaps |
|---|---|---|---|
| `/` | Overview | Review live orders, alerts and personal activity. Open role-specific workspaces or pin frequently used pages through page search. | Live hotel totals need property-wide management scope. The personal rota is available in My shifts. |
| `/assisted-orders` | Place an order | Choose an outlet and destination, build a basket, review charges, place an order or request service. | Payment confirmation stays with cashiers. Till handover and folio tools have their own checks. |
| `/assisted-orders/cashier` | Cashier & payments | Find bills, review balances, collect payments, split eligible bills and print receipts. | An explicit cashier assignment is required. No one-off payment grant. |
| `/assisted-orders/table-checks` | Table checks | Open a check, review rounds, add orders when authorised, print bills and close settled checks. | Taking orders and collecting payments are separate capabilities. |
| `/kds` | Kitchen | Filter the preparation queue by outlet, station and age. Update items, progress tickets and manage availability. | Whole-ticket progress, rejection, station restrictions and outlet pauses are separate controls. |
| `/runner` | Runner | Prioritise ready orders, inspect routes, claim and deliver. Review service requests and assignment queues. | Delivery review can be granted separately. Service teams, exceptions and proof have additional rules. Service dispatch handles cross-department assignment. |
| `/all-orders` | All orders | Search order, room, table or Record ID, filter payments, page through results, review bills and manage eligible orders. | Read access excludes management. Permanent deletion remains restricted, audited and separately confirmed. |
| `/my-orders` | My orders | Search personal history and review order details. | History grant only covers personal records in scope. Printing depends on document permissions. |
| `/summary` | Sales summaries | Choose period, outlet and report type, preview and print sales summaries. | Personal summaries do not unlock hotel cash closeout. |
| `/split-orders` | Split orders | Track orders routed across stations. Review food and drinks preparation, status and ticket issues. | Station coverage and active routing configuration determine actionable tickets. |
| `/manager` | Manager | Review live performance, adjustment requests, shifts and outlet reports. | Property-wide review excludes scheduling changes and approvals. Approvals links to outstanding decisions. |
| `/finance` | Finance | Review performance, expenses, approvals, business days, cash, budgets, recurring expenses, categories and suppliers. | Expense submission and approval are separate. Recording needs an active category. Cash operations retain their original restrictions. |
| `/reports` | My Reports | Find shared reports, filter by pack, save views, check readiness, preview and download. | A pack permission still needs an active report share and matching outlet scope. Configuration and schedules remain in QR Admin. |
| `/breakfast` | Breakfast register | Search rooms, manage occupancy and meals, review extras, print summaries and record multiple rooms for past, current or future dates. | Hotel policy and individual exceptions are maintained in QR Admin. Super Admin, hotel administrators, eligible managers and breakfast supervisors can correct dated service. |
| `/breakfast-receipts` | Breakfast receipts | Filter service dates, find room and order references, create delivery orders, review unpaid bills, reassign orders and print checks or paid receipts. | Breakfast rights and the billing outlet must allow the operation. |
| `/management/outlets` | Outlet Management | Review outlet status, hours and ordering controls. Configure outlets with administrative access. | An individual reviewer can inspect service details without reconfiguring outlets. |
| `/management/destinations` | Destinations | Search rooms and tables. Manage directions, sections and delivery locations. | Delegated access is read only. Authorised administrators maintain the records. |
| `/management/dishes` | All Products | Search products across catalogues. Review outlet pricing, photos, media, details and exports. | The details grant covers all catalogue groups. Bulk changes, gallery changes and stock adjustments retain separate controls. |
| `/management/catalogue/blue` | Blue Menu · Food & Meals | Review food categories, pricing, allergens, photos and PDF exports. | The catalogue grant applies to all groups. Food-only editing would require a finer server policy. |
| `/management/catalogue/red` | Red Menu · Drinks & Wine | Review drinks, package sizes, variants, outlet pricing, photos and exports. | The catalogue grant applies to all groups. Drinks-only editing would require a finer server policy. |
| `/management/catalogue/other` | Personal Care & Toiletries | Manage toiletries, personal care products and outlet availability. | Same shared catalogue scope as All Products. |
| `/management/catalogue/services` | Hotel Services | Review service products, availability, prices and published details. | Service requests are handled via Runner. Catalogue grants span all product groups. |
| `/management/outlet-menu` | Outlet Menus | Choose an outlet, check product assignments and prices, configure availability and offers. | Individual menu review does not include changing promotions or prices. |
| `/management/catalogue/sku` | SKU & Barcodes | Browse products in list or grid view, filter by catalogue or barcode status, register codes, review assignments and print labels. | Hotel registrar and inventory assignments can supplement the defaults. Policy remains administrative. |
| `/management/inventory` | Store overview | Review value, open documents, alerts and activity. Open any inventory workspace. | The eight store pages share the stock operator permission and existing hotel duties. |
| `/management/stock-levels` | Stock levels | Check location balances, batches and low stock. | Only permitted locations are available. |
| `/management/stock-documents` | Documents & approvals | Filter requests and review or print a document and its history. | Next actions and approvals depend on the document state and reviewer. |
| `/management/stock-movements` | Stock operations | Move stock, record production and review usage and movement history. | The hotel supplies available actions. |
| `/management/stock-purchasing` | Purchasing | Review supplier drafts, suggestions, reorders and quotes. | Cost reports require valuation access. |
| `/management/stock-shifts` | Shifts & counts | Open the shift desk, track counts, handovers and closing activity. | Shift actions depend on the user's duties. |
| `/management/stock-reports` | Inventory reports | Build reports, compare dates, export stock records and review profitability. | Audit archive access and finance permissions are checked separately. |
| `/management/stock-setup` | Store setup | Set opening balances, prepare sheets, print location labels and practise a shift. | Stock activation requires the corresponding hotel actions. |
| `/restaurant` | Restaurant setup | Review categories, tables and merged table groups. Manage setup where authorised. | Shift managers have a review route. Administrative setup changes require the corresponding scope. |
| `/management/qr-cards` | Print QR Cards | Prepare room, table and outlet codes, preview approved designs and export cards. | Printing does not grant token rotation, revocation or design administration. |
| `/management/guest-information` | Guest Information Cards | Preview the published information card and download the print file. | Card content and publication are managed in QR Admin. |
| `/security` | My account security | Manage personal sign-in methods, credentials and account security. | Personal controls cannot be delegated to another person. |
| `/audit` | Audit log | Open Audit log in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/team` | Staff management and Director oversight | Search the roster, inspect account and shift status, and manage staff within your scope. | Directors have read-only access. Managers and administrators can manage eligible staff. Only property-wide super admins can create and manage live test accounts. |
| `/privacy` | Privacy requests | Open Privacy requests in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/management/brand` | Hotel branding | Open Hotel branding in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/payments/firs` | FIRS invoicing | Open FIRS invoicing in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/payments/providers` | Payment providers | Open Payment providers in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/payments/room-charges` | Room charges | Open Room charges in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/allergens` | Allergen policy | Open Allergen policy in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/appearance` | Appearance | Open Appearance in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/currencies` | Currencies | Open Currencies in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/general` | Hotel settings | Open Hotel settings in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/printers` | Printers | Open Printers in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/settings/retention` | Data retention | Open Data retention in QR Admin or return to staff tools. | Separate hotel administration sign-in required. The staff route is a link, not an editor. |
| `/login` | Staff sign-in and recovery | Account flow or redirect | No staff workspace drawer |
| `/activate` | Invitation acceptance and staff onboarding | Account flow or redirect | No staff workspace drawer |
| `/setup` | Initial account setup | Account flow or redirect | No staff workspace drawer |
| `/sso/callback` | Sign-in completion and return navigation | Account flow or redirect | No staff workspace drawer |
| `/catalog` | Compatibility redirect to Outlet Management | Account flow or redirect | No staff workspace drawer |

## Extra permissions by task

| Task | Where to grant | Scope | Capability |
|---|---|---|---|
| `catalogue.edit` | All Products | Hotel | Review all catalogue groups and create or edit products |
| `catalogue.read` | All Products | Hotel | Review all catalogue groups, prices and stock and export PDFs |
| `destinations.read` | Destinations | Hotel | Review rooms, tables and directions |
| `finance.expenses` | Finance | Hotel | Read finance, record and submit expenses |
| `finance.read` | Finance | Hotel | Read financial reports, expenses, suppliers, budgets and business days |
| `information.print` | Guest Information Cards | Hotel | Preview and print the published guest card |
| `kitchen.advance` | Kitchen | Hotel or outlet | View, accept and advance whole tickets |
| `kitchen.availability` | Kitchen | Hotel or outlet | View tickets and change item availability |
| `kitchen.items` | Kitchen | Hotel or outlet | View tickets and update preparation items |
| `kitchen.read` | Kitchen | Hotel or outlet | View kitchen tickets |
| `manager.review` | Manager | Hotel | Review live service, schedules, adjustments and performance |
| `menus.read` | Outlet Menus | Hotel | Review the catalogue and outlet price lists |
| `breakfast.record` | Breakfast register | Hotel | Enter breakfasts and delivery charges on any date |
| `breakfast.supervise` | Breakfast register | Hotel | Supervise, correct and reassign breakfast deliveries |
| `orders.assignTeam` | All orders | Hotel or outlet | Review orders and reassign staff sales credit |
| `orders.reassign` | My orders | Hotel or outlet | Reassign own orders |
| `dispatch.manage` | Service dispatch | Hotel or outlet | Assign and escalate requests |
| `handover.manage` | Shift handover | Hotel or outlet | Resolve or reopen issues |
| `rota.review` | My shifts | Hotel | Review availability and proposed swaps |
| `approvals.review` | Approvals | Hotel | Review queues within existing decision permissions |
| `supplies.review` | My stock requests | Hotel | View team stock transfers |
| `orders.history` | My orders | Hotel or outlet | Review own order history in scope |
| `orders.read` | All orders | Hotel or outlet | Review all orders and bills in scope |
| `orders.take` | Place an order | Hotel or outlet | Take and review guest orders, place service requests and see own history |
| `outlets.read` | Outlet Management | Hotel | Review outlets and service hours |
| `qr.print` | Print QR Cards | Hotel | Generate and download cards with the approved hotel design |
| `reports.finance` | My Reports | Hotel | Open shared finance and payment reports |
| `reports.operations` | My Reports | Hotel | Open shared operations and product reports |
| `restaurant.read` | Restaurant setup | Hotel | Review menu categories, tables and table groups |
| `runner.deliver` | Runner | Hotel or outlet | View, claim and deliver orders |
| `runner.read` | Runner | Hotel or outlet | View the delivery queue |
| `sku.register` | SKU & Barcodes | Hotel | Look up and register product codes for review |
| `split.drinks` | Split orders | Hotel or outlet | Prepare routed drinks tickets |
| `split.food` | Split orders | Hotel or outlet | Prepare routed food tickets |
| `stock.manage` | Store & Inventory | Hotel | Manage stock with inventory operator permissions |
| `summary.read` | Sales summaries | Hotel or outlet | Review and print personal summaries |
| `tables.manage` | Table checks | Hotel or outlet | View, open, print and close settled checks |

## Team and service pages

| Page | Who can use it | Workflow |
|---|---|---|
| `/service-dispatch` | Administrators, managers, front desk and assigned service teams | View open requests by outlet, check urgency and escalate delays. Dispatchers can assign and reroute requests. |
| `/my-shifts` | Staff and rota reviewers | Review published shifts and send availability. A swap requires an eligible colleague, their acceptance and independent approval. |
| `/shift-handover` | Staff and handover leads | Assign issues, acknowledge them, add notes and track resolution between shifts. |
| `/approvals` | Administrators, managers, eligible accountants and delegated reviewers | Open the source order, expense, breakfast or inventory record. Each action still requires the relevant decision rights. |
| `/notifications` | Staff | Filter recent notifications, revisit linked records and mark messages read. |
| `/stock-requests` | Staff and supply reviewers | Request tracked products and follow transfers. Inventory permissions govern release and receipt of stock. |

## Delivery billing and reassignment

Choose a service date and **New delivery order** on Breakfast receipts. Select the room and guests, review delivery units and enter a reason. The bill shows ₦1,000 per delivery unit. A future booking creates an unpaid order for the selected date. Confirming the scheduled delivery uses the existing bill. Print a guest check while there is a balance. A cashier verifies payment before a paid receipt is available.

In All orders, My orders or Breakfast receipts, select **Reassign** for one order or **Bulk move** for up to 100 eligible staff orders on the current page. Select a recipient, enter a reason and review the selection. Only active order takers covering all selected outlets qualify. A batch with a changed amount, changed assignment or ineligible order is rejected together. Orders already credited to the recipient are skipped. The original order event, payment evidence, cash collection, delivery and outlet remain intact. The audit trail records each transfer with a common batch identifier. Breakfast supervisors can only use their breakfast permission for linked delivery bills.

## Staff workflows in MCP

Connect with the hotel selected to use the breakfast and team pages. With an outlet connection, order searches and moves are limited to that outlet. The tools use the staff member’s current assignments and hotel grants. A supervisor title by itself gives no extra permissions.

| Task | MCP tools | Connection group |
|---|---|---|
| Check active supervisors, outlet coverage and breakfast receipt access | `list_staff_supervisors` | Management |
| Review credited orders and eligible recipients | `list_all_orders`, `list_my_orders`, `preview_order_reassignment` | Orders |
| Transfer one or more orders | `prepare_order_reassignment` | Orders, plus Reception when relying on a breakfast delegation |
| Find a room, service record, balance or receipt | `list_breakfast_rooms`, `list_breakfast_receipts` | Reception |
| Create a delivery order, enter several rooms or correct an entry | `prepare_breakfast_delivery`, `prepare_breakfast_rooms`, `prepare_breakfast_update` | Reception |
| Print the delivery check or paid receipt | `get_order_document` with the bill’s order ID, outlet ID and document type | Printing |
| Dispatch and route service requests | `list_service_dispatch`, `prepare_service_dispatch` | Management |
| Availability, swaps and handover notes | `list_my_shifts`, `prepare_shift_request`, `list_shift_handovers`, `prepare_shift_handover` | Management |
| Review pending actions and mark personal notifications read | `list_staff_approvals`, `list_staff_notifications`, `prepare_read_notifications` | Management and the relevant source groups |
| Request supplies and follow transfers | `list_stock_requests`, `prepare_stock_request` | Catalogue |

For transfers, pass one to 100 distinct `orderIds` from the search results to the preview. Select a recipient returned for the entire batch. Use the same IDs, a `staffId`, a reason and a unique `idempotencyKey` for the proposal. The review shows the current staff member, destination, amount and version for each order. The final write rechecks permissions, eligibility, versions and amounts. A stale selection cancels the entire move. Orders already credited to the recipient are skipped.

For breakfast, use the service date and the room revision from the register. Select guest slots by their zero-based index. For an empty room supply one guest reference. A future delivery creates an unpaid bill on approval. To fulfil a scheduled delivery select all its guests and omit the payment method and quantity. The existing bill remains linked. Use `check` while a balance is due and `sales` once paid.

Follow the confirmation link for any proposed change. Breakfast changes and transfers require fresh identity verification. Check `get_command_status` for the outcome and reuse the same request key if a response was lost. Access revocation takes effect before approval. A transfer leaves payment collection and the original order entry intact.

### Refresh and verify a connection

1. Run `get_my_scope` and check the hotel, outlet and groups. Its `tools` list reflects the signed-in staff member’s current permissions. Compare that list with the tool names offered by your client. If available, `explain_my_access` accepts the client’s unprefixed names as `visibleTools` and returns the differences.
2. A compatible MCP client receives a list-change notification on a read when its grant has no current discovery record. On receipt it should call `tools/list` again. The server limits repeated notices for an ignored revision to one per hour. The `discovery.schemaRevision` value includes tool definitions. A matching `lastListedSchemaRevision` means this connection fetched that version. The client or workspace may still filter it.
3. For a [custom ChatGPT connection](https://developers.openai.com/plugins/deploy/connect-chatgpt), open the connection in Plugins, choose **Refresh** and start a new conversation. For a [managed workspace](https://learn.chatgpt.com/docs/enterprise/apps-and-connectors), an admin can refresh under **Plugins → App → Tools** and review the allowed actions. Keep staff permissions and approval requirements in place.
4. Verify the refreshed client by comparing names again. Use `list_staff_supervisors` and `preview_order_reassignment` for read-only transfer checks. Verification requires no proposal or approval.

## Verification

The staff route coverage test compares the permission directory with every route module. The API integration test exercises grants, revision conflicts, assignment scope, report shares, role checks and audit entries in a rolled-back transaction. Browser tests should use isolated responses for edits. Validate real hotel access through read-only service calls.

## Staff management and Director oversight

In Staff Web or the desktop workspace, open **Management → Staff management**. Directors use **Staff** in the oversight navigation. A recorded shift window shows the scheduled time in the property time zone. It does not establish attendance. The last sign-in time is historical.

* The roster excludes super admins, including users with a second role. Outlet-scoped directors and managers see the staff assigned to their outlets. An identity with a second assignment outside the manager’s scope is read-only.
* Managers can invite service, bar, front desk, kitchen, cashier and runner staff. Hotel administrators can also assign managers and accountants. A supervisor title on a manager assignment does not grant staff management. Reporting access alone does not grant it either.
* Select an eligible staff record to edit the profile, change an existing assignment or update account status. Review the details, give a reason and complete verification. Users cannot change their own records here. Role changes and suspensions end existing sessions. Deactivation also revokes badges and outstanding setup links.
* Super admins can open **Test accounts → Create test account**, choose a role and scope, review the account and send a setup invitation. Use **Resend invitation** to replace an unused link. The session shows **LIVE TEST**. Test identities cannot manage staff. Test accounts stay out of the ordinary directory and staff rankings. Live orders, stock movements, payments and audit history remain real. Use **Change status** to suspend or deactivate access when testing ends.

### Switching between regular staff and LIVE TEST

A property-wide Super Admin can use **Access & Audit → LIVE TEST Accounts** in QR Admin or **Management → Staff management** in Staff Web and the online POS.

1. In QR Admin, choose **Convert existing staff**. In Staff Web or POS, start in the ordinary staff directory.
2. Select the person and choose **Convert to LIVE TEST**. Check their email, roles and outlets. Give a reason, acknowledge the change and verify with MFA.
3. To reverse the change, open **Test accounts** or the QR Admin test directory, select the person and choose **Convert to regular staff**. Review and verify again.

Each switch ends existing server sessions. Sign in again with the same credentials. Badges, PINs, outlet access, account status and role assignments are retained. Super Admin identities, your own identity, externally managed SCIM accounts and identities with assignments outside the property cannot be switched. The append-only **Conversion history** records the administrator, person, time, direction and reason.

**Test transactions** shows orders placed by test operators, including those who have since returned to regular staff. **Test sales** on a profile limits the view to that operator. Use the date, outlet, status and archive filters to reconcile the totals. The end time is exclusive in the hotel's time zone. Orders placed by ordinary staff stay regular when their account changes. Crediting a different staff member does not change the original test classification. Handling payment for another person's order does not reclassify it.

In QR Admin use **Review active test orders for archiving** or **Data Management → Archive Sales → Order origin → LIVE TEST only**. Specify a past cutoff, review the selection, and verify with MFA. A conversion never archives or reverses any sale, payment or stock movement.

## Order review and breakfast records

A modified order carries the **Modified** label. Inspecting the history requires a supervisor or higher role for the outlet. Use **Not Paid** to find outstanding balances. The previous search phrase **Pending Payment** still works. Use **Pay** for one bill or **Bulk Pay** for eligible bills.

The breakfast daily report uses a stable ID in the form `BF-YYYYMMDD-HHHHHHHH` with the service date and first eight characters of the property ID. Reprinting or correcting the same service day keeps this ID.
