import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Layers3, Plus, Save } from 'lucide-react';
import { staffTaskKeys, STAFF_TASKS, propertyTask, type StaffTask } from '@hotelqr/contracts';
import { ReasonField } from '@hotelqr/report-ui';
import { ownerApi } from '../api.js';
import './custom-groups.css';

type Group = {
  id: string | null;
  revision: number;
  name: string;
  enabled: boolean;
  parent: string | null;
  permissions: StaffTask[];
  blocked: StaffTask[];
  members: string[];
};
type Directory = {
  groups: Group[];
  members: {
    id: string;
    role: string;
    name: string;
    outlet: string | null;
    outletId: string | null;
  }[];
};
const blank: Group = {
  id: null,
  revision: 0,
  name: '',
  parent: null,
  enabled: true,
  permissions: [],
  blocked: [],
  members: [],
};
function ancestors(group: Group, groups: Group[]) {
  const chain: Group[] = [];
  let id = group.parent;
  while (id) {
    const next = groups.find((g) => g.id === id);
    if (!next || chain.includes(next)) break;
    chain.push(next);
    id = next.parent;
  }
  return chain;
}
export function CustomGroups({ property }: { property: string }) {
  const url = '/api/v1/admin/properties/' + property + '/access-groups';
  const q = useQuery({
    queryKey: ['custom-groups', property],
    queryFn: () => ownerApi<Directory>(url),
    gcTime: 0,
    retry: false,
  });
  const [draft, set] = useState<Group | null>(null),
    [query, search] = useState(''),
    [filter, find] = useState(''),
    [message, say] = useState(''),
    [busy, wait] = useState(false);
  const { groups = [], members = [] } = q.data ?? {};
  const edit = (g: Group | null) => {
    search('');
    find('');
    say('');
    set(g);
  };
  const chain = draft ? [draft, ...ancestors(draft, groups)] : [];
  const inherited = chain.slice(1);
  const blocked = (k: StaffTask) => inherited.some((g) => g.blocked.includes(k));
  const effective = staffTaskKeys.filter(
    (k) =>
      chain.every((a) => a.enabled && !a.blocked.includes(k)) &&
      chain.some((a) => a.permissions.includes(k)),
  );
  const outlets = effective.filter((k) => !propertyTask(k));
  return (
    <section className="custom-groups">
      <header>
        <Layers3 />
        <h2>Custom access groups</h2>
        {!draft && (
          <button
            className="policy-primary"
            disabled={!q.data || q.isError}
            onClick={() => edit(blank)}
          >
            <Plus size={17} />
            New group
          </button>
        )}
      </header>
      <p>
        Assign duties to existing roles. Child groups inherit their parent’s defaults. A block
        applies throughout that branch. Other groups, built-in roles and individual grants keep
        their own permissions.
      </p>
      {q.isError && (
        <p role="alert">
          Unable to load groups. <button onClick={() => void q.refetch()}>Retry</button>
        </p>
      )}
      {q.isPending && <p>Loading groups…</p>}
      {!draft &&
        groups.map((g) => (
          <div key={g.id} className="cg-row">
            <div>
              <strong>{g.name}</strong>
              <small>
                {ancestors(g, groups)
                  .reverse()
                  .map((a) => a.name)
                  .join(' / ') || 'Independent group'}
              </small>
            </div>
            <span>
              {g.enabled && ancestors(g, groups).every((a) => a.enabled) ? 'Active' : 'Disabled'} ·{' '}
              {g.members.length} assignments
            </span>
            <button
              className="policy-secondary"
              onClick={() =>
                edit({ ...g, id: null, name: g.name + ' copy', members: [], revision: 0 })
              }
            >
              Duplicate
            </button>
            <button className="policy-secondary" onClick={() => edit(g)}>
              Edit
            </button>
          </div>
        ))}
      {draft && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const reason = new FormData(e.currentTarget).get('reason');
            wait(true);
            say('');
            try {
              await ownerApi(url, { method: 'PUT', body: JSON.stringify({ ...draft, reason }) });
              edit(null);
              say('Group saved. Staff can refresh their workspace to see the changes.');
              await q.refetch();
            } catch (error) {
              say(
                error instanceof Error ? error.message : 'Save failed. Refresh and check access.',
              );
            } finally {
              wait(false);
            }
          }}
        >
          <fieldset disabled={busy}>
            <div className="cg-row">
              <label>
                Group name
                <input
                  required
                  minLength={2}
                  maxLength={70}
                  value={draft.name}
                  onChange={(e) => set({ ...draft, name: e.target.value })}
                />
              </label>
              <label>
                Inherit from
                <select
                  value={draft.parent ?? ''}
                  onChange={(e) => set({ ...draft, parent: e.target.value || null })}
                >
                  <option value="">No parent</option>
                  {groups
                    .filter(
                      (g) =>
                        g.id !== draft.id && !ancestors(g, groups).some((a) => a.id === draft.id),
                    )
                    .map((g) => (
                      <option key={g.id} value={g.id!}>
                        {g.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => set({ ...draft, enabled: e.target.checked })}
                />{' '}
                Enabled
              </label>
            </div>
            {chain.some((a) => !a.enabled) && (
              <p role="status">
                This group and its descendants grant no duties while this group or an ancestor is
                disabled.
              </p>
            )}
            <div className="cg-grid">
              <section>
                <h3>Default permissions · {effective.length} active</h3>
                <input
                  type="search"
                  aria-label="Find permissions"
                  placeholder="Filter by duty or page"
                  value={filter}
                  onChange={(e) => find(e.target.value)}
                />
                <div className="cg-scroll">
                  {staffTaskKeys
                    .filter((k) =>
                      (k + ' ' + STAFF_TASKS[k].join(' '))
                        .toLowerCase()
                        .includes(filter.toLowerCase()),
                    )
                    .map((k) => (
                      <label key={k}>
                        <span>
                          {STAFF_TASKS[k][1]}
                          <small>
                            {propertyTask(k) ? 'Entire hotel only' : 'Outlet or hotel'} ·{' '}
                            {blocked(k)
                              ? 'Blocked by parent'
                              : effective.includes(k)
                                ? 'Enabled'
                                : 'Off'}
                          </small>
                        </span>
                        <select
                          value={
                            draft.permissions.includes(k)
                              ? 'allow'
                              : draft.blocked.includes(k)
                                ? 'block'
                                : 'inherit'
                          }
                          onChange={(e) => {
                            const value = e.target.value;
                            set({
                              ...draft,
                              permissions: [
                                ...draft.permissions.filter((t) => t !== k),
                                ...(value === 'allow' ? [k] : []),
                              ],
                              blocked: [
                                ...draft.blocked.filter((t) => t !== k),
                                ...(value === 'block' ? [k] : []),
                              ],
                            });
                          }}
                        >
                          <option value="inherit">Inherit</option>
                          <option value="allow" disabled={blocked(k)}>
                            Allow
                          </option>
                          <option value="block">Block</option>
                        </select>
                      </label>
                    ))}
                </div>
              </section>
              <section>
                <h3>Staff assignments · {draft.members.length}</h3>
                <input
                  type="search"
                  aria-label="Find staff assignments"
                  placeholder="Name, role or outlet"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="cg-scroll">
                  {members
                    .filter((m) =>
                      (m.name + ' ' + m.role + ' ' + (m.outlet || 'Entire hotel'))
                        .toLowerCase()
                        .includes(query.toLowerCase()),
                    )
                    .map((m) => (
                      <label key={m.id}>
                        <input
                          type="checkbox"
                          checked={draft.members.includes(m.id)}
                          onChange={(e) =>
                            set({
                              ...draft,
                              members: e.target.checked
                                ? [...draft.members, m.id]
                                : draft.members.filter((id) => id !== m.id),
                            })
                          }
                        />
                        <span>
                          {m.name}
                          <small>
                            {m.role.replaceAll('_', ' ')} · {m.outlet || 'Entire hotel'} ·{' '}
                            {m.outletId ? outlets.length : effective.length} duties
                          </small>
                        </span>
                      </label>
                    ))}
                </div>
                <p>
                  Directors and super admins retain protected access. Outlet assignments skip
                  hotel-wide permissions.
                </p>
              </section>
            </div>
            <label>
              Reason for change
              <ReasonField category="access" name="reason" required minLength={5} maxLength={300} />
            </label>
            <div className="cg-row">
              <button className="policy-primary" disabled={busy}>
                <Save size={16} />
                Save group
              </button>
              <button type="button" className="policy-secondary" onClick={() => edit(null)}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
