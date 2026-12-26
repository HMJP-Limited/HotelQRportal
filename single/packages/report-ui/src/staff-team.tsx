import { ReasonField } from './reason-field.js';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  UsersRound,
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
  email: string;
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
  hotel: { name: string; timeZone: string };
  full: boolean;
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
  manager: 'Manager',
  bar: 'Bar team',
  front_desk: 'Front desk',
  accountant: 'Accountant',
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
    {d.full && <option value="property">Entire property</option>}
    {d.outlets.map((o) => (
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
  request: api,
  admin = false,
  directorSettings,
}: {
  property: string;
  actor: string;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  admin?: boolean;
  directorSettings?: (id: string) => ReactNode;
}) {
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
  const [selected, select] = useState('');
  const reset = () => {
    search('');
    status('');
    scope('');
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
        root + '/' + (u?.id ?? 'invite') + (resend ? '/resend-test' : mode),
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
  const matches = d.staff.filter(
    (u) =>
      (!site || u.roleAssignments.some((r) => !r.outletId || r.outletId === site)) &&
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
        .includes(filter.trim().toLowerCase()),
  );
  const test = (u: Person, key: string) => !key || (key === 'shift' ? u.inShift : u.status === key);
  const shown = matches.filter((u) => test(u, state));
  const person = shown.find((u) => u.id === selected) ?? shown[0];
  const cards = [
    ['', testing ? 'Test accounts' : 'Staff'],
    ['active', 'Active'],
    ['shift', 'In shift window'],
    ['invited', 'Invited'],
    ['suspended', 'Suspended'],
    ['inactive', 'Inactive'],
  ] as const;
  const u = form?.person;
  const action = form?.action;
  const shift = person?.shift;
  return (
    <main className="ov staff-team">
      <div className="team-head">
        <div>
          <h1>
            {testing ? 'Live test accounts' : d.readOnly ? 'Staff oversight' : 'Staff management'}
          </h1>
          <p>
            {d.hotel.name} · {d.full ? 'Entire property' : 'Assigned outlets'} · {d.hotel.timeZone}{' '}
            {d.readOnly && ' · Read only'}
          </p>
        </div>
        {!form && (
          <>
            {view === 'directory' && (
              <button onClick={() => q.refetch()} aria-label="Refresh staff">
                <RefreshCw />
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
          Live test accounts have the same role permissions as regular staff. Orders, payments and stock are real.
          Their actions remain in the audit trail. Disable access when testing ends.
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
          <div className="ov-row ov-controls">
            <label>
              Find staff
              <input
                type="search"
                placeholder="Name, staff number, department or role"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            </label>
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
            <button onClick={reset}>Reset filters</button>
          </div>
          <div className="ov-stats">
            {cards.map(([k, text]) => (
              <button key={k} aria-pressed={k === state} onClick={() => status(k)}>
                <strong>{matches.filter((u) => test(u, k)).length}</strong>
                {text}
              </button>
            ))}
          </div>
          <div className="team-body">
            <div className="ov-box team-list">
              <h2>
                {shown.length} {shown.length === 1 ? 'record' : 'records'}
              </h2>
              {shown.map((row) => (
                <button key={row.id} aria-pressed={person === row} onClick={() => select(row.id)}>
                  <span>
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
                  </span>
                  <span className="team-state">{label(row.status)}</span>
                </button>
              ))}
              {!shown.length && <p>No matching records.</p>}
            </div>
            {person && (
              <section className="ov-box team-info">
                <div className="team-head">
                  <div>
                    <h2>{person.name}</h2>
                    <p>
                      {[person.jobTitle, person.department, label(person.employmentType)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="team-state">{label(person.status)}</span>
                </div>
                {person.editable && (
                  <div className="ov-row">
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
                    {testing && person.status === 'invited' && person.invitedAt && (
                      <button onClick={() => open('resend', person)}>Resend invitation</button>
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
                <dl>
                  {Object.entries({
                    'Employee number': person.employeeNumber,
                    Email: person.email,
                    Phone: person.phone,
                    'Last sign-in': person.lastAuthenticatedAt
                      ? time(person.lastAuthenticatedAt)
                      : 'No sign-in recorded',
                    Created: time(person.createdAt),
                    'Last updated': time(person.updatedAt),
                    Invited: person.invitedAt && time(person.invitedAt),
                    Activated: person.activatedAt && time(person.activatedAt),
                    Suspended: person.suspendedAt && time(person.suspendedAt),
                    Deactivated: person.deactivatedAt && time(person.deactivatedAt),
                  })
                    .filter(([key, v]) => !!v || key === 'Employee number' || key === 'Phone')
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v || '—'}</dd>
                      </div>
                    ))}
                </dl>
                <h3>Roles and outlets</h3>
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
                {admin && testing && person.roleAssignments.some((r) => r.role === 'director') &&
                  directorSettings?.(person.id)}
                {!person.roleAssignments.length && <p>No active assignments</p>}
                <h3>{person.inShift ? 'Current shift' : 'Shift schedule'}</h3>
                {shift ? (
                  <>
                    <p>
                      {time(shift.startsAt)} – {time(shift.endsAt)}
                    </p>
                    <p>
                      {outlet(d, shift.outletId)} · {label(shift.origin)}
                    </p>
                    {shift.extensions.map((x) => (
                      <p key={x.requestedEnd}>Extension requested until {time(x.requestedEnd)}</p>
                    ))}
                  </>
                ) : (
                  <p>No current or upcoming shift recorded.</p>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </main>
  );
}
