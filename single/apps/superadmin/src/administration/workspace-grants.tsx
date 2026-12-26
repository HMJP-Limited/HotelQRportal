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
  const [tasks, setTasks] = useState(a.tasks);
  const [reason, setReason] = useState('');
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
  const dirty = choices.some((k) => a.tasks.includes(k) !== tasks.includes(k));
  return (
    <fieldset disabled={saving}>
      <legend>
        {a.role.replaceAll('_', ' ')} · {a.outlet || 'Entire property'}
      </legend>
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
          {STAFF_TASKS[task][1]}
        </label>
      ))}
      {dirty && (
        <>
          <label>
            Reason for change
            <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" disabled={reason.trim().length < 4} onClick={() => void save()}>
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
