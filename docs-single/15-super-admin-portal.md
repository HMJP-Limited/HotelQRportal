# 15 — Hotel Super Admin Portal

> **Doc control** — Status: Implemented · Owner: Hotel owner / Security lead · Last reviewed:
> 2026-09-06 · Variant: single-owner, single-tenant per hotel.

## 1. Purpose

The Super Admin Portal is the hotel's owner command centre. It is the “God view” for the hotel:
one authenticated Hotel Super Admin can see all properties belonging to this hotel installation,
all outlets, live and recent orders, staff identities and access, finance summaries, configuration,
integration posture, and the immutable hotel audit trail.

It is **not** a vendor SaaS tenant console. There is no hotel/tenant selector, plan or billing
administration, cross-customer support access, or fleet impersonation in the active application.
Every database, Valkey instance, integration credential and audit stream belongs to this hotel
deployment.

## 2. Identity and authority

The Hotel Super Admin is the `group_admin` role in the normal hotel `User` and `RoleAssignment`
model. It is not a parallel identity. The same identity may enter the Staff Portal when the owner
needs a detailed operational workspace, but ordinary staff identities cannot enter the Super
Admin Portal.

`group_admin` is the full-control role within the current hotel group boundary. API authorization
is enforced on the server. The Super Admin UI is not an authorization boundary by itself.

The first Hotel Super Admin is claimed exactly once from the Super Admin Portal. The public status
endpoint reveals availability, never the setup secret. Creation requires a protected 32+ character
`SUPERADMIN_SETUP_TOKEN`, takes a PostgreSQL advisory lock, rechecks that no `group_admin` exists,
creates the owner and assignment, and appends `staff.super_admin.initialized` atomically. Setup is
permanently closed after a successful claim. Authenticator MFA is mandatory before the first
privileged session.

## 3. Relationship to the Staff Portal

| Surface            | Primary user                    | Responsibility                                                                                                      |
| ------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Super Admin Portal | Hotel owner / Hotel Super Admin | Whole-hotel oversight, access ownership, finance, configuration, audit, and intervention                            |
| Staff Portal       | Managers and operational staff  | Detailed daily workflows for catalog, orders, kitchen, bar, runner, restaurant, finance and assigned administration |

The owner creates staff invitations from **Staff & access**. The Staff Portal has no first-owner
registration form; while ownership is unclaimed, its `/setup` route transfers the browser to the
Super Admin Portal. After ownership exists, Staff `/login` accepts only existing or invited hotel
identities.

The owner command centre links to the Staff Portal for detailed operational work. Both portals use
the same short-lived hotel access JWT and rotating host-only refresh-session model, while storing
their browser access tokens under separate portal-specific keys.

## 4. Owner command centre

The active portal provides direct routes (no `/staff` prefix):

| Route                 | Capability                                                                  |
| --------------------- | --------------------------------------------------------------------------- |
| `/login` and `/setup` | Owner sign-in, one-time first-owner claim, and mandatory MFA enrollment     |
| `/`                   | Whole-hotel command metrics, orders, accountable activity and operating map |
| `/operations`         | Live order/SLA monitoring and outlet pause/resume controls                  |
| `/team`               | Staff directory, invitations, role scope, suspension and reactivation       |
| `/finance`            | Revenue, COGS, gross profit, expenses, contribution and budget position     |
| `/configuration`      | Property profile, outlet inventory and integration posture                  |
| `/audit`              | Newest hotel audit events                                                   |

The overview refreshes every ten seconds and live operations every five seconds. Write operations
continue through the existing audited hotel administration and manager services.

## 5. Deployment

The SPA lives at `single/apps/superadmin`, uses the stable Docker-network origin
`http://hotelqrportal-superadmin:3003`, and is served by Caddy at `SUPERADMIN_SITE_ADDRESS`.
`SUPERADMIN_PUBLIC_ORIGIN` is the browser-visible HTTPS owner origin reported to the Staff Portal.
The API remains `http://hotelqrportal-api:3001` inside the project network. Do not use localhost,
loopback addresses, or container IPs for these links.

For the current deployment:

- Super Admin: `https://qr-admin.ternopildew.com`
- Staff: `https://staff.ternopildew.com`

## 6. Future multi-tenant plan

Multi-tenant SaaS is a future deployment variant documented in `../docs-saas/`. A vendor fleet
control plane would be a separate future system with separate operator identities and no implicit
hotel-data access. It must never replace, weaken, or be confused with this hotel's owner role.
Experimental platform-control source, schema and migration artifacts have been removed from the
active repository. Any future implementation starts from the approved SaaS trust model.
