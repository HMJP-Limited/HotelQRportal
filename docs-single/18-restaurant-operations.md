# 18 — Restaurant Operations Extension

> **Doc control** — Status: Implemented and locally verified · Owner: F&B operations + Finance · Last reviewed: 2026-09-05 · Variant: single-tenant per-hotel.

This extension closes five restaurant-system capability groups: role-specific operational apps,
table operations, menu categories, expense control, and business-day history/closeout. It adds to
the QR-ordering product; it does not turn HotelQR into payroll, inventory, procurement, or general
ledger software.

## 1. Independent operational apps

Waiter, Kitchen, and Bar are separate Expo applications with independent names, schemes and bundle
identifiers (`com.hotelqr.waiter`, `com.hotelqr.kitchen`, `com.hotelqr.bar`). They share a reviewed
component package, not an application identity. A mobile sign-in names its required app role and is
refused unless the user has that exact assignment.

- Refresh credentials are random, rotating, family-revocable tokens stored with SecureStore. The
  apps never store the password and require HTTPS in production.
- Waiter shows active tables/orders, payment state and guest calls; claims/completes calls, transfers
  active orders between same-outlet tables, and performs the delivery handoff.
- Kitchen shows the coordinated KDS rail and controls ticket accept/start/ready. Bar shows only
  `kitchenStation=bar` lines and controls its item progress, so it cannot prematurely ready a ticket
  that still has kitchen work. Both support reasoned 86 actions.
- Active screens refresh every 12 seconds and on foreground. Mutating actions that fail because the
  network is unavailable enter an encrypted device queue; deterministic server transitions make
  replay safe. Validation/authorization failures are never queued.
- Store signing/submission still requires the operator's Expo, Apple and Google credentials. The
  repository verifies exportable Android application bundles independently of those credentials.

Developer bundlers have unique Docker-network origins: `hotelqrportal-rewards:8081`,
`hotelqrportal-waiter:8082`, `hotelqrportal-kitchen:8083`, and `hotelqrportal-bar:8084`. They are
development-only origins and must not be added to the production Cloudflare tunnel. Physical-device
testing uses an approved HTTPS/LAN DNS gateway, never a loopback address.

## 2. Menu category and table controls

`MenuCategory` is property-scoped, translated and ordered. It supports one parent, active/inactive
state, unique property code, no cycles, and no deactivation while an active child exists. Dishes
hold an optional category. Guest menus publish populated categories in configured order, offer a
sticky category navigator, and retain a safe “More” section for uncategorised dishes.

Tables retain their individual QR identities during a merge. `TableMerge` and append-style member
rows record the combined label, members, creator, dissolution actor/time/reason. A partial unique
index prevents one table joining two active merges, including concurrent requests. Splitting marks
the merge and member exit times; it does not delete history.

The staff Restaurant workspace exposes category create/rename/activation, table create/edit
(label, section, seats and guest directions), merge selection, split, and merge history. Catalog
provides category assignment for both new and existing dishes.

An active order can move only to another table in the same outlet. The update uses the order
revision as an optimistic lock and writes `OrderLocationEvent` in the same transaction. Database
triggers reject update/delete of location history. Closed orders cannot move.

## 3. Expense and budget control

The Finance workspace covers property-scoped expense categories, suppliers/payees, daily expense
drafts, references and remarks. The lifecycle is:

`draft/rejected → submitted → approved/rejected`, with `approved → voided`.

Only property/group administrators decide. An expense creator cannot approve their own expense.
Cash approval requires a matching open business day and atomically appends a negative cash
movement. Voiding before close appends a compensating movement; a cash expense cannot be voided
after close.

Recurring schedules support daily, weekly, monthly and yearly intervals, optional end dates, and
idempotent occurrence generation. Budgets may be property-, outlet-, category-, or combined-scope;
a null-aware database uniqueness rule prevents concurrent duplicate scope/period budgets.
The report returns revenue, historical item-snapshot COGS, gross profit, approved operating expense,
operating contribution, daily/category totals, missing-cost-line count, and budget spend/remaining/
utilisation. Money remains integer minor units with one ISO currency per record.

The staff Finance workspace exposes the complete controlled lifecycle: draft create/edit/submit,
independent approval/rejection, approved-expense void, category and supplier maintenance, budget
create/edit, recurring schedule pause/resume/generation, reporting, cash movements, and day close.

## 4. Business day and immutable history

Each outlet can have one open business day. Opening records business date, currency, float, actor,
time and notes. Paid-in, paid-out, adjustment and approved cash-expense movements are append-only;
database triggers reject update/delete.

Expected closing cash is calculated as:

`opening float + completed cash-on-delivery sales + signed cash movements`.

Closeout stores the expected value, independently counted cash, variance, actor, timestamp and notes
using optimistic concurrency. A closed day rejects new movements. The finance report and existing
audit log retain business and security history independently.

## 5. Authorization and verification

Every service re-validates property/outlet ownership after the route guard; group administrators
may cross properties only inside their own group. Creation references (category, supplier, outlet,
schedule, business day) must resolve to the same property. Critical mutations append the shared
audit log.

The PostgreSQL acceptance suite proves hierarchy cycle rejection, concurrent merge exclusion,
split retention, same-outlet order transfer, database-enforced location/cash immutability,
self-approval rejection, cash linkage, recurring idempotency, budget variance, historical COGS,
expected cash and close variance. See `apps/api/src/restaurant/restaurant-operations.integration.spec.ts`.

## 6. Operational runbook

1. Apply migrations `20260906010000_restaurant_operations` and
   `20260906013000_restaurant_operations_hardening` before deploying the application image.
2. Assign explicit `waiter`, `kitchen`, or `bar` outlet roles before distributing the matching app.
3. Create menu categories, then assign dishes in Catalog; uncategorised dishes remain visible.
4. Configure expense categories before recording expenses. Supplier is optional.
5. Open the outlet business day before cash expenses or service; count and close at shift end.
6. Investigate every non-zero close variance and missing-cost report line. Do not “correct” history;
   append a reasoned adjustment while the day is still open.
7. Back up PostgreSQL before migration and verify WAL/restore evidence per `11-deployment.md`.
