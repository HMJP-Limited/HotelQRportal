import { CustomGroups } from './custom-groups.js';
import { useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Layers3,
  LockKeyhole,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  GROUP_CATEGORIES,
  greetingRights,
  greetingTasks,
  STAFF_TASKS,
  STAFF_ACCESS_GROUPS,
  STAFF_PORTAL_PAGES,
  STAFF_ACTION_ACCESS,
  canOpenStaffPage,
  canPerformStaffAction,
  staffGroupIdentity,
  type StaffAccessRole,
  type StaffPortalPage,
} from '@hotelqr/contracts';
import { AccessPage, AccessMetric, type AccessNavigation } from './access-ui.js';
import { AdminDialog } from './dialog.js';
import './access-groups.css';

type Group = (typeof STAFF_ACCESS_GROUPS)[number];
type Column = {
  id: string;
  label: string;
  allowed: (role: StaffAccessRole) => boolean;
  detail?: string;
};
const pageColumn = (path: StaffPortalPage['to'], label?: string): Column => {
  const page = STAFF_PORTAL_PAGES.find((p) => p.to === path)!;
  return {
    id: path,
    label: label ?? page.label,
    allowed: (role) => canOpenStaffPage(staffGroupIdentity(role), page),
  };
};
const ownerColumn: Column = {
  id: 'admin',
  label: 'QR Admin',
  allowed: (role) => role === 'group_admin',
  detail:
    'Staff management, hotel settings, payment settings, access controls and audit history. Requires hotel-wide Super Admin access.',
};
const operationalDuties: Column[] = [
  {
    id: 'operational-team',
    label: 'Manage operational staff',
    allowed: (role: StaffAccessRole) =>
      ['hotel_manager', 'property_admin', 'group_admin'].includes(role),
    detail:
      'General Managers can manage operational staff and shift supervisors across their assigned hotel with MFA.',
  },
  {
    id: 'dispatch-team',
    label: 'Assign and escalate guest requests',
    allowed: (role: StaffAccessRole) =>
      ['hotel_manager', 'property_admin', 'group_admin', 'front_desk'].includes(role),
  },
  {
    id: 'complaint-team',
    label: 'Manage guest complaints in handovers',
    allowed: (role: StaffAccessRole) =>
      ['hotel_manager', 'property_admin', 'group_admin'].includes(role),
  },
  {
    id: 'rota-review',
    label: 'Review availability and decide shift swaps',
    allowed: (role) => ['hotel_manager', 'group_admin', 'property_admin'].includes(role),
    detail: 'The requester and the proposed replacement cannot approve a swap.',
  },
  {
    id: 'supplies-review',
    label: 'Review stock requests and transfer status',
    allowed: (role) => ['hotel_manager', 'group_admin', 'property_admin'].includes(role),
  },
  {
    id: 'queue-review',
    label: 'Review pending operational requests',
    allowed: (role) =>
      ['hotel_manager', 'group_admin', 'property_admin', 'accountant'].includes(role),
    detail: 'Financial decisions require separate authority.',
  },
];
const views = {
  greetings: {
    label: 'Greetings',
    columns: greetingTasks.map((t): Column => ({
      id: t,
      label: STAFF_TASKS[t][1],
      allowed: (role) => greetingRights(staffGroupIdentity(role), 'reference-property').includes(t),
    })),
  },
  operations: {
    label: 'Daily operations',
    columns: [
      pageColumn('/'),
      pageColumn('/assisted-orders'),
      pageColumn('/assisted-orders/cashier'),
      pageColumn('/assisted-orders/table-checks'),
      pageColumn('/kds'),
      pageColumn('/runner'),
      pageColumn('/manager'),
      pageColumn('/greetings'),
      {
        id: 'staff-shifts',
        label: 'Staff shifts',
        allowed: (role: StaffAccessRole) =>
          ['hotel_manager', 'supervisor', 'manager', 'group_admin', 'property_admin'].includes(
            role,
          ),
      },
      pageColumn('/finance'),
      {
        id: 'accounts',
        label: 'Accounts dashboard',
        allowed: (role: StaffAccessRole) =>
          ['group_admin', 'property_admin', 'manager', 'hotel_manager', 'accountant'].includes(
            role,
          ),
      },
      {
        id: 'stores',
        label: 'Stock dashboard',
        allowed: (role: StaffAccessRole) =>
          [
            'group_admin',
            'property_admin',
            'manager',
            'hotel_manager',
            'accountant',
            'stock_keeper',
          ].includes(role),
      },
      {
        id: 'stock-records',
        label: 'Stock entry',
        allowed: (role: StaffAccessRole) =>
          ['group_admin', 'property_admin', 'stock_keeper'].includes(role),
        detail:
          'Receiving, stock counts, movements and handovers within assigned locations. Location duties govern approvals.',
      },
      pageColumn('/reports'),
      pageColumn('/security', 'Own security'),
    ],
  },
  reporting: {
    label: 'Reporting defaults',
    columns: [
      {
        id: 'transactions',
        label: 'Transaction Centre',
        allowed: (role) =>
          [
            'director',
            'group_admin',
            'property_admin',
            'manager',
            'hotel_manager',
            'accountant',
          ].includes(role),
      },
      {
        id: 'god',
        label: 'God View',
        allowed: (role) =>
          ['director', 'group_admin', 'manager', 'hotel_manager', 'accountant'].includes(role),
      },
      {
        id: 'tax',
        label: 'Tax & Compliance',
        allowed: (role) => ['director', 'group_admin', 'accountant'].includes(role),
      },
      {
        id: 'export',
        label: 'Print and export',
        allowed: (role) => ['director', 'group_admin', 'manager', 'accountant'].includes(role),
      },
    ] as Column[],
  },
  management: {
    label: 'Management & admin',
    columns: [
      ...operationalDuties,
      pageColumn('/management/outlets'),
      pageColumn('/management/destinations'),
      pageColumn('/management/dishes', 'Product catalogue'),
      pageColumn('/management/outlet-menu'),
      pageColumn('/restaurant'),
      pageColumn('/management/qr-cards'),
      pageColumn('/management/guest-information'),
      ownerColumn,
    ],
  },
  actions: {
    label: 'Key actions',
    columns: [
      'confirm',
      'acceptOrder',
      'updateItemStatus',
      'claimOrder',
      'requestAction',
      'approve',
      'decideExpense',
    ].map((id): Column => {
      const action = STAFF_ACTION_ACCESS.find((a) => a.id === id)!;
      return {
        id,
        label: action.label,
        detail: action.note,
        allowed: (role) => canPerformStaffAction(staffGroupIdentity(role), action),
      };
    }),
  },
};
function AccessValue({ allowed }: { allowed: boolean }) {
  return (
    <span className={`ag-permission ${allowed ? 'ag-permission--yes' : ''}`}>
      {allowed ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
      {allowed ? 'Allowed' : 'Restricted'}
    </span>
  );
}
function csvCell(value: string) {
  const safe = /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
function downloadMatrix() {
  const rows = [['Access group', 'Role', 'Area', 'Page or action', 'Access', 'Scope', 'Notes']];
  for (const group of STAFF_ACCESS_GROUPS) {
    const identity = staffGroupIdentity(group.role);
    for (const page of STAFF_PORTAL_PAGES)
      rows.push([
        group.name,
        group.role,
        'Staff page',
        page.label,
        canOpenStaffPage(identity, page) ? 'Allowed' : 'Restricted',
        group.scope,
        'Page visibility; scoped API permissions still apply.',
      ]);
    for (const item of views.greetings.columns)
      rows.push([
        group.name,
        group.role,
        'Greetings',
        item.label,
        item.allowed(group.role) ? 'Allowed' : 'Restricted',
        group.scope,
        group.category,
      ]);
    for (const item of operationalDuties)
      rows.push([
        group.name,
        group.role,
        'Operations',
        item.label,
        item.allowed(group.role) ? 'Allowed' : 'Restricted',
        group.scope,
        item.detail ?? '',
      ]);
    for (const item of views.reporting.columns)
      rows.push([
        group.name,
        group.role,
        'Reporting defaults',
        item.label,
        item.allowed(group.role) ? 'Allowed' : 'Restricted',
        group.scope,
        'Subject to assigned scope and reporting profile.',
      ]);
    for (const action of STAFF_ACTION_ACCESS)
      rows.push([
        group.name,
        group.role,
        'API action',
        action.label,
        canPerformStaffAction(identity, action) ? 'Allowed' : 'Restricted',
        group.scope,
        action.note,
      ]);
    rows.push([
      group.name,
      group.role,
      'Admin portal',
      'QR Admin',
      ownerColumn.allowed(group.role) ? 'Allowed' : 'Restricted',
      group.scope,
      ownerColumn.detail!,
    ]);
  }
  const url = URL.createObjectURL(
    new Blob(['\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'hotelqr-staff-access-groups.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function AccessGroupsPage({
  navigate,
  property,
}: {
  navigate?: AccessNavigation;
  property?: string | null;
}) {
  const [view, setView] = useState<keyof typeof views>('operations');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Group | null>(null);
  const query = search.trim().toLocaleLowerCase();
  const groups = GROUP_CATEGORIES.flatMap((category) =>
    STAFF_ACCESS_GROUPS.filter((g) => g.category === category).sort(
      (a, b) => Number(b.role === 'hotel_manager') - Number(a.role === 'hotel_manager'),
    ),
  ).filter((group) =>
    `${group.name} ${group.role} ${group.description} ${group.category}`
      .toLocaleLowerCase()
      .includes(query),
  );
  const columns = views[view].columns;
  return (
    <AccessPage
      title="Staff Access Groups"
      description="Compare the pages and workflow permissions available to every staff group. Choose the right access before assigning a role."
      section="access/groups"
      navigate={navigate}
    >
      {property && (
        <CustomGroups
          key={property}
          property={property}
          inspect={(role) => setSelected(STAFF_ACCESS_GROUPS.find((g) => g.role === role) ?? null)}
        />
      )}
      <div className="ag-intro">
        <div>
          <span className="ag-reference">
            <ShieldCheck aria-hidden="true" /> Built-in access reference
          </span>
          <p>
            The General Manager reports to the board. Shift Supervisors and Stock Keepers share a
            supervisory rank. Category and rank do not grant permissions. Open a group to review
            each duty.
          </p>
        </div>
        <div className="ag-actions">
          <button className="policy-secondary" type="button" onClick={downloadMatrix}>
            <Download aria-hidden="true" /> Download full matrix
          </button>
          <a
            className="policy-primary"
            href="/access/staff"
            onClick={(e) => {
              if (navigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                navigate('access/staff');
              }
            }}
          >
            Manage staff <ExternalLink aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="access-metrics access-metrics--three">
        <AccessMetric
          icon={Users}
          label="Access groups"
          value={STAFF_ACCESS_GROUPS.length}
          detail="Built-in roles with defined responsibilities"
        />
        <AccessMetric
          icon={Layers3}
          label="Staff pages"
          value={STAFF_PORTAL_PAGES.length}
          detail="Shared with the staff portal navigation"
        />
        <AccessMetric
          icon={LockKeyhole}
          label="QR Admin access"
          value="Owner only"
          detail="Staff roles do not grant entry to QR Admin"
        />
      </div>
      <GroupDifferences />
      <section className="ag-panel" aria-labelledby="ag-table-title">
        <header className="ag-panel-header">
          <div>
            <h2 id="ag-table-title">Access comparison</h2>
            <p>Read-only reference. Role assignments are managed in Staff Management.</p>
          </div>
          <label className="ag-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Search access groups"
              placeholder="Search groups or roles…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </header>
        <div className="ag-toolbar">
          <div className="ag-views" role="group" aria-label="Access comparison view">
            {Object.entries(views).map(([id, option]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => setView(id as keyof typeof views)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span role="status">
            {groups.length} of {STAFF_ACCESS_GROUPS.length} groups
          </span>
        </div>
        <p className="ag-scroll-hint" id="ag-table-help">
          Scroll the table sideways to compare every permission. The group name stays visible.
        </p>
        <div
          className="ag-table-scroll"
          role="region"
          aria-label="Staff access comparison table"
          tabIndex={0}
          aria-describedby="ag-table-help"
        >
          <table className="ag-table">
            <caption className="ag-sr-only">
              {views[view].label}: access for each built-in staff role
            </caption>
            <thead>
              <tr>
                <th scope="col">Access group</th>
                {columns.map((column) => (
                  <th scope="col" key={column.id} title={column.detail}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.role}>
                  <th scope="row">
                    <button
                      className="ag-group-link"
                      type="button"
                      onClick={() => setSelected(group)}
                      aria-label={`View ${group.name} access details`}
                    >
                      <small>{group.category}</small>
                      <strong>{group.name}</strong>
                      <code>{group.role}</code>
                      <span>View details →</span>
                    </button>
                  </th>
                  {columns.map((column) => (
                    <td key={column.id}>
                      <AccessValue allowed={column.allowed(group.role)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!groups.length && (
          <div className="ag-empty">
            <Search aria-hidden="true" />
            <h3>No groups match your search</h3>
            <p>Try a role such as manager, kitchen or front desk.</p>
            <button className="policy-secondary" type="button" onClick={() => setSearch('')}>
              Clear search
            </button>
          </div>
        )}
        <footer className="ag-table-footer">
          <span>
            <Check aria-hidden="true" /> Allowed within assigned scope
          </span>
          <span>
            <X aria-hidden="true" /> Not granted by this group alone
          </span>
        </footer>
      </section>
      <div className="ag-guidance">
        <section>
          <h2>Pages and actions are separate</h2>
          <p>
            Opening a page does not grant every action on it. For example, bar staff can update
            preparation items but cannot accept whole orders. Open a group to review the
            action-level limits.
          </p>
        </section>
        <section>
          <h2>Access follows the assignment</h2>
          <p>
            Property and outlet restrictions still apply. Multiple roles contribute permissions only
            within their assigned scope. Super Admin privileges require an entire-property
            assignment.
          </p>
        </section>
        <section>
          <h2>Protected administration</h2>
          <p>
            Super Admins manage security, payment settings and audit history in QR Admin. General
            Managers manage operational staff in the Staff Portal. Personal account security is
            available to every signed-in staff member for their own account.
          </p>
        </section>
      </div>
      {selected && <GroupDetails group={selected} close={() => setSelected(null)} />}
    </AccessPage>
  );
}
function GroupDetails({ group, close }: { group: Group; close: () => void }) {
  const identity = staffGroupIdentity(group.role);
  const pages = STAFF_PORTAL_PAGES.filter((page) => canOpenStaffPage(identity, page));
  return (
    <AdminDialog title={`${group.name} access`} close={close} drawer>
      <div className="ag-detail">
        <span className="ag-reference">
          {group.category} · <code>{group.role}</code>
        </span>
        <p>{group.description}</p>
        <section className="ag-scope">
          <h3>Reporting defaults</h3>
          <p>
            {views.reporting.columns
              .filter((item) => item.allowed(group.role))
              .map((item) => item.label)
              .join(' · ') || 'No reporting access by default'}
          </p>
        </section>
        <section className="ag-scope">
          <h3>Assignment scope</h3>
          <p>{group.scope}</p>
          <p>
            This describes one role on an active account. It is not a simulation of an individual’s
            combined assignments.
          </p>
        </section>
        <section>
          <h3>
            Staff pages <span className="ag-count">{pages.length}</span>
          </h3>
          <ul className="ag-page-list">
            {pages.map((page) => (
              <li key={page.to}>
                <Check aria-hidden="true" />
                <span>
                  {page.label}
                  <small>{page.description}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>Greetings &amp; Celebrations</h3>
          <p>
            Outlet assignments are limited to overview and cards. Sensitive duties require hotel
            scope.
          </p>
          <dl className="ag-action-list">
            {views.greetings.columns.map((item) => (
              <div key={item.id}>
                <dt>{item.label}</dt>
                <dd>
                  <AccessValue allowed={item.allowed(group.role)} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h3>Workflow permissions</h3>
          {group.role === 'hotel_manager' && (
            <p>
              Entire property access includes read-only finance, kitchen, bar, room delivery and
              stock oversight. Managers can decide eligible staffing requests. They cannot release
              payments or approve financial adjustments.
            </p>
          )}
          <dl className="ag-action-list">
            {operationalDuties.map((item) => (
              <div key={item.id}>
                <dt>
                  {item.label}
                  <small>{item.detail}</small>
                </dt>
                <dd>
                  <AccessValue allowed={item.allowed(group.role)} />
                </dd>
              </div>
            ))}
          </dl>
          <dl className="ag-action-list">
            <div>
              <dt>Supervise shifts and decide extension requests</dt>
              <dd>
                <AccessValue
                  allowed={[
                    'hotel_manager',
                    'supervisor',
                    'manager',
                    'group_admin',
                    'property_admin',
                  ].includes(group.role)}
                />
              </dd>
            </div>
          </dl>
          <p className="ag-muted">
            API permissions below remain subject to scope, ownership, status and any required
            approvals. Some API actions have no dedicated page for this group.
          </p>
          <dl className="ag-action-list">
            {STAFF_ACTION_ACCESS.map((action) => (
              <div key={action.id}>
                <dt>
                  {action.label}
                  <small>{action.note}</small>
                </dt>
                <dd>
                  <AccessValue allowed={canPerformStaffAction(identity, action)} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="ag-scope">
          <h3>QR Admin portal</h3>
          <AccessValue allowed={ownerColumn.allowed(group.role)} />
          <p>{ownerColumn.detail}</p>
        </section>
      </div>
    </AdminDialog>
  );
}

function GroupDifferences() {
  const [a, left] = useState(0),
    [b, right] = useState(1);
  const pair = [STAFF_ACCESS_GROUPS[a], STAFF_ACCESS_GROUPS[b]];
  const rows = [
    ...STAFF_PORTAL_PAGES.map((p) => ({
      name: 'Page · ' + p.label,
      check: (g: Group) => canOpenStaffPage(staffGroupIdentity(g.role), p),
    })),
    ...STAFF_ACTION_ACCESS.map((p) => ({
      name: 'Action · ' + p.label,
      check: (g: Group) => canPerformStaffAction(staffGroupIdentity(g.role), p),
    })),
    ...operationalDuties.map((p) => ({
      name: 'Operations · ' + p.label,
      check: (g: Group) => p.allowed(g.role),
    })),
    ...views.reporting.columns.map((p) => ({
      name: 'Report · ' + p.label,
      check: (g: Group) => p.allowed(g.role),
    })),
  ]
    .map((r) => ({ ...r, values: pair.map(r.check) }))
    .filter((r) => r.values[0] !== r.values[1]);
  return (
    <details className="ag-panel" style={{ padding: 16 }}>
      <summary>
        <strong>Compare two roles</strong> · {rows.length} differences
      </summary>
      <p>
        Default permissions only. Use Staff Management → Roles &amp; scope for individual access.
      </p>
      {[left, right].map((set, i) => (
        <label key={i}>
          {i ? ' Compare with ' : 'First role '}
          <select value={i ? b : a} onChange={(e) => set(+e.target.value)}>
            {STAFF_ACCESS_GROUPS.map((g, j) => (
              <option key={j} value={j}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Permission</th>
              {pair.map((g, i) => (
                <th key={i}>
                  {g.name} · {g.scope}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                {r.values.map((v, j) => (
                  <td key={j}>
                    <AccessValue allowed={v} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
