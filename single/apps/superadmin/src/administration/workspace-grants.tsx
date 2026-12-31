import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  STAFF_TASKS,
  propertyTask,
  staffTaskKeys,
  tasksForPath,
  type StaffTask,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';

type Assignment = {
  id: string;
  userId: string;
  role: string;
  outletId: string | null;
  outlet: string | null;
  revision: number;
  tasks: StaffTask[];
  expiry?: Record<string, string>;
};
const pages = [...new Set(staffTaskKeys.map((k) => STAFF_TASKS[k][0]))];

export function WorkspaceGrants({ propertyId, userId }: { propertyId: string; userId: string }) {
  const [expanded, setExpanded] = useState(false);
  const [path, setPath] = useState<string>('/management/inventory');
  const list = useQuery({
    queryKey: ['workspace-grants', propertyId, userId, path],
    enabled: expanded,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      ownerApi<{ assignments: Assignment[] }>(
        '/api/v1/staff/page-access/' + propertyId + '?' + new URLSearchParams({ path }),
        { signal },
      ),
    select: (data) => data.assignments.filter((a) => a.userId === userId),
  });
  return (
    <details className="bf-access" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <strong>Additional responsibilities</strong>
      </summary>
      <p>
        Grant individual tasks within an existing assignment. Removing a grant keeps the permissions
        provided by the role. Approval limits and location duties still apply.
      </p>
      <label>
        Page
        <select value={path} onChange={(e) => setPath(e.target.value)}>
          {pages.map((page) => (
            <option key={page} value={page}>
              {page === '/management/inventory'
                ? 'Storekeeping & inventory'
                : page
                    .split('/')
                    .slice(1)
                    .join(' / ')
                    .replaceAll('-', ' ')
                    .replace(/\b\w/g, (s) => s.toUpperCase())}
            </option>
          ))}
        </select>
      </label>
      {list.isPending && <p>Loading responsibilities…</p>}
      {list.isError && (
        <p role="alert">
          Could not load access.{' '}
          <button type="button" onClick={() => void list.refetch()}>
            Retry
          </button>
        </p>
      )}
      {list.data?.length === 0 && <p>No eligible active assignments at this property.</p>}
      {list.data?.map((a) => (
        <GrantEditor
          key={path + a.id + a.revision}
          assignment={a}
          path={path}
          propertyId={propertyId}
          refresh={() => void list.refetch()}
        />
      ))}
    </details>
  );
}

function GrantEditor({
  assignment: a,
  path,
  propertyId,
  refresh,
}: {
  assignment: Assignment;
  path: string;
  propertyId: string;
  refresh: () => void;
}) {
  const choices = tasksForPath(path).filter((k) => !a.outletId || !propertyTask(k));
  const pilot = choices.filter((k) =>
    [
      'ops.coordinate',
      'ops.rooms',
      'ops.breakfast',
      'ops.service',
      'duty.bills',
      'duty.counts',
      'handover.manage',
    ].includes(k),
  );
  const [tasks, setTasks] = useState(a.tasks);
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState('keep');
  const [until, setUntil] = useState('');
  const invalid = mode === 'until' && !(Date.parse(until) > Date.now());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setError('');
    setSaving(true);
    try {
      await ownerApi('/api/v1/admin/properties/' + propertyId + '/page-access', {
        method: 'PUT',
        body: JSON.stringify({
          path,
          userId: a.userId,
          assignmentId: a.id,
          role: a.role,
          outletId: a.outletId,
          revision: a.revision,
          tasks,
          expiresAt:
            mode === 'keep' ? undefined : mode === 'until' ? new Date(until).toISOString() : null,
          reason: reason.trim(),
        }),
      });
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save responsibilities.');
    } finally {
      setSaving(false);
    }
  }
  const dirty =
    (tasks.length > 0 && mode !== 'keep') ||
    choices.some((k) => a.tasks.includes(k) !== tasks.includes(k));
  return (
    <fieldset disabled={saving}>
      <legend>
        {a.role.replaceAll('_', ' ')} · {a.outlet || 'Entire property'}
      </legend>
      {a.role === 'supervisor' && !a.outletId && pilot.length > 0 && (
        <aside>
          <strong>Duty lead pilot · {pilot.length} permissions on this page</strong>
          <p>
            Review Hotel operations and Shift handover separately. These seven duties apply across
            the hotel. Set an expiry and record the reason before saving. Review after one duty
            cycle.
          </p>
          <button type="button" onClick={() => setTasks([...new Set([...tasks, ...pilot])])}>
            Select pilot duties for this page
          </button>
        </aside>
      )}
      {!choices.length && <p>These tasks require a hotel-wide assignment.</p>}
      {choices.map((task) => (
        <label
          key={task}
          style={{ display: 'flex', gap: 10, alignItems: 'center', paddingBlock: 8 }}
        >
          <input
            style={{ width: 'auto' }}
            type="checkbox"
            checked={tasks.includes(task)}
            onChange={(e) =>
              setTasks(e.target.checked ? [...tasks, task] : tasks.filter((k) => k !== task))
            }
          />
          {STAFF_TASKS[task][1]}{' '}
          {a.expiry?.[task] && (
            <small>
              {Date.parse(a.expiry[task]) <= Date.now() ? 'Expired' : 'Until'}{' '}
              {new Date(a.expiry[task]).toLocaleString()}
            </small>
          )}
        </label>
      ))}
      {tasks.length > 0 && (
        <>
          <label>
            Duration for selected tasks on this page
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="keep">Keep existing dates · new tasks have no expiry</option>
              <option value="until">Temporary access</option>
              <option value="always">Remove expiry</option>
            </select>
          </label>
          {mode === 'until' && (
            <label>
              End date and time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
              <input
                type="datetime-local"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
              {invalid && 'Choose a future date and time.'}
            </label>
          )}
          {mode === 'keep' &&
            tasks.some((t) => a.expiry?.[t] && Date.parse(a.expiry[t]) <= Date.now()) && (
              <p>Choose a new duration to restore expired duties.</p>
            )}
        </>
      )}
      {dirty && (
        <>
          <label>
            Reason for change
            <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={
              reason.trim().length < 4 ||
              invalid ||
              (mode === 'keep' &&
                tasks.some((t) => a.expiry?.[t] && Date.parse(a.expiry[t]) <= Date.now()))
            }
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save responsibilities'}
          </button>
        </>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={refresh}>
            Reload
          </button>
        </p>
      )}
    </fieldset>
  );
}

