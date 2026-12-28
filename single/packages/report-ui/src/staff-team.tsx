import { ReasonField } from './reason-field.js';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  UsersRound,
  UserRoundCheck,
  UserRoundX,
  UserRoundMinus,
  Mail,
  Clock3,
  CalendarDays,
  MapPin,
  Search,
  ArrowDownAZ,
  RotateCcw,
  ChevronRight,
  ContactRound,
  LockKeyhole,
  BriefcaseBusiness,
  History,
  FlaskConical,
  UserPlus,
  RefreshCw,
  ShieldCheck,
  Pencil,
  UserRoundCog,
  ArrowLeft,
} from 'lucide-react';
import { TestActivity } from './test-activity.js';
import './oversight.css';
import './staff-team.css';

type Assignment = { id: string; role: string; outletId: string | null };
type Person = {
  id: string;
  name: string;
  email: string | null;
  contact: boolean;
  phone: string | null;
  employeeNumber: string | null;
  jobTitle: string | null;
  department: string | null;
  employmentType: string;
  status: string;
  updatedAt: string;
  createdAt: string;
  activatedAt: string | null;
  invitedAt: string | null;
  suspendedAt: string | null;
  deactivatedAt: string | null;
  lastAuthenticatedAt: string | null;
  editable: boolean;
  roleAssignments: Assignment[];
  inShift: boolean;
  shift: {
    startsAt: string;
    endsAt: string;
    outletId: string | null;
    origin: string;
    extensions: { requestedEnd: string }[];
  } | null;
};
type Directory = {
  canExport?: boolean;
  canHistory?: boolean;
  hotel: { name: string; timeZone: string };
  full: boolean;
  manageFull: boolean;
  managedOutlets: string[];
  readOnly: boolean;
  canTest: boolean;
  testing: boolean;
  outlets: { id: string; name: string }[];
  roles: string[];
  departments: string[];
  titles: string[];
  staff: Person[];
};
type Operation = 'convert' | 'resend' | 'invite' | 'profile' | 'status' | 'assignment';
const roleNames: Record<string, string> = {
  property_admin: 'Hotel administrator',
  waiter: 'Service team',
  group_admin: 'Super Admin',
  ceo: 'CEO',
  hotel_manager: 'General Manager (Hotel Manager)',
  supervisor: 'Shift Supervisor',
  bar: 'Bar team',
  front_desk: 'Front desk',
  accountant: 'Accountant',
  stock_keeper: 'Stock keeper',
};
const label = (v: string) =>
  roleNames[v] ?? v.charAt(0).toUpperCase() + v.slice(1).replaceAll('_', ' ');
const outlet = (data: Directory, id: string | null) =>
  id ? (data.outlets.find((o) => o.id === id)?.name ?? 'Assigned outlet') : 'Entire property';
const role = (u: Person, r: Assignment) =>
  r.role === 'manager' && /\bsupervisor\b/i.test(u.jobTitle ?? '') ? 'Supervisor' : label(r.role);
const options = (values: string[]) =>
  values.map((v) => (
    <option key={v} value={v}>
      {label(v)}
    </option>
  ));
