import { AccessPage, type AccessNavigation } from './access-ui.js';
import './staff-operations-plan.css';

const timeouts = [
  [
    'Staff access token',
    '10 minutes',
    'The portal requests another token while its refresh session is valid. Staff can continue working.',
  ],
  [
    'Staff refresh session',
    '7 days from sign-in',
    'Rotating the refresh token keeps its original deadline. An access token already issued can last until its own expiry.',
  ],
  [
    'Idle staff workstation',
    'No inactivity limit',
    'A signed-in workstation currently has no separate timeout based on keyboard, touch or mouse activity.',
  ],
  [
    'Staff invitation',
    '48 hours',
    'Staff Management creates a single-use activation link. An administrator shares it securely. The API accepts 1–168 hours per invitation.',
  ],
  [
    'Password reset link',
    '2 hours',
    'Staff Management issues a single-use reset link. The API accepts 1–24 hours per reset.',
  ],
  [
    'Sensitive-action verification',
    '5 minutes',
    'A fresh step-up proof authorizes protected staff administration actions.',
  ],
  ['Authenticator setup', '10 minutes', 'Complete MFA enrolment before the pending setup expires.'],
  [
    'Passkey challenge',
    '5 minutes',
    'The sign-in or registration challenge expires if the ceremony is left unfinished.',
  ],
  [
    'Company SSO sign-in',
    '10 minutes',
    'Time allowed to finish the sign-in attempt with the identity provider.',
  ],
  [
    'Failed credential attempts',
    '15 minutes',
    'Five failures within a 15-minute window trigger a 15-minute credential lockout.',
  ],
  [
    'Staff ID badge',
    'Per card',
    'Set the expiry date when issuing the card in Badge & PIN · ID Cards. Revocation can end access sooner.',
  ],
];

