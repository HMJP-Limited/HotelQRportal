import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import './access-health.css';

type Person = {
  id: string;
  name: string;
  status: string;
  required: boolean;
  enrolled: boolean;
  invitedUntil: string | null;
  last: string | null;
  flags: string[];
  roles: string[];
  additional: string[];
  expiry: { task: string; scope: string; until: string }[];
};
type Entry = { label: string; area: string; additional: boolean; outletId?: string };
type Review = { access: null | { entries: Entry[]; outlets: { id: string; name: string }[] } };
const date = (s: string) =>
  new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
function useReview(path: string, id: string) {
  return useQuery({
    queryKey: ['health-compare', path, id],
    enabled: !!id,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => ownerApi<Review>(path + 'access-review/' + id, { signal }),
  });
}
function rights(r: Review['access']) {
  return new Map(
    r?.entries.map((e) => [
      [
        e.area,
        e.label,
        e.outletId ? r.outlets.find((o) => o.id === e.outletId)?.name || e.outletId : 'Property',
      ].join(' · '),
      e.additional ? 'Additional' : 'Role',
    ]),
  );
}
function Compare({ path, users }: { path: string; users: Person[] }) {
  const [first, a] = useState(''),
    [second, b] = useState(''),
    [different, filter] = useState(true);
  const one = useReview(path, first),
    two = useReview(path, second);
  const select = (id: string, other: string, set: (x: string) => void, label: string) => (
    <label>
      {label}
      <select value={id} onChange={(e) => set(e.target.value)}>
        <option value="">Choose staff</option>
        {users
          .filter((u) => u.roles.length && u.status === 'active' && u.id !== other)
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} · {u.roles.join(', ')}
            </option>
          ))}
      </select>
    </label>
  );
  const x = rights(one.data?.access ?? null),
    y = rights(two.data?.access ?? null);
  const keys = Array.from(new Set([...x.keys(), ...y.keys()]))
    .sort()
    .filter((k) => !different || x.get(k) !== y.get(k));
  return (
    <details>
      <summary>Compare effective permissions</summary>
      <div className="health-controls">
        {select(first, second, a, 'First staff member')}
        {select(second, first, b, 'Second staff member')}
        <label>
          <input type="checkbox" checked={different} onChange={(e) => filter(e.target.checked)} />{' '}
          Differences only
        </label>
      </div>
      <p>Review each duty by outlet. Approval limits, active shifts and MFA still apply.</p>
      {first &&
        second &&
        (one.isError || two.isError ? (
          <p role="alert">Review unavailable. Refresh the directory.</p>
        ) : !one.data || !two.data ? (
          <p>Checking permissions…</p>
        ) : !one.data.access || !two.data.access ? (
          <p>Resolve inactive or conflicting assignments before comparing.</p>
        ) : keys.length ? (
          <div className="health-scroll">
            <table>
              <thead>
                <tr>
                  <th>Duty and scope</th>
                  <th>{users.find((r) => r.id === first)?.name}</th>
                  <th>{users.find((r) => r.id === second)?.name}</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{x.get(k) || '—'}</td>
                    <td>{y.get(k) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No matching differences.</p>
        ))}
    </details>
  );
}
export function AccessHealth({
  propertyId,
  openStaff,
}: {
  propertyId: string;
  openStaff: (name: string) => void;
}) {
  const [active, toggle] = useState(false),
    [filter, set] = useState('Review'),
    [search, find] = useState('');
  const path = '/api/v1/admin/properties/' + propertyId + '/';
  const q = useQuery({
    queryKey: ['access-health', propertyId],
    enabled: active,
    gcTime: 0,
    retry: false,
    refetchInterval: active ? 60000 : false,
    queryFn: ({ signal }) => ownerApi<Person[]>(path + 'access-health', { signal }),
  });
  const people = q.data ?? [];
  const segments: { [k: string]: Person[] } = {
    'All staff': people,
    Review: people.filter((r) => r.flags.length),
    'MFA checks': people.filter((r) => r.required && !r.enrolled && r.status === 'active'),
    Invitations: people.filter((r) => r.status === 'invited'),
    'Temporary duties': people.filter((r) => r.expiry.length),
  };
  const rows = segments[filter]!.filter((r) =>
    [r.name, ...r.roles, ...r.flags, ...r.additional]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  return (
    <details className="staff-panel access-health" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Access review · MFA, duties and invitations</summary>
      {active &&
        (q.isError ? (
          <p role="alert">Access review requires an active Super Admin session with MFA.</p>
        ) : !q.data ? (
          <p>Checking this hotel…</p>
        ) : (
          <>
            <p>
              Active and invited staff at this hotel. A missing authenticator calls for review. A
              passkey or company login may already provide MFA. Directors must enrol an
              authenticator.
            </p>
            <div className="health-controls">
              {Object.entries(segments).map(([key, people]) => (
                <button
                  type="button"
                  aria-pressed={filter === key}
                  key={key}
                  onClick={() => set(key)}
                >
                  {key} · {people.length}
                </button>
              ))}
              <input
                type="search"
                aria-label="Filter access checks"
                placeholder="Name, duty or issue"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              <button type="button" disabled={q.isFetching} onClick={() => void q.refetch()}>
                Refresh
              </button>
            </div>
            <Compare path={path} users={people} key={propertyId} />
            <div className="health-scroll">
              <table>
                <thead>
                  <tr>
                    {['Staff', 'Scope and duties', 'Authenticator', 'Review'].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <button type="button" onClick={() => openStaff(r.name)}>
                          {r.name}
                        </button>
                        <small>
                          {r.status} ·{' '}
                          {r.status === 'invited'
                            ? r.invitedUntil
                              ? 'Link expires ' + date(r.invitedUntil)
                              : 'No active link'
                            : r.last
                              ? 'Last sign-in ' + date(r.last)
                              : 'No sign-in'}
                        </small>
                      </td>
                      <td>
                        {r.roles.join(', ') || 'Unassigned'}
                        {r.additional.length > 0 && (
                          <small>Additional duties · {r.additional.join(', ')}</small>
                        )}
                        {r.expiry.map((e, i) => (
                          <small key={i}>
                            {e.task} · {e.scope} · {date(e.until)}
                          </small>
                        ))}
                      </td>
                      <td>
                        {r.enrolled ? 'Enrolled' : 'No local factor'}
                        <small>{r.required ? 'MFA required' : 'Standard policy'}</small>
                      </td>
                      <td>{r.flags.join(' · ') || 'No flags'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <p>No staff match these checks.</p>}
            </div>
          </>
        ))}
    </details>
  );
}
