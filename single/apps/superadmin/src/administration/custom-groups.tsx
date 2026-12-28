import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Layers3, Plus, Save } from 'lucide-react';
import {
  greetingRights,
  staffGroupIdentity,
  GROUP_CATEGORIES,
  STAFF_ACCESS_GROUPS,
  staffTaskKeys,
  STAFF_TASKS,
  propertyTask,
  type StaffTask,
} from '@hotelqr/contracts';
import { ReasonField } from '@hotelqr/report-ui';
import { ownerApi } from '../api.js';
import './custom-groups.css';

const available = STAFF_ACCESS_GROUPS.filter((g) => !['director', 'group_admin'].includes(g.role));
type Group = {
  category: string;
  primaryRoles: string[];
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
  category: 'Others',
  primaryRoles: [],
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
export function CustomGroups({
  property,
  inspect,
}: {
  property: string;
  inspect: (role: string) => void;
}) {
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
          <select
            aria-label="Duplicate built-in role"
            disabled={!q.data}
            value=""
            onChange={(e) => {
              const g = available.find((item) => item.role === e.target.value);
              if (g)
                edit({
                  ...blank,
                  name: g.name + ' copy',
                  category: g.category,
                  primaryRoles: [g.role],
                  permissions: [
                    ...greetingRights(staffGroupIdentity(g.role), 'reference-property'),
                    ...(['manager', 'property_admin', 'hotel_manager', 'supervisor'].includes(
                      g.role,
                    )
                      ? ['shifts.manage' as const]
                      : []),
                  ],
                });
            }}
          >
            <option value="">Duplicate built-in role…</option>
            {available.map((g) => (
              <option key={g.role} value={g.role}>
                {g.name}
              </option>
            ))}
          </select>
        )}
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
        GROUP_CATEGORIES.flatMap((category) =>
          groups.filter((g) => (g.category ?? 'Others') === category),
        ).map((g) => (
          <div key={g.id}>
            <div key={g.id} className="cg-row">
              <div>
                <small>{g.category ?? 'Others'}</small>
                <strong>{g.name}</strong>
                <small>
                  {ancestors(g, groups)
                    .reverse()
                    .map((a) => a.name)
                    .join(' / ') || 'Independent group'}
                </small>
              </div>
              <span>
                {g.enabled && ancestors(g, groups).every((a) => a.enabled) ? 'Active' : 'Disabled'}{' '}
                · {g.members.length} assignments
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
            <details className="cg-details">
              <summary>View access · {g.name}</summary>
              <p>
                Primary role access stays in force independently. Select a role to inspect its pages
                and actions.
              </p>
              {(g.primaryRoles?.length ? g.primaryRoles : available.map((r) => r.role)).map((r) => (
                <button
                  type="button"
                  className="policy-secondary"
                  key={r}
                  onClick={() => inspect(r)}
                >
                  {available.find((a) => a.role === r)?.name ?? r}
                </button>
              ))}
              <div className="cg-scroll">
                {staffTaskKeys.map((t) => {
                  const path = [g, ...ancestors(g, groups)],
                    block = path.find((x) => x.blocked.includes(t)),
                    source = path.find((x) => x.permissions.includes(t));
                  return (
                    <div key={t}>
                      <strong>{STAFF_TASKS[t][1]}</strong>
                      <small>
                        {STAFF_TASKS[t][0]} · {propertyTask(t) ? 'Hotel only' : 'Hotel or outlet'} ·{' '}
                        {path.some((x) => !x.enabled)
                          ? 'Disabled'
                          : block
                            ? 'Blocked by ' + block.name
                            : source === g
                              ? 'Allowed'
                              : source
                                ? 'Inherited from ' + source.name
                                : 'No additional access'}
                      </small>
                    </div>
                  );
                })}
              </div>
            </details>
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
                Category
                <select
                  value={draft.category ?? 'Others'}
                  onChange={(e) => set({ ...draft, category: e.target.value })}
                >
                  {GROUP_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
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
            <h3>Primary roles</h3>
            <p>
              Choose eligible assignments. Leave all unchecked for any eligible role. Members keep
              their existing role permissions. Duplicating a role starts with that same role
              requirement and no members.
            </p>
            <div className="cg-roles">
              {available.map((g) => (
                <label key={g.role}>
                  <input
                    type="checkbox"
                    checked={draft.primaryRoles?.includes(g.role) ?? false}
                    onChange={(e) =>
                      set({
                        ...draft,
                        primaryRoles: e.target.checked
                          ? [...(draft.primaryRoles ?? []), g.role]
                          : (draft.primaryRoles ?? []).filter((r) => r !== g.role),
                      })
                    }
                  />
                  {g.name}
                </label>
              ))}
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
                    .filter(
                      (m) =>
                        !draft.primaryRoles?.length ||
                        draft.primaryRoles.includes(m.role) ||
                        draft.members.includes(m.id),
                    )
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
                            {draft.primaryRoles?.length && !draft.primaryRoles.includes(m.role)
                              ? 'Remove incompatible assignment · '
                              : ''}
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
