# Breakfast management

## 1. Today’s access and service

**Current RC46 pilot** · Open More → Breakfast register. The register is online and covers the hotel’s rooms. One complimentary meal is included per occupied room each morning. A second guest needs approval and a reason before staff can request their meal. A room can hold up to 12 guest references.

### Current role defaults

| Staff assignment                                                                                                                                                                                                                                            | Available actions by default                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kitchen                                                                                                                                                                                                                                                     | View the register and reports. Mark requested meals ready.                                                                                        |
| Waiter or runner                                                                                                                                                                                                                                            | Kitchen actions plus meal requests, declines, no-shows and restaurant service. Confirm room delivery when the assignment covers Rooms.            |
| Front desk                                                                                                                                                                                                                                                  | Service actions plus occupancy checks and additional guest registration. Room delivery still requires Rooms scope.                                |
| Cashier                                                                                                                                                                                                                                                     | Service actions plus delivery and payment confirmation where the cashier assignment covers Rooms.                                                 |
| Outlet manager                                                                                                                                                                                                                                              | Service actions for eligible assignments. Extra approval and correction require separate authority.                                               |
| Hotel-wide manager, property admin or group admin                                                                                                                                                                                                           | Occupancy, guests, approval, service, preparation, delivery, correction and reporting. Payment needs cashier access or a breakfast payment grant. |
| **Scope matters.** Role defaults combine eligible assignments at the property. Restaurant and Rooms are the relevant outlets. Delivery requires one active Rooms outlet accepting orders. The register can still show rooms when collection is unavailable. |

### Grant a staff member approval today

In QR Admin, open Staff Management → employee → Roles & scope → Breakfast permissions. Set Approve extra breakfasts to Allow, review the other effective rights, save and complete owner verification. Saving signs that employee out on all devices. Plan changes between shifts.
The ten controls support Role default, Allow and Block. They apply across the hotel for breakfast only. Blocking the register disables every breakfast task. A payment grant only authorises breakfast payments. Blocking approval for an employee does not turn off the hotel’s requirement.

### Delivery example

Two approved guests eat in the restaurant for free. If both meals travel together, staff can select one delivery unit (₦1,000) or two (₦2,000). The default is one. Confirming delivery creates one bill. Another trip creates another bill. Confirm the POS transaction or bank credit before recording payment.

## 2. Recommended restaurant workflow

**Proposed for review** · Give the restaurant team one shared breakfast workspace. Open each employee’s most relevant queue first. Let a named shift lead run the entire morning without giving every employee general cashier or management rights.

### Service sequence

| Stage          | Who handles it and what changes                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Open service   | Front desk or a designated restaurant lead verifies occupied and vacant rooms. Flag unknown rooms, changed stays and arrivals separately.                                |
| Check in       | A host or waiter finds the room and guest reference. Show included, used and remaining meals. Reserve one entitlement for the current stay and service date.             |
| Request extras | Submit only the extra serving for review. The included serving can proceed. Show the decision and reason to the requester immediately.                                   |
| Prepare        | Kitchen sees meal, modifiers, allergy instructions, quantity and destination. Add accepted and preparing before ready. Hide guest identity and money unless required.    |
| Hand over      | A waiter confirms dine-in service. A runner claims a trip, confirms the room and guest count, then records delivery. Keep failed attempts separate from completed trips. |
| Collect        | Cashier sees unpaid trips and verifies payment against the correct bill. Separate recording evidence from verification where required. Retain the normal Till controls.  |
| Close          | Lead checks unanswered rooms, unfinished meals, exceptions and outstanding bills. Export a dated snapshot, with later corrections shown separately.                      |

### Recommended QR Admin controls

Add Hotel configuration → Breakfast Management with Service hours, Entitlements, Approvals, Delivery, Payments, Reports and Audit. Keep individual exceptions in Roles & scope. Show the effective permission and the reason before saving.
Use four action policies — blocked, allowed, approval required or a named delegate. Apply property restrictions first. Explicit blocks win. Approval authority is separate from the right to request. Require a second person for exceptional approvals. Let administrators set outlet, start date, expiry and maximum quantity for a delegation.
**Recommended default** · Keep one included breakfast. Require approval for extras from a supervisor or designated restaurant lead. Offer automatic extras up to a configurable limit, with anything above it routed for approval, or disallow extras entirely. If nobody responds, keep the extra pending and alert the shift lead.

## 3. Reports and operational checks

**RC46 today** · Select the service date and choose Summary. One detailed report covers all rooms. It lists occupancy, unconfirmed rooms, guest references, waiting and approval states, selections, ready meals, served guests, declines, no-shows, meals served, delivery bills, charge units, methods and balances. Individual delivery bills and receipts are separate documents.

### Implemented in the test build

| Entry point                                                                                                                                                                                                                                                                                                                 | What staff can select                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Breakfast → Period reports                                                                                                                                                                                                                                                                                                  | Weekly, monthly, yearly or custom dates up to 370 days. Includes totals, service outcomes, meal counts, delivery charges, outstanding balances and a daily breakdown.              |
| My orders                                                                                                                                                                                                                                                                                                                   | Today, specific date, weekly, monthly, custom dates up to 370 days or all dates. Outlet, status, search and staff restrictions remain in effect.                                   |
| Daily summary → Period                                                                                                                                                                                                                                                                                                      | Daily, weekly, monthly or custom dates up to 31 days. Print full, without transactions, orders only or payments only. Existing outlet permissions, Excel and PDF remain available. |
| Weeks run Sunday through Saturday. Choose any date in the period. Current periods end today in hotel time. A date range includes both endpoints. An occupied room on two mornings counts as two occupied room-days. Days without records are identified by the coverage count and excluded from guest outcomes.             |
| **Financial reading** · Breakfast amounts follow the service date. A bill shared by two guests counts once. The balance is current when the report is generated. Use the sales payment report to reconcile collections by payment date. A prepaid, credited or refunded bill must not be inferred from billed totals alone. |
| **Paper** · The configured paper controls printing. Tests covered 58 mm, 76 mm and 80 mm rolls, A5, A4 and US Letter. The wider rolls use a maximum 72 mm print width. Check physical output before rollout.                                                                                                                |

### Next reports and controls

Separate operational counts from access to names and financial figures. Add an exceptions report for approvals, rejected requests, reopened entries and changes after close. Include requester, decision maker, time, reason, quantity, previous value and replacement value. Keep existing records on rejection or correction.
Validate duplicate serving attempts on two tills, room moves, early checkout, an absent approver, a failed trip, payment retry and a late adjustment. Keep shared breakfast online until a shared ledger can prevent two disconnected tills from spending the same entitlement.