export function StaffTimeouts({ navigate }: { navigate: AccessNavigation }) {
  return (
    <AccessPage
      section="access/timeouts"
      navigate={navigate}
      title="Session & Link Timeouts"
      description="Review when staff sessions, credentials and one-time links expire."
    >
      <section className="staff-panel ops-plan">
        <h2>Current behaviour</h2>
        <p>
          These are the current release defaults. Staff Management issues invitation and reset
          links. Account Security lists sessions and allows revocation. Login and link durations
          currently have no hotel-wide editor.
        </p>
        <div className="ops-plan__rows">
          {timeouts.map(([action, duration, effect]) => (
            <div className="ops-plan__row" key={action}>
              <h3>{action}</h3>
              <strong>{duration}</strong>
              <p>{effect}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="staff-panel ops-plan">
        <h2>Proposed controls for approval</h2>
        <ul>
          <li>
            Give the hotel owner separate settings for idle lock, maximum session length, invitation
            validity and reset validity. Show units, effective values and who last changed them.
          </li>
          <li>
            Start a shared-terminal pilot with a 15-minute idle lock, a one-minute warning and a
            12-hour maximum sign-in. Count genuine staff activity. Background polling must never
            keep an unattended terminal unlocked.
          </li>
          <li>
            Keep the current 48-hour invitation and two-hour reset defaults on migration. Display
            the exact local expiry before issuing a link. Apply changes to newly issued links and
            sessions and offer explicit revocation for existing access.
          </li>
          <li>
            Validate bounds on the server, require owner verification to save and audit the old and
            new values. Test expired links, refresh rotation, multiple tabs and an abandoned cashier
            workstation before rollout.
          </li>
        </ul>
      </section>
    </AccessPage>
  );
}

const features = [
  [
    'Identity and outlet scope',
    'All staff',
    'Discover assigned outlets, destinations and permitted actions. A staff member with one outlet should immediately see the right queue.',
    'get_my_scope · list_outlets · list_destinations',
    'Read pilot',
  ],
  [
    'Service board and orders',
    'Staff with order visibility',
    'Search by order number, outlet, stage and time. Return line quantities, modifiers, service notes, outstanding balance and a freshness timestamp.',
    'list_orders · get_order · get_service_board',
    'Read pilot',
  ],
  [
    'Assisted ordering',
    'Waiter, front desk and authorized managers',
    'Find products, validate availability and modifiers, resolve the room or table, and quote tax, service charge and eligible payment options. Confirm the quoted order with staff attribution.',
    'search_menu · quote_order · place_assisted_order',
    'Service pilot',
  ],
  [
    'Kitchen and bar',
    'Kitchen and bar teams within their station permissions',
    'Read the ticket queue and allergen flags, accept tickets, update individual items and mark ready. Respect the separate bar and whole-order permissions.',
    'list_tickets · accept_ticket · update_ticket_item · mark_order_ready',
    'Service pilot',
  ],
  [
    'Delivery and hotel requests',
    'Runner, waiter and eligible supervisors',
    'Claim a delivery, record handoff or an exception, and handle guest service requests. Fresh towels use the configured unit rate and quantity. Proof files follow the existing protected upload flow.',
    'list_deliveries · claim_delivery · record_handoff · resolve_service_request',
    'Service pilot',
  ],
  [
    'Tables, reception and handover',
    'Authorized front desk, waiters and supervisors',
    'Inspect table checks, room folios and shift activity. Preview table transfers, merges and check splits. Record unresolved payments and acknowledgements at shift handover.',
    'list_checks · preview_table_change · apply_table_change · get_folio · submit_handover',
    'Controlled rollout',
  ],
  [
    'Cashier and payments',
    'Authorized cashier actions and financial approvers',
    'Record transfer or terminal evidence, reconcile against the bank credit or approved slip and review outstanding amounts. Use provider checkout or existing verified room-charge flows. Approval follows the existing correction rules.',
    'get_payment_options · prepare_collection · confirm_collection · request_correction',
    'Controlled rollout',
  ],
  [
    'Catalogue, stock and outlets',
    'Property managers and authorized catalogue staff',
    'Look up shared products, images, outlet prices, stock and menu availability. Preview exact outlet changes before publishing bulk prices or marking items unavailable.',
    'get_product · list_stock · preview_outlet_prices · publish_outlet_prices · set_availability',
    'Controlled rollout',
  ],
  [
    'Shift planning and manager approvals',
    'Shift managers and designated approvers',
    'Read the scoped staff directory, roster, service exceptions and shift report. Check staff availability before proposing a shift change. Review the reason, amount and affected items for voids, discounts and corrections in the existing approval queue.',
    'list_shifts · get_shift_report · propose_shift_change · list_manager_actions · decide_manager_action',
    'Controlled rollout',
  ],
  [
    'Finance and reporting',
    'Staff with finance permissions or a report grant',
    'Read scoped totals, budgets and business days. Prepare expense and closeout requests for the designated approver. Deliver existing PDF, XLSX and CSV reports through access-checked downloads.',
    'get_finance_summary · submit_expense · prepare_closeout · list_my_reports · get_report_download',
    'Controlled rollout',
  ],
  [
    'Staff alerts and printing',
    'Subscribed staff and authorized print operators',
    'Surface actionable alerts and delivery failures, acknowledge alerts and request a receipt, kitchen ticket or QR card through its own print pipeline. Respect the admin-selected design and printer routing.',
    'list_alerts · acknowledge_alert · request_print · get_print_status',
    'Controlled rollout',
  ],
];
const requirements = [
  [
    'Connection and identity',
    'Expose a dedicated HTTPS Streamable HTTP endpoint. Pin a protocol revision for each supported client, publish capability discovery and test version negotiation. Use OAuth authorization code with PKCE, protected-resource metadata, audience-bound tokens and revocable per-user grants. Register approved clients in QR Admin.',
  ],
  [
    'Permissions and privacy',
    'Intersect the client grant with the signed-in staff member’s current role, property, outlet and entity scope on every call. Return a role-filtered tool list. Mask guest details, restrict allergen information to the relevant service task and treat guest notes as untrusted text. Credentials, invitation links and raw card data stay outside tool results.',
  ],
  [
    'Tools, resources and prompts',
    'Publish typed JSON input and output schemas and stable tool names. Offer scoped resources for outlet menus, order summaries and report metadata. Provide optional prompts for shift briefing, kitchen backlog and handover. Apply the same authorization when a resource URI is opened directly.',
  ],
  [
    'Writes and approvals',
    'Call the same HotelQR domain services as the portals. Show the exact destination, item quantities, charges, currency and effects before committing an order or financial change. Bind a short-lived approval to the actor, payload and revision. Require independent approval wherever the existing service requires it.',
  ],
  [
    'Retries and concurrency',
    'Use cursor pagination, bounded date ranges, UTC timestamps, currency codes and integer minor units. Writes carry an idempotency key and expected revision. Replaying a successful call returns the same result. A concurrent change requests a new preview. Return structured validation, permission, conflict and retry responses.',
  ],
  [
    'Integration administration',
    'Plan an owner console with per-client grants, enabled tool groups, outlet restrictions, connected users, last use, revoke and an emergency disable switch. Log staff, client, property, outlet, action, approval, outcome and correlation ID. Reuse notification delivery history and redact secrets from logs.',
  ],
  [
    'Delivery dependencies',
    'Choose an authorization provider and pilot client, inventory the native controller and permission for each tool, and version the tool schemas alongside HotelQR contracts. Add storage for client grants, idempotency results and approval receipts with retention dates. Run contract tests against a dedicated fixture database before enabling any hotel.',
  ],
  [
    'Reliability and support',
    'Set per-client and per-staff rate limits, operation deadlines, job status for long exports and printing, and bounded retries for transient failures. Monitor latency, errors, denied actions and duplicate commits. Supply an operator runbook for provider outages, revocation and rollback.',
  ],
];
const stages = [
  [
    '1. Read-only pilot',
    'Start with one outlet and one approved MCP client. Demonstrate a shift briefing and order lookup. Verify access for each staff role, cross-property isolation, pagination and immediate grant revocation.',
  ],
  [
    '2. Assisted service',
    'Enable kitchen, delivery and assisted ordering on a test property, then an opt-in outlet. Compare outcomes with the portal, including a stale price, simultaneous claims, a disabled payment method and a retry after a network interruption.',
  ],
  [
    '3. Financial and management actions',
    'Enable each tool group separately. Match receipt, VAT, service charge, inventory and audit records against native workflows. Verify dual control, export permissions and recovery from an interrupted payment confirmation.',
  ],
  [
    '4. Production acceptance',
    'Exercise the approved clients end to end using role-specific accounts. Load-test a shift change and a busy service period. Disable the connector during a rehearsal and verify that open orders remain manageable in the portals. Expand only after operations and finance sign off.',
  ],
];

export function StaffMcpPlan({ navigate }: { navigate: AccessNavigation }) {
  return (
    <AccessPage
      section="access/staff-mcp"
      navigate={navigate}
      title="Staff Operations MCP"
      description="Specification for connecting approved assistants to HotelQR through the Model Context Protocol."
    >
      <section className="staff-panel ops-plan">
        <h2>Proposal awaiting approval</h2>
        <p>
          Begin with read access to one outlet. Add order and delivery actions after staff verify
          the results against the portal. Introduce payments, pricing and financial approvals last.
          The capabilities below describe planned work.
        </p>
      </section>
      <section className="staff-panel ops-plan">
        <h2>Capability catalogue</h2>
        <p>
          Open a capability to review its intended users, behaviour and proposed tools. Final
          permissions must match the server-side rules for each action.
        </p>
        {features.map(([name, roles, scope, tools, phase]) => (
          <details key={name}>
            <summary>
              {name}
              <span>{phase}</span>
            </summary>
            <p>
              <strong>{roles}</strong>
            </p>
            <p>{scope}</p>
            <p className="ops-plan__tools">{tools}</p>
          </details>
        ))}
      </section>
      <section className="staff-panel ops-plan">
        <h2>Implementation contract</h2>
        {requirements.map(([name, body]) => (
          <details key={name}>
            <summary>{name}</summary>
            <p>{body}</p>
          </details>
        ))}
        <h3>Example order contract</h3>
        <p>
          <code>quote_order</code> takes an outlet, destination, item IDs, quantities and modifier
          IDs. Return a quote ID, expiry, itemized totals and supported payment methods.{' '}
          <code>place_assisted_order</code> accepts the confirmed quote, selected payment method and
          idempotency key. Return the order ID, number, payment state and receipt reference. If a
          price changes, require a fresh quote before submission.
        </p>
        <p>
          Official protocol guidance.{' '}
          <a href="https://modelcontextprotocol.io/specification/versioning">Version negotiation</a>{' '}
          ·{' '}
          <a href="https://modelcontextprotocol.io/specification/latest/basic/transports">
            Transports
          </a>{' '}
          ·{' '}
          <a href="https://modelcontextprotocol.io/specification/latest/basic/authorization">
            Authorization
          </a>{' '}
          · <a href="https://modelcontextprotocol.io/specification/latest/server/tools">Tools</a>
        </p>
      </section>
      <section className="staff-panel ops-plan">
        <h2>Rollout and acceptance</h2>
        {stages.map(([name, body]) => (
          <div key={name}>
            <h3>{name}</h3>
            <p>{body}</p>
          </div>
        ))}
      </section>
      <section className="staff-panel ops-plan">
        <h2>Decisions for the owner</h2>
        <ul>
          <li>Select the first client, pilot outlet and staff roles with access.</li>
          <li>
            Approve the initial read tools and decide which write groups can enter the second pilot.
          </li>
          <li>
            Name the operational and finance approvers, define audit retention and agree on the
            pilot acceptance checks.
          </li>
        </ul>
      </section>
    </AccessPage>
  );
}
