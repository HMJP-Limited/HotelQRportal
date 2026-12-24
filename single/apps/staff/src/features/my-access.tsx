import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Check, RefreshCw, Search } from 'lucide-react';
import {
  STAFF_ACTION_ACCESS,
  canPerformStaffAction,
  type StaffRoleAssignment,
} from '@hotelqr/contracts';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { accessPages, canSee, groupName, handoffs } from '../lib/portal-policy.js';
import './my-access.css';

type Entry = { area: string; label: string; additional: boolean; note?: string; outletId?: string };
type Hotel = {
  id: string;
  name: string;
  roles: StaffRoleAssignment[];
  outlets: { id: string; name: string }[];
  entries: Entry[];
};
type Snapshot = { id: string; name: string; properties: Hotel[] };

// Page visibility and operational permissions are separate. The server resolves
// configurable rights. Use the portal's own policy for role-based navigation.
export function accessRows(hotel: Hotel) {
  const entries = [...hotel.entries];
  for (const role of hotel.roles) {
    const user = { roles: [role] };
    const outletId = role.outletId ?? undefined;
    for (const [to, label] of Object.entries(accessPages)) {
      if (
        to in handoffs ||
        [
          '/support',
          '/support-reminders',
          '/support-requests',
          '/order-discounts',
          '/promotions',
        ].includes(to)
      )
        continue;
      if (canSee(user, to, hotel.id, outletId))
        entries.push({ area: 'Pages I can open', label, additional: false, outletId });
    }
    for (const action of STAFF_ACTION_ACCESS) {
      if (['partialVoid', 'requestAction', 'changeRecorded'].includes(action.id)) continue;
      if (canPerformStaffAction(user, action))
        entries.push({
          area: 'Daily duties',
          label: action.label,
          note: action.note,
          additional: false,
          outletId,
        });
    }
  }
  const grouped = new Map<string, Entry & { sites: Set<string> }>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.area, entry.label, entry.additional, entry.note]);
    const row = grouped.get(key) ?? { ...entry, sites: new Set<string>() };
    row.sites.add(entry.outletId ?? '*');
    grouped.set(key, row);
  }
  return [...grouped.values()];
}

const sources = ['All', 'From roles', 'Additional permissions'] as const;
function AccessList({ hotel }: { hotel: Hotel }) {
  const [filter, setFilter] = useState<number>(0);
  const [site, setSite] = useState('');
  const [search, setSearch] = useState('');
  const scope = (ids: Set<string>) =>
    ids.has('*')
      ? 'Entire property'
      : hotel.outlets
          .filter((o) => ids.has(o.id))
          .map((o) => o.name)
          .join(' · ');
  const rows = accessRows(hotel).filter(
    (r) =>
      (!site || r.sites.has('*') || r.sites.has(site)) &&
      [r.area, r.label, r.note, scope(r.sites)]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const bySource = (i: number) => rows.filter((r) => !i || r.additional === (i === 2));
  const visible = bySource(filter);
  const groups = [...new Set(visible.map((r) => r.area))];
  return (
    <>
      <div className="ma-roles">
        {hotel.roles.map((r) => (
          <div key={r.role + (r.outletId ?? '')}>
            <b>{r.role === 'director' ? 'Director' : groupName(r.role)}</b>
            <span>{scope(new Set([r.outletId ?? '*']))}</span>
          </div>
        ))}
      </div>
      <div className="ma-controls">
        <label>
          <Search size={17} aria-hidden />
          <input
            type="search"
            aria-label="Search my access"
            placeholder="Search duties or pages"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {hotel.outlets.length > 1 && (
          <select
            aria-label="Filter by outlet"
            value={site}
            onChange={(e) => setSite(e.target.value)}
          >
            <option value="">All my outlets</option>
            {hotel.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="ma-tabs" role="group" aria-label="Permission source">
        {sources.map((s, i) => (
          <button key={s} type="button" aria-pressed={filter === i} onClick={() => setFilter(i)}>
            {s} <b>{bySource(i).length}</b>
          </button>
        ))}
      </div>
      {!visible.length && (
        <p role="status">
          {search || site
            ? 'No matching access. Try another search or outlet.'
            : filter === 2
              ? 'You have no additional permissions.'
              : 'No permissions to show.'}
        </p>
      )}
      {groups.map((area) => (
        <section key={area}>
          <h2>{area}</h2>
          <ul>
            {visible
              .filter((r) => r.area === area)
              .map((r, i) => (
                <li key={i}>
                  <Check size={16} aria-hidden />
                  <div>
                    <strong>{r.label}</strong>
                    {r.note && <small>{r.note}</small>}
                    <small>{scope(r.sites)}</small>
                  </div>
                  <span className={r.additional ? 'ma-extra' : ''}>
                    {r.additional ? 'Additional' : 'Role'}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}
export function MyAccessPage() {
  const actor = currentUser()?.id;
  const [selected, setSelected] = useState('');
  const query = useQuery({
    queryKey: ['my-access', actor],
    enabled: !!actor,
    queryFn: ({ signal }) => api<Snapshot>('/api/v1/staff/my-access', { signal }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    networkMode: 'always',
  });
  const data = actor && !query.isError && query.data?.id === actor ? query.data : undefined;
  const hotel = data?.properties.find((p) => p.id === selected) ?? data?.properties[0];
  return (
    <div className="my-access">
      <header>
        <BadgeCheck size={30} aria-hidden />
        <div>
          <h1>My access</h1>
          <p>
            {data?.name} {hotel && '· ' + hotel.name}
          </p>
        </div>
        <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw size={15} aria-hidden /> Refresh
        </button>
      </header>
      {query.isPending ? (
        <p role="status">Checking your permissions…</p>
      ) : !data ? (
        <p role="alert">We couldn’t verify your access. Check your connection and refresh.</p>
      ) : (
        <>
          {data.properties.length > 1 && (
            <select
              aria-label="Property"
              value={hotel?.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {data.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <p>
            Only your access is shown. Additional permissions come from individual grants or
            overrides. Shift, approval and order rules still apply.
          </p>
          {hotel ? <AccessList key={hotel.id} hotel={hotel} /> : <p>No active assignments.</p>}
        </>
      )}
    </div>
  );
}
