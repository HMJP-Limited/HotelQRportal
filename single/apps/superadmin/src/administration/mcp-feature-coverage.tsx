type Feature = readonly [feature: string, implemented: string | null, portalOrLimit: string];

const groups: ReadonlyArray<{ title: string; rows: readonly Feature[] }> = [
  {
    title: 'MCP connection and permissions',
    rows: [
      [
        'Client sign-in',
        'Endpoint discovery, ChatGPT registration, staff sign-in with OAuth and PKCE, outlet consent, token refresh and revocation.',
        'Configure approved clients and permissions in QR Admin.',
      ],
      [
        'Identity and destinations',
        'get_my_scope, list_outlets and list_destinations show the permitted property, outlets, tables and shared rooms.',
        'Staff roles and outlet assignments are maintained in Staff Management.',
      ],
      [
        'Order and alert access',
        'list_orders, get_order and get_service_board show scoped orders. list_alerts and acknowledge_order_alert handle individual order revisions.',
        'An acknowledgement applies to the signed-in staff member.',
      ],
      [
        'Command confirmation',
        'Prepare a change for staff confirmation and track its outcome with get_command_status.',
        'Confirmation takes place in the staff portal.',
      ],
      [
        'Resources and prompts',
        'Scoped resources cover identity, outlets, service boards, menus and reports. Workflow prompts follow tool permissions.',
        'Client support determines how resources and prompts appear.',
      ],
      [
        'Connector administration',
        null,
        'Enable or disable the connector, register clients, select roles and tool groups, restrict outlets and revoke connections above.',
      ],
      [
        'Role verification',
        'Tool discovery and order reads enforce role and outlet scope.',
        'Verify each role using its own connection and known orders. Review Connected staff and Recent activity.',
      ],
    ],
  },
  {
    title: 'Staff operations and assisted ordering',
    rows: [
      [
        'Operations overview',
        'Read visible orders, service boards, details and alerts. Use get_my_activity for calendar totals at an outlet.',
        'Dashboard widgets, filters, saved screen state and sound preferences.',
      ],
      [
        'Personal order history',
        'Use list_my_orders for orders you took today, on a date or across all dates. Filter by table, room or order number.',
        'Open My orders for the interactive list.',
      ],
      [
        'Daily summaries',
        'Use get_my_daily_summary for personal items and collections. Finance roles can request get_outlet_daily_summary for an eligible outlet.',
        'Print or export the statement from Daily summary.',
      ],
      [
        'Place an order',
        'Search the menu, review a five-minute quote and confirm a staff-attributed order.',
        'Requires the Ordering group and an eligible role.',
      ],
      [
        'Pickup, table and room service',
        'Resolve the service destination and validate it when quoting the order.',
        'Maintain the outlet, table and room records.',
      ],
      [
        'Items and totals',
        'Review quantities, modifiers, native prices, VAT, service charge and eligible payments.',
        'Edit product definitions and pricing policies.',
      ],
      [
        'Checkout',
        'Get eligible payment options, start hosted card checkout and check payment status.',
        'Configure providers and outlet payment settings.',
      ],
      [
        'Staff alerts',
        'Review incoming guest orders with list_incoming_orders. Use mark_incoming_order_seen to acknowledge your own arrival.',
        'Enable browser notifications and change new-order sounds.',
      ],
    ],
  },
  {
    title: 'Kitchen, bar, delivery and guest services',
    rows: [
      [
        'Kitchen display',
        'Read tickets, accept eligible tickets, update station items and mark orders ready.',
        'Board layout and display filters.',
      ],
      [
        'Bar preparation',
        'Read eligible tickets and update bar items.',
        'Whole-order actions require the appropriate kitchen or management role.',
      ],
      [
        'Outlet controls',
        'Set temporary item availability and restore an item to service.',
        'Pause or resume the outlet and maintain its operating configuration.',
      ],
      [
        'Runner queue',
        'List deliveries, claim an order, start delivery and record handoff.',
        'Visibility follows the outlet and delivery assignment.',
      ],
      [
        'Delivery exceptions and proof',
        'Record item exceptions and prepare and confirm a protected proof upload.',
        'Upload the file using the returned upload instructions.',
      ],
      [
        'Guest service requests',
        'Read rates, list open requests, claim and complete requests.',
        'Define free or paid services and set unit prices.',
      ],
      [
        'Kitchen tickets',
        'Check print status and request a ticket retry.',
        'Configure printers, connections and routing.',
      ],
    ],
  },
  {
    title: 'Cashier, table checks, reception and handover',
    rows: [
      [
        'Manual transfers and POS payments',
        'Review outstanding collections and confirm the amount and payment reference.',
        'Staff verify bank credits and approved terminal receipts.',
      ],
      [
        'Cashier till',
        'Read related orders and prepare a business-day close.',
        'Open and close cashier shifts, collect drawer cash, count the drawer and record payouts.',
      ],
      [
        'Settlement reconciliation',
        'Confirm individual manual collections.',
        'Import and match a settlement batch.',
      ],
      [
        'Table checks and split payments',
        'List checks, preview payment shares and apply a share to an open round.',
        'Requires the relevant Reception or Payments tools.',
      ],
      [
        'Table transfers and groups',
        'Preview and apply transfers, list joined tables, merge tables and split groups.',
        'Edit seating, sections and the table directory.',
      ],
      [
        'Room folios and stays',
        'List eligible stays and download an A4 folio with property-wide consent.',
        'Register, move or check out a stay and manage charging permission.',
      ],
      [
        'Corrections',
        'Request refunds, voids or comps and independently approve or reject eligible requests.',
        'Record cash payouts and browse full adjustment history.',
      ],
      [
        'Service handover',
        'Review unresolved orders, runners and payments and submit a runner reassignment.',
        'The handover action applies to an individual assignment.',
      ],
    ],
  },
  {
    title: 'Outlet management, restaurant setup, catalogue and stock',
    rows: [
      [
        'Outlet management',
        'List authorized active outlets.',
        'Create and edit outlets, lead times, order limits and operating status.',
      ],
      [
        'Destinations',
        'Find outlet tables and shared property room numbers.',
        'Maintain rooms, tables, sections, seating and delivery instructions.',
      ],
      [
        'Restaurant setup',
        'Read destinations and manage operational table groups.',
        'Maintain menu categories and the table directory.',
      ],
      [
        'All Products, Red Menu, Blue Menu and Personal Care',
        'Search the sellable menu and read outlet product details and prices.',
        'Create, archive and categorize products. Switch between grid and table views.',
      ],
      [
        'Product Studio',
        'Read product details, outlet pricing and stock.',
        'Maintain images, translations, allergens, modifiers, costs and product history.',
      ],
      [
        'Outlet menus',
        'Read menu items, set temporary availability and publish supported price changes.',
        'Manage assignments, promotions and recommendations.',
      ],
      [
        'Bulk pricing',
        'Preview and publish outlet price changes with revision checks and property-wide consent.',
        'Change shared base prices and outlet assignments.',
      ],
      [
        'Inventory',
        'Read stock balances and reservations.',
        'Receive packs, transfer stock, enter physical counts, record waste and configure tracking.',
      ],
      [
        'Hotel services catalogue',
        'Read service rates and availability and handle guest requests.',
        'Create services and configure prices and availability.',
      ],
    ],
  },
  {
    title: 'Manager, workforce and finance',
    rows: [
      [
        'Service command',
        'Read the service board, order details, outlet shift report and pending corrections.',
        'Full property performance dashboard and historical management views.',
      ],
      [
        'Staff directory and schedules',
        'Read the team directory and roster, export authorized staff reports and prepare shift changes.',
        'Shift management requires the appropriate assignment or delegated task.',
      ],
      [
        'Manager approvals',
        'List pending corrections and submit an independent decision.',
        'Browse historical adjustments and search the audit trail.',
      ],
      [
        'Finance overview',
        'Read the financial summary for an outlet and period.',
        'Consolidated finance dashboard, cross-outlet comparisons and summary export.',
      ],
      [
        'Expenses',
        'Submit an existing outlet expense for approval.',
        'Create and edit expenses, maintain supporting records and manage the expense approval workflow.',
      ],
      [
        'Budgets and spending',
        'Read scoped financial summaries.',
        'Manage budgets, suppliers, expense categories and recurring expenses.',
      ],
      [
        'Business days',
        'List business days, preview closeout and submit counted cash.',
        'Open a business day and manage underlying cashier shifts and cash movements.',
      ],
    ],
  },
  {
    title: 'Staff reports and QR Admin reporting',
    rows: [
      [
        'My Reports',
        'List reports shared with the signed-in account within its grant.',
        'Saved views and advanced library filters.',
      ],
      [
        'Downloads',
        'Download an authorized report in PDF, XLSX or CSV.',
        'Requires Reports permission and access to the report.',
      ],
      [
        'Report notifications',
        'List and acknowledge personal report alerts with property-wide consent.',
        'Manage report delivery.',
      ],
      [
        'Report Library',
        'Read and download authorized reports. Owners can request a new report.',
        'Manage holds, retries and cancellations.',
      ],
      [
        'Report Schedules',
        'Owners can list schedules and prepare creation, edits or a pause for confirmation.',
        'Create, edit or pause daily, weekly, monthly, quarterly, semiannual and annual schedules.',
      ],
      [
        'Report Recipients',
        'Downloads enforce existing recipient grants.',
        'Verify recipients, change grants and manage sharing.',
      ],
      [
        'Report Delivery History',
        'Read personal report notifications.',
        'Search administrative history and manage attempts.',
      ],
    ],
  },
  {
    title: 'QR Admin notification settings',
    rows: [
      [
        'Notification Channels',
        'Eligible owners can inspect recent failed deliveries for an outlet.',
        'Configure channels and enable delivery.',
      ],
      [
        'Email Settings',
        null,
        'Configure SMTP, Resend or Brevo, sender identity and credentials, and send test email.',
      ],
      [
        'SMS Settings',
        null,
        'Configure providers, senders and credentials, and send test messages.',
      ],
      ['Webhook Settings', null, 'Manage endpoints, signing, event subscriptions and tests.'],
      ['Message Templates', null, 'Edit, localize, review and publish message wording.'],
      ['Event Rules', null, 'Map events to channels and select staff recipients.'],
      [
        'Unified Delivery History',
        'List recent outlet delivery failures.',
        'Search email, SMS and push history, inspect attempts and retry delivery.',
      ],
    ],
  },
  {
    title: 'QR Admin hotel settings, guest experience and printing',
    rows: [
      [
        'Command overview and live operations',
        'Read scoped orders, service boards, alerts and financial summaries.',
        'Review property-wide performance, people, integrations and recent activity.',
      ],
      [
        'Hotel configuration and General Settings',
        'Read hotel contact details with get_hotel_information.',
        'Maintain hotel identity, guest language, reservation links and general configuration.',
      ],
      [
        'Logos & Brand Kit',
        'Print output uses the configured hotel branding.',
        'Manage logos, colours and brand assets.',
      ],
      [
        'Portal Appearance and Guest Ordering',
        null,
        'Select portal and authentication designs, menu presentation and the guest language switcher.',
      ],
      [
        'Currency Settings and Allergen Policy',
        'Orders use the configured currency and applicable ordering rules.',
        'Edit supported currencies, exchange rates and the allergen switch or policy.',
      ],
      [
        'Data Retention',
        null,
        'Set retention periods and create or review annual financial archives.',
      ],
      [
        'QR Code Printing',
        'List printable cards and download up to five at a time as PDF, PNG or JPEG with the active design and supported paper size.',
        'Choose artwork and administer QR destinations and tokens.',
      ],
      [
        'Receipt Printing',
        'Download a guest check, sales, refund or digital receipt and eligible VAT documents. Station roles can download their preparation tickets.',
        'Select the active design, default POS paper and layout.',
      ],
      [
        'Kitchen Printing',
        'Inspect print status and retry a ticket.',
        'Configure printer connections and routing.',
      ],
    ],
  },
  {
    title: 'QR Admin payment settings',
    rows: [
      [
        'Payment Providers and checkout methods',
        'Read eligible methods for a destination and use approved payment workflows.',
        'Configure providers, credentials and outlet payment switches.',
      ],
      [
        'VAT & Service Charges',
        'Native order quotes include applicable VAT and service charges.',
        'Manage hotel-wide VAT, outlet rates, enablement and special rates.',
      ],
      [
        'Room Charges & PMS',
        'Use eligible room-charge workflows and read authorized folios.',
        'Configure PMS connections, credentials and posting policy.',
      ],
      [
        'FIRS eInvoicing',
        null,
        'Configure the merchant, provider, operating mode and transmission schedule.',
      ],
    ],
  },
  {
    title: 'QR Admin staff access, security and audit',
    rows: [
      [
        'Staff Management',
        'Owners can prepare new invitations, resends, reissues, email corrections and deletions in MCP, then approve them with MFA in QR Admin. Owners can also prepare role and outlet changes.',
        'Activate or suspend staff and edit employee records.',
      ],
      [
        'Staff Access Groups',
        'Review permissions and propose changes to groups, tasks, breakfast rights and transaction limits.',
        'Owner confirmation and current assignment details are required.',
      ],
      [
        'Account security and sign-in',
        'Connections use staff authentication, consent and applicable MFA.',
        'Owner setup, activation, passwords, MFA, passkeys, recovery and session management.',
      ],
      [
        'Session & Link Timeouts',
        'Native authentication enforces configured timeouts.',
        'Set idle lock, maximum login, invitation and password reset expiry.',
      ],
      [
        'Badge & PIN · ID Cards',
        null,
        'Manage badge and PIN policy, issue or revoke badges, select artwork and print ID cards.',
      ],
      ['Corporate SSO', null, 'Configure identity providers, access policy and verification.'],
      [
        'Audit History',
        'Tool activity and outcomes are recorded. Staff can check commands on their connection.',
        'Search or export the administrative audit trail.',
      ],
      [
        'Privacy & Data Requests',
        null,
        'Review consent, handle data requests and erase staff identities.',
      ],
    ],
  },
];

