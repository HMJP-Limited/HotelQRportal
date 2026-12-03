import { McpFeatureCoverage } from './mcp-feature-coverage.js';
import { McpControls } from './mcp-controls.js';
import { TimeoutEditor } from './timeout-editor.js';
import { AccessPage, type AccessNavigation } from './access-ui.js';
import './staff-operations-plan.css';

const timeouts = [
  [
    'Staff access token',
    '10 minutes',
    'The portal requests another token while its refresh session is valid. Staff can continue working.',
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

export function StaffTimeouts({
  navigate,
  propertyId,
}: {
  navigate: AccessNavigation;
  propertyId: string;
}) {
  return (
    <AccessPage
      section="access/timeouts"
      navigate={navigate}
      title="Session & Link Timeouts"
      description="Review when staff sessions, credentials and one-time links expire."
    >
      <TimeoutEditor propertyId={propertyId} />
      <section className="staff-panel ops-plan">
        <h2>Other security durations</h2>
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
    </AccessPage>
  );
}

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
    'Manage per-client grants, enabled tool groups, outlet restrictions, connected users, last use, revoke and an emergency disable switch. Log staff, client, property, outlet, action, approval, outcome and correlation ID. Reuse notification delivery history and redact secrets from logs.',
  ],
  [
    'Delivery dependencies',
    'HotelQR issues its own OAuth tokens. ChatGPT discovers the registration endpoint, then staff sign in and approve their outlet. Other clients can use an approved HTTPS callback. Access tokens last up to ten minutes, refresh tokens rotate, and grants expire at the hotel’s maximum login duration. Editing a client or disabling the connector revokes its grants.',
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

export function StaffMcpPlan({
  navigate,
  propertyId,
}: {
  navigate: AccessNavigation;
  propertyId: string;
}) {
  return (
    <AccessPage
      section="access/staff-mcp"
      navigate={navigate}
      title="Staff Operations MCP"
      description="Connect approved assistants to HotelQR through the Model Context Protocol."
    >
      <McpControls key={propertyId} propertyId={propertyId} />
      <McpFeatureCoverage />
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
        <h2>Pilot and rollout choices</h2>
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