type Review = {
  access: null | {
    entries: {
      label: string;
      area: string;
      additional: boolean;
      outletId?: string;
      note?: string;
    }[];
    outlets: { name: string; id: string }[];
  };
  flags: string[];
  roster: {
    day: string;
    scheduled: number;
    worked: number | null;
    pending: boolean;
    leave: boolean;
    shifts: number;
  }[];
  history: { action: string; createdAt: string; actorId: string }[];
};
export function AccessReview({ propertyId, userId }: { propertyId: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ['review', propertyId, userId],
    enabled: open,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      ownerApi<Review>('/api/v1/admin/properties/' + propertyId + '/access-review/' + userId, {
        signal,
      }),
  });
  const data = q.data;
  return (
    <details className="bf-access" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <strong>Effective access, attendance and changes</strong>
      </summary>
      {open && (
        <>
          <button type="button" disabled={q.isFetching} onClick={() => void q.refetch()}>
            Refresh review
          </button>
          {q.isError ? (
            <p role="alert">Unable to review this assignment.</p>
          ) : !data ? (
            <p>Checking access…</p>
          ) : (
            <>
              {data.flags.map((x) => (
                <p key={x}>{x}</p>
              ))}
              <h4>Completed shifts · past 30 days</h4>
              <p>
                Minutes by shift start date in hotel time. Check differences against approved
                attendance and leave in People. Missing records do not establish absence.
              </p>
              {data.roster.length ? (
                <div style={{ overflowX: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        {['Day', 'Shifts', 'Scheduled', 'Worked', 'Review'].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.roster.map((r) => (
                        <tr key={r.day}>
                          <td>{r.day}</td>
                          <td>{r.shifts}</td>
                          <td>{r.scheduled}</td>
                          <td>{r.worked ?? '—'}</td>
                          <td>
                            {r.pending
                              ? 'Pending review'
                              : r.leave
                                ? 'Leave overlap'
                                : r.worked == null
                                  ? 'Missing record'
                                  : r.worked === r.scheduled
                                    ? 'Matched'
                                    : r.worked - r.scheduled + ' min difference'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No ended shifts in this window.</p>
              )}
              {data.access && (
                <details>
                  <summary>Current duties ({data.access.entries.length})</summary>
                  <p>Preview of My access. Shift, approval and MFA requirements still apply.</p>
                  {data.access.entries.map((r, i) => (
                    <p key={i}>
                      <strong>{r.label}</strong> · {r.area} ·{' '}
                      {r.outletId
                        ? (data.access?.outlets.find((o) => o.id === r.outletId)?.name ??
                          'Assigned outlet')
                        : 'Property'}{' '}
                      · {r.additional ? 'Additional permission' : 'Role'} {r.note}
                    </p>
                  ))}
                </details>
              )}
              <details>
                <summary>Recent staff audit events ({data.history.length})</summary>
                {data.history.map((r, i) => (
                  <p key={i}>
                    {new Date(r.createdAt).toLocaleString()} · {r.action} · {r.actorId || 'System'}
                  </p>
                ))}
              </details>
            </>
          )}
        </>
      )}
    </details>
  );
}