export function McpFeatureCoverage({
  tools,
}: {
  tools: { group: string; name: string; description: string }[];
}) {
  return (
    <section className="staff-panel ops-plan mcp-coverage" aria-labelledby="mcp-coverage-title">
      <h2 id="mcp-coverage-title">Capability catalogue</h2>
      <p>
        Explore MCP support by feature. Check Approved clients above for enabled tool groups. Staff
        roles, consent and outlet assignments determine access on each connection.
      </p>
      <details>
        <summary>Registered tools by permission group ({tools.length})</summary>
        <p>
          Each connection also has get_command_status for its own actions. Use get_my_scope to check
          the tools available after consent. A tool can require a particular duty, an open shift,
          fresh MFA or approval by a second person.
        </p>
        {[...new Set(tools.map((t) => t.group))].sort().map((group) => (
          <details key={group}>
            <summary>{group.replaceAll('_', ' ')}</summary>
            <dl>
              {tools
                .filter((t) => t.group === group)
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((t) => (
                  <div key={t.name}>
                    <dt>
                      <code>{t.name}</code>
                    </dt>
                    <dd>{t.description}</dd>
                  </div>
                ))}
            </dl>
          </details>
        ))}
      </details>
      {groups.map(({ title, rows }, index) => (
        <details key={title} open={index === 0}>
          <summary>{title}</summary>
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">MCP support</th>
                <th scope="col">Portal actions and limits</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([feature, implemented, limit]) => (
                <tr key={feature}>
                  <th scope="row">{feature}</th>
                  <td>
                    <span className="mcp-coverage__label" aria-hidden="true">
                      MCP support
                    </span>
                    {implemented ?? 'Portal only'}
                  </td>
                  <td>
                    <span className="mcp-coverage__label" aria-hidden="true">
                      Portal actions and limits
                    </span>
                    {limit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}
