import { ReasonField } from '@hotelqr/report-ui';
import { useRef, useState, useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronRight,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  STAFF_ACCESS_GROUPS,
  STAFF_TASKS,
  propertyTask,
  tasksForPath,
  type StaffTask,
} from '@hotelqr/contracts';
import { api } from '../lib/api.js';
import {
  accessPages,
  groupActions,
  groupName,
  handoffs,
  notes,
  policyPath,
  viewFor,
  type PageAccess,
  type AccessAssignment,
} from '../lib/portal-policy.js';

type Scope = { path: string; property: string; hotel: string; adminOrigin?: string; user: string };
export function PageAccessMenu(props: Scope) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, set] = useState(false);
  const title = useId();
  if (!Object.hasOwn(accessPages, props.path)) return null;
  return (
    <>
      <button
        type="button"
        className="page-key"
        title="Page access"
        aria-label="Page access"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          set(true);
          dialog.current?.showModal();
        }}
      >
        <ShieldCheck size={20} aria-hidden />
        <span>Access</span>
      </button>
      <dialog
        className="page-access"
        ref={dialog}
        aria-labelledby={title}
        onClose={() => set(false)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        {open && <AccessContent {...props} title={title} close={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}
function AccessContent({
  path,
  property,
  hotel,
  adminOrigin,
  title,
  user,
  close,
}: Scope & { title: string; close: () => void }) {
  const [people, showPeople] = useState(false);
  const [search, filter] = useState('');
  const [person, pick] = useState<AccessAssignment>();
  const [message, say] = useState('');
  const view = viewFor(path);
  const choices = tasksForPath(policyPath(path));
  const query = useQuery({
    queryKey: ['page-access', user, property, path],
    queryFn: ({ signal }) =>
      api<PageAccess>(
        '/api/v1/staff/page-access/' +
          encodeURIComponent(property) +
          '?' +
          new URLSearchParams({ view, path: policyPath(path) }),
        { signal },
      ),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const q = search.trim().toLowerCase();
  const groups = STAFF_ACCESS_GROUPS.map((g) => {
    const info = query.data?.groups.find((row) => row.role === g.role);
    const actions = groupActions(path, g.role, info);
    return { ...g, info, actions };
  }).sort((a, b) => Number(!!b.actions.length) - Number(!!a.actions.length));
  const groupMatches = groups.filter((g) =>
    [groupName(g.role), g.label, g.role, ...g.actions].join(' ').toLowerCase().includes(q),
  );
  const applicants = query.data?.assignments ?? [];
  const list = applicants.filter((a) =>
    [a.name, groupName(a.role), a.outlet ?? 'Entire property'].join(' ').toLowerCase().includes(q),
  );
  const needsPolicy = view === 'breakfast' || view === 'receipts';
  const canEdit = choices.length > 0;
  const waiting = needsPolicy && !query.data;
  const heading = accessPages[path];
  return (
    <div className="access-body">
      <header>
        <div>
          <small>PAGE ACCESS</small>
          <h2 id={title}>{heading}</h2>
          <p>{hotel}</p>
        </div>
        <button type="button" aria-label="Close page access" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div className="access-switch">
        <button
          aria-pressed={!people}
          onClick={() => {
            showPeople(false);
            filter('');
            pick(undefined);
          }}
        >
          <Users size={16} /> Access groups
        </button>
        {canEdit && (
          <button
            aria-pressed={people}
            onClick={() => {
              showPeople(true);
              filter('');
            }}
          >
            <KeyRound size={16} /> Individual access
          </button>
        )}
        <button
          disabled={query.isFetching || !!person}
          onClick={() => void query.refetch()}
          aria-label="Reload permissions"
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="access-scroll" key={String(people) + person?.id}>
        {query.isError && (
          <p className="access-warning" role="alert">
            Hotel rules unavailable. Reload permissions before making changes.
          </p>
        )}
        {message && (
          <p role="status" className="access-note">
            {message}
          </p>
        )}
        {!person && (
          <>
            <p className="access-note">
              {people
                ? view === 'inventory'
                  ? 'A stock operator grant applies across Store & Inventory. Independent approvals still apply.'
                  : 'Add specific tasks to an active assignment. Fixed role permissions stay in place.'
                : handoffs[path]
                  ? 'This feature is managed in QR Admin. Staff can only open the signpost here.'
                  : (notes[policyPath(path)] ??
                    'Group defaults apply within each assignment. Additional permissions are listed separately.')}
            </p>
            <label className="access-search">
              <Search size={17} />
              <input
                type="search"
                aria-label={people ? 'Find staff' : 'Find access groups'}
                placeholder={people ? 'Search staff or outlet' : 'Search groups or permissions'}
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </label>
          </>
        )}
        {!people && (
          <>
            <div className="access-tally">
              <strong>
                {waiting
                  ? 'Hotel rules'
                  : groups.filter((g) => g.actions.length).length +
                    ' of ' +
                    groups.length +
                    ' groups'}
              </strong>
              <span>{waiting ? 'Checking access' : 'Default access'}</span>
            </div>
            {groupMatches.map((g) => (
              <article className="access-group" key={g.role}>
                <div>
                  <strong>{groupName(g.role)}</strong>
                  <span className={g.actions.length ? 'access-yes' : ''}>
                    {waiting ? (
                      'Unverified'
                    ) : g.actions.length ? (
                      <>
                        <Check size={13} /> {handoffs[path] ? 'QR Admin' : 'Allowed'}
                      </>
                    ) : (
                      <>
                        <LockKeyhole size={12} /> No default
                      </>
                    )}
                  </span>
                </div>
                {g.info && (
                  <small>
                    {g.info.members} active · {g.info.propertyWide} property-wide
                    {g.info.exceptions ? ' · ' + g.info.exceptions + ' with separate settings' : ''}
                    {applicants.some((a) => a.role === g.role && a.tasks.length > 0) &&
                      ' · ' +
                        new Set(
                          applicants
                            .filter((a) => a.role === g.role && a.tasks.length > 0)
                            .map((a) => a.userId),
                        ).size +
                        ' with added access'}
                  </small>
                )}
                {!!g.actions.length && (
                  <ul>
                    {g.actions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
            {!groupMatches.length && <p>No matching access groups.</p>}
            {needsPolicy && adminOrigin && (
              <a
                className="ops-button"
                href={adminOrigin + '/access/staff'}
                target="_blank"
                rel="noreferrer"
              >
                Manage breakfast exceptions in QR Admin
              </a>
            )}
          </>
        )}
        {people && !person && (
          <>
            <div className="access-tally">
              <strong>Staff assignments</strong>
              <span>{query.isFetching ? 'Loading…' : list.length + ' shown'}</span>
            </div>
            {list.map((a) => {
              const eligible = !a.outletId || choices.some((k) => !propertyTask(k));
              return (
                <button
                  className="access-person"
                  key={a.id}
                  disabled={!eligible || !query.isSuccess || query.isFetching}
                  onClick={() => {
                    say('');
                    pick(a);
                  }}
                >
                  <span>
                    <strong>{a.name}</strong>
                    <small>
                      {groupName(a.role)} · {a.outlet || 'Entire property'}
                    </small>
                    {!eligible && <small>Requires a property-wide assignment</small>}
                    {!!a.tasks.length && (
                      <small>{a.tasks.map((k) => STAFF_TASKS[k][1]).join(' · ')}</small>
                    )}
                  </span>
                  <ChevronRight size={17} />
                </button>
              );
            })}
            {!list.length && query.isSuccess && <p>No matching active staff assignments.</p>}
          </>
        )}
        {people && person && (
          <EditTasks
            key={person.id}
            {...{ person, path: policyPath(path), property }}
            back={() => pick(undefined)}
            saved={() => {
              pick(undefined);
              say('Access saved for ' + person.name + '.');
              void query.refetch();
            }}
          />
        )}
      </div>
      <footer>
        <ShieldCheck size={16} />{' '}
        {people ? 'Changes require MFA and are audited.' : 'Permissions for this page only.'}
      </footer>
    </div>
  );
}
function EditTasks({
  person,
  path,
  property,
  back,
  saved,
}: {
  person: AccessAssignment;
  path: string;
  property: string;
  back: () => void;
  saved: () => void;
}) {
  const [checked, select] = useState(person.tasks),
    [reason, explain] = useState(''),
    [code, setCode] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const choices = tasksForPath(policyPath(path)).filter(
    (t) => !person.outletId || !propertyTask(t),
  );
  const changed = choices.some((t) => checked.includes(t) !== person.tasks.includes(t));
  const apply = async () => {
    if (busy || !changed) return;
    wait(true);
    fail('');
    try {
      const auth = await api<{ stepUpToken: string }>('/api/v1/auth/mfa/step-up', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      await api('/api/v1/admin/properties/' + encodeURIComponent(property) + '/page-access', {
        method: 'PUT',
        headers: { 'x-step-up-token': auth.stepUpToken },
        body: JSON.stringify({
          path,
          userId: person.userId,
          assignmentId: person.id,
          role: person.role,
          outletId: person.outletId,
          revision: person.revision,
          tasks: checked,
          reason: reason.trim(),
        }),
      });
      saved();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save permissions.');
    } finally {
      setCode('');
      wait(false);
    }
  };
  return (
    <form
      className="access-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void apply();
      }}
    >
      <button className="ops-button" type="button" disabled={busy} onClick={back}>
        Back to staff
      </button>
      <div>
        <h3>{person.name}</h3>
        <p>
          {groupName(person.role)} · {person.outlet || 'Entire property'}
        </p>
      </div>
      {path.startsWith('/management/catalogue/') && path !== '/management/catalogue/sku' && (
        <p className="access-warning">
          These permissions cover all catalogue groups, including food, drinks, personal care and
          services.
        </p>
      )}
      <fieldset disabled={busy}>
        <legend>Additional permissions</legend>
        {choices.map((k: StaffTask) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={checked.includes(k)}
              onChange={() =>
                select((old) => (old.includes(k) ? old.filter((v) => v !== k) : [...old, k]))
              }
            />
            {STAFF_TASKS[k][1]}
          </label>
        ))}
      </fieldset>
      <p>Untick a task to remove this grant. Other assignments and fixed roles still apply.</p>
      <label>
        Reason for change
        <ReasonField
          category="access"
          required
          minLength={4}
          maxLength={300}
          value={reason}
          onValueChange={(reasonText) => explain(reasonText)}
        />
      </label>
      <label>
        Authenticator code
        <input
          type="text"
          autoComplete="one-time-code"
          inputMode="numeric"
          value={code}
          required
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="access-warning">
          {error}
        </p>
      )}
      <button
        className="ops-button is-primary"
        disabled={!changed || reason.trim().length < 4 || !code.trim() || busy}
      >
        {busy ? 'Saving…' : 'Verify and save access'}
      </button>
    </form>
  );
}