const scopes = (d: Directory) => (
  <>
    {d.manageFull && <option value="property">Entire property</option>}
    {d.outlets
      .filter((o) => d.manageFull || d.managedOutlets.includes(o.id))
      .map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
  </>
);
const titles = {
  convert: 'Change account type',
  invite: 'Invite staff',
  profile: 'Edit profile',
  assignment: 'Change assignment',
  status: 'Change status',
  resend: 'Resend invitation',
};
export function StaffDirectory({
  property,
  actor,
  outletId = '',
  request: api,
  admin = false,
  directorSettings,
  downloadReport,
}: {
  property: string;
  actor: string;
  outletId?: string;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  admin?: boolean;
  downloadReport?: (url: string, kind: string, ids: string[], outletId: string) => Promise<string>;
  directorSettings?: (id: string) => ReactNode;
}) {
  const profileRef = useRef<HTMLElement>(null);
  const [testing, setTesting] = useState(admin);
  const [view, setView] = useState<'directory' | 'sales' | 'history'>('directory');
  const [focus, setFocus] = useState('');
  const [form, setForm] = useState<{
    action: Operation;
    person?: Person;
    assignment?: Assignment;
  }>();
  const root = '/api/v1/staff/oversight/' + property + '/team';
  const mode = testing ? '?testing=true' : '';

  const q = useQuery({
    queryKey: ['staff-team', property, actor, testing],
    queryFn: () => api<Directory>(root + mode),
    gcTime: 0,
    retry: false,
    refetchInterval: form ? false : 60000,
  });
  const d = q.data;
  const [message, notice] = useState('');
  const [saving, busy] = useState(false);
  const [error, fail] = useState('');
  const [filter, search] = useState('');
  const [state, status] = useState('');
  const [site, scope] = useState('');
  const [sort, orderBy] = useState('name');
  const [position, filterRole] = useState('');
  const [selected, select] = useState('');
  const reset = () => {
    search('');
    status('');
    scope('');
    filterRole('');
    orderBy('name');
    select('');
  };
  function open(action: Operation, person?: Person, assignment?: Assignment) {
    notice('');
    fail('');
    setForm({ action, person, assignment });
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form || saving) return;
    const { person: u, action, assignment } = form;
    const fields = new FormData(e.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    const profile = {
      name: value('name'),
      employmentType: value('employmentType'),
      jobTitle: value('jobTitle') || null,
      department: value('department') || null,
      employeeNumber: value('employeeNumber') || null,
    };
    const grant = {
      role: value('role'),
      outletId: value('outletId') === 'property' ? null : value('outletId'),
    };
    const resend = action === 'resend';
    const body = resend
      ? { email: u!.email, invitedAt: u!.invitedAt }
      : u
        ? {
            action,
            reason: value('reason'),
            updatedAt: u.updatedAt,
            ...(action === 'convert'
              ? { toTest: !testing, reviewed: true }
              : action === 'status'
                ? { status: value('status') }
                : action === 'assignment'
                  ? { assignment: assignment!.id, ...grant }
                  : { profile }),
          }
        : { ...profile, ...grant, email: value('email') };
    busy(true);
    fail('');
    try {
      const result = await api<{ delivery?: string }>(
        root + '/' + (u?.id ?? 'invite') + (resend ? (testing ? '/resend-test' : '/resend') : mode),
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
      notice(
        action === 'convert'
          ? u!.name +
              ' is now ' +
              (testing ? 'a regular staff member.' : 'a LIVE TEST account.') +
              ' Previous sessions have ended.'
          : u && !resend
            ? 'Changes saved for ' + u.name + '.'
            : result.delivery === 'email_accepted'
              ? 'Invitation sent.'
              : 'Invitation recorded. Email delivery was not confirmed. Check delivery in QR Admin.',
      );
      reset();
      select(u?.id ?? '');
      setForm(undefined);
      if (action === 'convert') setTesting(!testing);
      else await q.refetch();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save staff changes.');
    } finally {
      busy(false);
    }
  }
  if (q.isError)
    return (
      <main className="ov">
        <p role="alert">Staff details unavailable. Check your connection and assigned role.</p>
        <button onClick={() => q.refetch()}>Retry</button>
      </main>
    );
  if (!d) return <main className="ov">Loading staff…</main>;
  const time = (v: string | null) =>
    v
      ? new Date(v).toLocaleString('en-GB', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: d.hotel.timeZone,
        })
      : '—';
  const location = outletId || site;
  const roles = Array.from(
    new Set(d.staff.flatMap((u) => u.roleAssignments.map((r) => role(u, r)))),
  ).sort();
  const terms = filter.trim().toLowerCase().split(/\s+/);
  const matches = d.staff.filter(
    (u) =>
      ((!location && !position) ||
        u.roleAssignments.some(
          (r) =>
            (!location || !r.outletId || r.outletId === location) &&
            (!position || role(u, r) === position),
        )) &&
      terms.every((term) =>
        [
          u.name,
          u.employeeNumber,
          u.email,
          u.phone,
          u.department,
          u.jobTitle,
          ...u.roleAssignments.flatMap((r) => [role(u, r), outlet(d, r.outletId)]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term),
      ),
  );
  const test = (u: Person, key: string) => !key || (key === 'shift' ? u.inShift : u.status === key);
  const shown = matches
    .filter((u) => test(u, state))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name);
      if (sort === 'reverse') return -byName;
      if (sort === 'recent') return b.updatedAt.localeCompare(a.updatedAt) || byName;
      if (sort === 'shift') return Number(b.inShift) - Number(a.inShift) || byName;
      return byName;
    });
  const person = shown.find((u) => u.id === selected) ?? shown[0];
  async function download(kind: string) {
    if (!downloadReport || !d?.canExport || saving || !person) return;
    const directory = kind === 'directory';
    const args = new URLSearchParams({
      testing: String(testing),
      ...(!directory && { employee: person.id }),
    });
    busy(true);
    fail('');
    notice('');
    try {
      notice(
        await downloadReport(
          root + '/reports/' + kind + '?' + args,
          kind,
          directory ? shown.map((x) => x.id) : [person.id],
          outletId || site,
        ),
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to download the report.');
    } finally {
      busy(false);
    }
  }
  const cards = [
    ['', testing ? 'Test accounts' : 'All staff', UsersRound],
    ['active', 'Active', UserRoundCheck],
    ['shift', 'In shift window', Clock3],
    ['invited', 'Invited', Mail],
    ['suspended', 'Suspended', UserRoundX],
    ['inactive', 'Inactive', UserRoundMinus],
  ] as const;
  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((n) => n.charAt(0))
      .join('')
      .toUpperCase();
  const badge = (row: Person) => (
    <span className="team-state" data-status={row.status}>
      {label(row.status)}
    </span>
  );
  const u = form?.person;
  const action = form?.action;
  const shift = person?.shift;
  return (
    <main className="ov staff-team">
      <div className="team-head team-title">
        <span className="team-symbol">
          <UsersRound size={24} />
        </span>
        <div>
          <h1>
            {testing ? 'Live test accounts' : d.readOnly ? 'Staff directory' : 'Staff management'}
          </h1>
          <p>
            {d.hotel.name} ·{' '}
            {outletId ? outlet(d, outletId) : d.full ? 'Entire property' : 'Assigned outlets'} ·{' '}
            {d.hotel.timeZone}{' '}
          </p>
        </div>
        {d.canExport && downloadReport && view === 'directory' && !form && (
          <button disabled={saving || !shown.length} onClick={() => void download('directory')}>
            <ArrowDownAZ />
            Staff list PDF · {shown.length}
          </button>
        )}
        {d.readOnly && (
          <span className="team-lock">
            <LockKeyhole size={14} /> Read only
          </span>
        )}
        {!form && (
          <>
            {view === 'directory' && (
              <button
                onClick={() => q.refetch()}
                aria-label="Refresh staff"
                disabled={q.isFetching}
              >
                <RefreshCw /> Refresh
              </button>
            )}
            {d.canTest && (
              <button
                onClick={() => {
                  reset();
                  notice('');
                  setView('directory');
                  setTesting(!testing);
                }}
              >
                {testing ? (
                  <>
                    <UsersRound />
                    {admin ? 'Convert existing staff' : 'Staff directory'}
                  </>
                ) : (
                  <>
                    <FlaskConical />
                    Test accounts
                  </>
                )}
              </button>
            )}
            {!d.readOnly && view === 'directory' && (!admin || testing) && (
              <button className="team-primary" onClick={() => open('invite')}>
                <UserPlus />
                {testing ? 'Create test account' : 'Invite staff'}
              </button>
            )}
          </>
        )}
      </div>
      {testing && (
        <p className="team-warning">
          Live test accounts have the same role permissions as regular staff. Orders, payments and
          stock are real. Their actions remain in the audit trail. Disable access when testing ends.
        </p>
      )}
      {d.canTest && !form && (
        <nav className="ov-row test-tabs" aria-label="Account records">
          <button aria-pressed={view === 'directory'} onClick={() => setView('directory')}>
            <UsersRound />
            {testing ? 'Test directory' : 'Staff directory'}
          </button>
          <button
            aria-pressed={view === 'sales'}
            onClick={() => {
              setFocus('');
              setView('sales');
            }}
          >
            <FlaskConical />
            Test transactions
          </button>
          <button
            aria-pressed={view === 'history'}
            onClick={() => {
              setFocus('');
              setView('history');
            }}
          >
            <ShieldCheck />
            Conversion history
          </button>
        </nav>
      )}
      {message && <p role="status">{message}</p>}
      {view !== 'directory' && d.canTest ? (
        <TestActivity
          key={view + focus}
          {...{ view, api, actor, root, admin, property, focus, time }}
          outlets={d.outlets}
          staff={d.staff}
        />
      ) : form ? (
        <form className="ov-box team-form" onSubmit={submit}>
          <button type="button" disabled={saving} onClick={() => setForm(undefined)}>
            <ArrowLeft />
            Cancel
          </button>
          <h2>
            {action === 'convert'
              ? testing
                ? 'Convert to regular staff'
                : 'Convert to LIVE TEST'
              : testing && !u
                ? 'Create test account'
                : titles[form.action]}
            {u && ' · ' + u.name}
          </h2>
          {(action === 'invite' || action === 'profile') && (
            <div className="team-fields">
              <label>
                Full name
                <input name="name" required maxLength={160} defaultValue={u?.name} />
              </label>
              {!u && (
                <label>
                  Email
                  <input type="email" name="email" required maxLength={320} />
                </label>
              )}
              <label>
                Employee number
                <input
                  name="employeeNumber"
                  maxLength={80}
                  defaultValue={u?.employeeNumber ?? ''}
                />
              </label>
              <label>
                Employment type
                <select name="employmentType" defaultValue={u?.employmentType}>
                  {options(['employee', 'contractor', 'temporary', 'agency'])}
                </select>
              </label>
              <label>
                Department
                <select name="department" defaultValue={u?.department ?? ''}>
                  <option value="">Unassigned</option>
                  {options(d.departments)}
                </select>
              </label>
              <label>
                Job title
                <select name="jobTitle" defaultValue={u?.jobTitle ?? ''}>
                  <option value="">Unassigned</option>
                  {options(d.titles)}
                </select>
              </label>
            </div>
          )}
          {(action === 'invite' || action === 'assignment') && (
            <div className="team-fields">
              <label>
                Access role
                <select name="role" required defaultValue={form.assignment?.role ?? ''}>
                  <option value="" disabled>
                    Select role
                  </option>
                  {options(d.roles.filter((r) => !u || r !== 'director'))}
                </select>
              </label>
              <label>
                Access scope
                <select
                  name="outletId"
                  required
                  defaultValue={form.assignment ? (form.assignment.outletId ?? 'property') : ''}
                >
                  <option value="" disabled>
                    Select scope
                  </option>
                  {scopes(d)}
                </select>
              </label>
            </div>
          )}
          {action === 'status' && u && (
            <label>
              Change from {label(u.status)} to
              <select name="status" required defaultValue="">
                <option disabled value="">
                  Select status
                </option>
                {options(
                  (u.status === 'invited'
                    ? ['inactive']
                    : ['active', 'suspended', 'inactive']
                  ).filter((v) => v !== u.status),
                )}
              </select>
            </label>
          )}
          {action === 'convert' && u && (
            <section className="team-warning">
              <b>
                {u.email} · {label(u.status)}
              </b>
              {u.roleAssignments.map((r) => (
                <p key={r.id}>
                  {role(u, r)} · {outlet(d, r.outletId)}
                </p>
              ))}
              <p>
                {testing
                  ? 'This account will return to the regular staff directory. New orders will be regular sales.'
                  : 'This account will move to the test directory and leave staff rankings. Role permissions stay the same. New orders still affect real payments and stock.'}
              </p>
              <p>
                All sessions will end. Credentials, badges, roles, permissions and past sales stay
                unchanged. This change is permanently logged.
              </p>
            </section>
          )}
          {u && action !== 'resend' && (
            <label>
              Reason for change
              <ReasonField category="access" name="reason" required minLength={8} maxLength={500} />
            </label>
          )}
          <p>
            {action === 'convert'
              ? 'Verify the account and enter a reason before completing MFA.'
              : action === 'resend'
                ? 'The current setup link will be replaced. A fresh invitation will be sent to ' +
                  u!.email +
                  '.'
                : !u
                  ? 'An invitation will be emailed to this address. The recipient must complete setup to sign in.'
                  : action === 'assignment'
                    ? 'Changing an assignment signs the user out.'
                    : action === 'status'
                      ? 'Suspension signs the user out. Marking inactive also revokes badges and setup links.'
                      : 'This updates the staff record. Changes are logged.'}
          </p>
          <label className="team-check">
            <input type="checkbox" required />I have reviewed{' '}
            {testing ? 'this live test account' : 'the staff details'} and confirm this action.
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="team-primary" disabled={saving}>
            {saving
              ? 'Saving…'
              : action === 'convert'
                ? 'Confirm conversion'
                : u && action !== 'resend'
                  ? 'Save changes'
                  : 'Send invitation'}
          </button>
        </form>
      ) : (
        <>
          <div className="directory-filters">
            <label>
              Find staff
              <span className="team-search">
                <Search size={17} />
                <input
                  type="search"
                  placeholder="Name, number, role or department"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </span>
            </label>
            <label>
              Role
              <select value={position} onChange={(e) => filterRole(e.target.value)}>
                <option value="">All roles</option>
                {roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            {!outletId && (
              <label>
                Outlet
                <select value={site} onChange={(e) => scope(e.target.value)}>
                  <option value="">All assigned outlets</option>
                  {d.outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button onClick={reset}>
              <RotateCcw />
              Reset filters
            </button>
          </div>
          <div className="team-counts" role="group" aria-label="Filter staff by status">
            {cards.map(([k, text, Icon]) => (
              <button key={k} aria-pressed={k === state} onClick={() => status(k)}>
                <Icon />
                <span>{text}</span>
                <strong>{matches.filter((u) => test(u, k)).length}</strong>
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <div className="team-empty">
              <UsersRound size={32} />
              <h2>{d.staff.length === 0 ? 'No staff in this directory' : 'No matching staff'}</h2>
              {(filter || state || position || site) && (
                <button onClick={reset}>Clear filters</button>
              )}
            </div>
          ) : (
            <div className="team-body">
              <div className="team-index">
                <div className="team-head">
                  <h2 aria-live="polite">
                    {shown.length} {shown.length === 1 ? 'record' : 'records'}
                  </h2>
                  <div className="team-sort">
                    <ArrowDownAZ size={16} />
                    <select
                      value={sort}
                      onChange={(e) => orderBy(e.target.value)}
                      aria-label="Sort staff"
                    >
                      <option value="name">Name A–Z</option>
                      <option value="reverse">Name Z–A</option>
                      <option value="recent">Last updated</option>
                      <option value="shift">In shift first</option>
                    </select>
                  </div>
                </div>
                <div
                  className="directory-people"
                  key={[filter, state, site, sort, position].join('|')}
                  aria-label="Staff records"
                  role="group"
                >
                  {shown.map((row) => (
                    <button
                      key={row.id}
                      aria-pressed={person === row}
                      aria-controls="staff-profile"
                      onClick={(e) => {
                        select(row.id);
                        const panel = profileRef.current;
                        if (
                          panel &&
                          panel.getBoundingClientRect().top >
                            e.currentTarget.getBoundingClientRect().bottom
                        ) {
                          panel.focus({ preventScroll: true });
                          panel.scrollIntoView({ block: 'start' });
                        }
                      }}
                    >
                      <span className="directory-avatar" aria-hidden="true">
                        {initials(row.name)}
                      </span>
                      <span className="team-person">
                        <b>{row.name}</b>
                        <small>
                          {[
                            row.employeeNumber,
                            row.jobTitle ||
                              row.roleAssignments.map((r) => role(row, r)).join(', ') ||
                              'No role',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                        {row.inShift && (
                          <small className="team-duty">
                            <Clock3 size={13} /> In shift window
                          </small>
                        )}
                      </span>
                      {badge(row)}
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              </div>
              {person && (
                <section
                  ref={profileRef}
                  tabIndex={-1}
                  id="staff-profile"
                  className="team-info"
                  aria-label="Staff profile"
                >
                  <div className="team-head team-profile">
                    <span className="directory-avatar" aria-hidden="true">
                      {initials(person.name)}
                    </span>
                    <div>
                      <h2>{person.name}</h2>
                      <p>
                        {[person.jobTitle, person.department, label(person.employmentType)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {badge(person)}
                  </div>
                  {d.canExport && downloadReport && (
                    <div className="team-pdf" aria-label="Employee reports">
                      <span>Download PDF</span>
                      {['Biodata', 'Shifts', 'Full report'].map((label, i) => (
                        <button
                          key={label}
                          disabled={saving}
                          onClick={() => void download(['biodata', 'shifts', 'full'][i]!)}
                        >
                          {label}
                        </button>
                      ))}
                      <small>
                        {d.canHistory
                          ? 'Sign-in history is limited to single-property accounts.'
                          : 'Reports include only the details your access allows.'}
                      </small>
                    </div>
                  )}
                  {person.editable && (
                    <div className="team-actions">
                      <button onClick={() => open('profile', person)}>
                        <Pencil />
                        Edit profile
                      </button>
                      {d.canTest && (
                        <>
                          <button onClick={() => open('convert', person)}>
                            <FlaskConical />
                            {testing ? 'Convert to regular staff' : 'Convert to LIVE TEST'}
                          </button>
                          <button
                            onClick={() => {
                              setFocus(person.id);
                              setView('sales');
                            }}
                          >
                            Test sales
                          </button>
                        </>
                      )}
                      {d.canTest && person.status === 'invited' && person.invitedAt && (
                        <button onClick={() => open('resend', person)}>
                          <Mail /> Resend invitation
                        </button>
                      )}
                      {(person.status !== 'invited' || testing) &&
                        !(testing && person.status === 'inactive' && !person.activatedAt) && (
                          <button onClick={() => open('status', person)}>
                            <UserRoundCog />
                            Change status
                          </button>
                        )}
                    </div>
                  )}

                  <div className="team-facts">
                    <div>
                      <h3>
                        <BriefcaseBusiness /> Roles and outlets
                      </h3>
                      {person.roleAssignments.map((r) => (
                        <div className="team-grant" key={r.id}>
                          <ShieldCheck size={17} />
                          <span>
                            {role(person, r)} · {outlet(d, r.outletId)}
                          </span>
                          {person.editable &&
                            person.roleAssignments.every(
                              (v) => d.roles.includes(v.role) && v.role !== 'director',
                            ) && (
                              <button onClick={() => open('assignment', person, r)}>
                                Change assignment
                              </button>
                            )}
                        </div>
                      ))}
                      {admin &&
                        testing &&
                        person.roleAssignments.some((r) => r.role === 'director') &&
                        directorSettings?.(person.id)}
                      {!person.roleAssignments.length && <p>No active assignments</p>}
                    </div>
                    <div>
                      <h3>
                        <CalendarDays /> {person.inShift ? 'Current shift' : 'Shift schedule'}
                      </h3>
                      {shift ? (
                        <>
                          <p>
                            <b>
                              {time(shift.startsAt)} – {time(shift.endsAt)}
                            </b>
                          </p>
                          <p className="team-location">
                            <MapPin size={14} />
                            {outlet(d, shift.outletId)} · {label(shift.origin)}
                          </p>
                          {shift.extensions.map((x) => (
                            <p key={x.requestedEnd}>
                              Extension requested until {time(x.requestedEnd)}
                            </p>
                          ))}
                        </>
                      ) : (
                        <p>No current or upcoming shift recorded.</p>
                      )}
                    </div>
                  </div>
                  <div className="team-details">
                    <h3>
                      <ContactRound /> Employee details
                    </h3>
                    <dl>
                      <div>
                        <dt>Employee number</dt>
                        <dd>{person.employeeNumber || '—'}</dd>
                      </div>
                      <div>
                        <dt>Department</dt>
                        <dd>{person.department || 'Unassigned'}</dd>
                      </div>
                      {person.contact && (
                        <>
                          <div>
                            <dt>Email</dt>
                            <dd>{person.email || '—'}</dd>
                          </div>
                          <div>
                            <dt>Phone</dt>
                            <dd>{person.phone || '—'}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </div>
                  <div className="team-details">
                    <h3>
                      <History /> Account activity
                    </h3>
                    <dl>
                      {Object.entries({
                        'Last sign-in':
                          person.contact &&
                          (person.lastAuthenticatedAt
                            ? time(person.lastAuthenticatedAt)
                            : 'No sign-in recorded'),
                        'Last updated': time(person.updatedAt),
                        Created: time(person.createdAt),
                        Invited: person.invitedAt && time(person.invitedAt),
                        Activated: person.activatedAt && time(person.activatedAt),
                        Suspended: person.suspendedAt && time(person.suspendedAt),
                        Deactivated: person.deactivatedAt && time(person.deactivatedAt),
                      }).map(
                        ([k, v]) =>
                          v && (
                            <div key={k}>
                              <dt>{k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ),
                      )}
                    </dl>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
