import { ReasonField } from './reason-field.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  KeyRound,
  Plus,
  RefreshCw,
  LockKeyhole,
  ClipboardList,
  History,
  PackageCheck,
  Boxes,
} from 'lucide-react';
import './operations.css';
type Props = {
  property: string;
  user: string;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
};
type Entry = { id: string; label: string; category: string; revision: number; updated: string };
type Secret = { secret: string; login: string; notes: string };
type Log = {
  id: string;
  action: string;
  actor: string;
  createdAt: string;
  after: { label: string };
};
const time = (v: string) => new Date(v).toLocaleString('en-GB');
export function ProjectVault({ property, user, api }: Props) {
  const path = '/api/v1/admin/properties/' + property + '/credentials';
  const list = useQuery({
    queryKey: ['credential-directory', user, property],
    queryFn: () => api<{ entries: Entry[]; history: Log[] }>(path),
    gcTime: 0,
    retry: false,
  });
  const [draft, edit] = useState<Entry | null>(),
    [open, show] = useState<(Secret & { label: string }) | null>(null);
  const [search, find] = useState(''),
    [notice, say] = useState(''),
    [busy, setBusy] = useState(false);
  const [history, toggle] = useState(false);
  const lock = useRef(0);
  useEffect(() => {
    const hide = () => {
      lock.current++;
      show(null);
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      lock.current++;
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(() => {
    if (open) {
      const id = setTimeout(() => show(null), 45000);
      return () => clearTimeout(id);
    }
  }, [open]);
  async function act(action: string, entry?: Entry | null, values?: FormData) {
    const revision = lock.current;
    setBusy(true);
    say('');
    show(null);
    try {
      const result = await api<Secret>(path, {
        method: 'POST',
        cache: 'no-store',
        body: JSON.stringify({
          action,
          ...(entry && { id: entry.id, revision: entry.revision }),
          ...(values && Object.fromEntries(values)),
        }),
      });
      if (action === 'reveal' && entry) {
        if (revision === lock.current && !document.hidden) show({ ...result, label: entry.label });
      } else {
        edit(undefined);
        say(action === 'delete' ? 'Credential removed.' : 'Credential saved.');
      }
      await list.refetch();
    } catch {
      say('Unable to complete this action. Verify your access, label and current revision.');
    } finally {
      setBusy(false);
    }
  }
  const entries = list.data?.entries.filter((e) =>
    (e.label + ' ' + e.category).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <section className="hq-work hq-vault">
      <header>
        <div>
          <small>SUPER ADMIN ONLY</small>
          <h1>
            <KeyRound /> Credential vault
          </h1>
          <p>
            Save project access details here. Use public labels only. Login, secret and notes are
            encrypted.
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            show(null);
            edit(undefined);
            toggle(!history);
          }}
        >
          <History />
          {history ? 'Credentials' : 'Access history'}
        </button>
        <button
          className="accent"
          disabled={busy}
          onClick={() => {
            toggle(false);
            show(null);
            edit(null);
          }}
        >
          <Plus />
          Add credential
        </button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {list.isError && <p role="alert">Vault unavailable. Check your Super Admin access.</p>}
      {list.isPending && <p>Loading vault…</p>}
      {open && (
        <section className="hq-record">
          <h2>
            <LockKeyhole /> {open.label}
          </h2>
          <p>Hides after 45 seconds or when you leave this window.</p>
          <label>
            Login
            <input readOnly autoComplete="off" value={open.login} />
          </label>
          <label>
            Secret
            <textarea readOnly spellCheck={false} value={open.secret} />
          </label>
          <p style={{ whiteSpace: 'pre-wrap' }}>{open.notes}</p>
          <button onClick={() => show(null)}>Hide now</button>
        </section>
      )}
      {draft !== undefined && (
        <form
          className="hq-record"
          autoComplete="off"
          key={draft?.id || 'new'}
          onSubmit={(e) => {
            e.preventDefault();
            void act(draft ? 'replace' : 'add', draft, new FormData(e.currentTarget));
          }}
        >
          <h2>{draft ? 'Replace all fields' : 'New credential'}</h2>
          <div className="hq-fields">
            <label>
              Public label
              <input
                name="label"
                required
                minLength={2}
                maxLength={96}
                defaultValue={draft?.label}
              />
            </label>
            <label>
              Category
              <input
                name="category"
                required
                maxLength={48}
                placeholder="Hosting, email, API…"
                defaultValue={draft?.category}
              />
            </label>
          </div>
          <label>
            Login or endpoint
            <input autoComplete="off" name="login" maxLength={320} />
          </label>
          <label>
            Secret or private key
            <textarea
              className="hq-secret"
              spellCheck={false}
              autoComplete="off"
              required
              name="secret"
              maxLength={16384}
            />
          </label>
          <label>
            Private notes
            <textarea name="notes" spellCheck={false} maxLength={4000} />
          </label>
          <p>
            This saves a copy. To rotate an active password or key, change it at the service first.
          </p>
          <button type="button" onClick={() => edit(undefined)}>
            Cancel
          </button>{' '}
          <button className="accent" disabled={busy}>
            Verify and save
          </button>
        </form>
      )}
      {history ? (
        <section className="hq-record">
          <h2>Last 100 actions</h2>
          {list.data?.history.map((h) => (
            <div className="hq-line" key={h.id}>
              <strong>{h.after.label}</strong>
              <span>{h.action.replace('vault.', '')}</span>
              <span>{h.actor}</span>
              <time>{time(h.createdAt)}</time>
            </div>
          ))}
        </section>
      ) : (
        <section className="hq-record">
          <input
            aria-label="Find credential"
            placeholder="Find a label or category"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          {entries?.length === 0 && <p>No credentials found.</p>}
          {entries?.map((e) => (
            <div key={e.id} className="hq-line">
              <div>
                <strong>{e.label}</strong>
                <small>
                  {e.category} · Updated {time(e.updated)}
                </small>
              </div>
              <button
                disabled={busy}
                onClick={() => {
                  edit(undefined);
                  void act('reveal', e);
                }}
              >
                Reveal
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  show(null);
                  edit(e);
                }}
              >
                Replace
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      'Remove ' +
                        e.label +
                        ' from this vault? This does not revoke the credential.',
                    )
                  )
                    void act('delete', e);
                }}
              >
                Remove
              </button>
            </div>
          ))}
        </section>
      )}
    </section>
  );
}

type StockMenu = 'drinks' | 'food' | 'all';
const menus = { all: 'Food and drinks', drinks: 'Drinks only', food: 'Food only' };
type Site = {
  menuScope: StockMenu;
  routes: { revision: number } & Record<
    'drinks' | 'food',
    { id: string; name: string; enabled: boolean; sources: string[] }
  >;
  id: string;
  name: string;
  enabled: boolean;
  configure: boolean;
  adjust: boolean;
  count: boolean;
  review: boolean;
  revision: number;
};
type Row = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  onHand: number;
  reserved: number;
  revision: number;
  section: string;
  initialized: boolean;
  active: boolean;
  local: boolean;
};
type Sheet = {
  site: Site;
  onDuty: {
    id: string;
    name: string;
    from: string;
    to: string;
    sections: string[];
    location: string;
  }[];
  losses: {
    id: string;
    at: string;
    staff: string;
    actor: string;
    name: string;
    sku: string;
    unit: string;
    quantity: number;
    reason: string;
    deducted: boolean;
  }[];
  items: Row[];
  shifts: { id: string; startsAt: string; endsAt: string }[];
  counts: {
    at: string;
    phase: string;
    own: boolean;
    staff: string;
    shift: string;
    details: {
      note: string;
      from: string;
      to: string;
      lines: { name: string; sku: string; expected: number; quantity: number; variance: number }[];
    };
  }[];
  movements: {
    id: string;
    actor: string;
    reason: string;
    createdAt: string;
    quantity: number;
    balance: { menuItem: { sku: string } };
  }[];
};
type StockLocation = {
  id: string;
  name: string;
  assigned: boolean;
  suppliers: string[];
  items: { sku: string; name: string; onHand: number; reserved: number; unit: string }[];
};
function Availability({
  sites,
  selected,
  choose,
}: {
  sites: StockLocation[];
  selected: string;
  choose: (id: string) => void;
}) {
  const [search, set] = useState('');
  const [focus, view] = useState('');
  const [filter, show] = useState('All products');
  const current =
    sites.find((s) => s.id === selected && s.assigned) ?? sites.find((s) => s.assigned);
  if (!current) return null;
  const others = sites.filter((s) => s !== current).sort((a, b) => a.name.localeCompare(b.name));
  const supplies = others.filter((s) => current.suppliers.includes(s.id));
  const remaining = others.filter((s) => !supplies.includes(s));
  const ordered = [current, ...supplies, ...remaining];
  const selectedSite =
    ordered.find((o) => o.id === focus) ?? ordered.find((o) => o.items.length) ?? current;
  const query = search.trim().toLowerCase();
  const results = (site: StockLocation) =>
    site.items.filter((i) => (i.name + ' ' + i.sku).toLowerCase().includes(query));
  const active =
    query && !results(selectedSite).length
      ? (ordered.find((o) => results(o).length) ?? selectedSite)
      : selectedSite;
  const items = results(active);
  const groups = {
    'All products': items,
    'In stock': items.filter((i) => i.onHand > i.reserved),
    'Out of stock': items.filter((i) => i.onHand <= i.reserved),
    Reserved: items.filter((i) => i.reserved > 0),
  };
  const list = groups[filter as keyof typeof groups];
  return (
    <section className="stock-explorer">
      <header>
        <div>
          <small>Serving from</small>
          <h2>{current.name}</h2>
          {!current.items.length && (
            <span>
              No local balances recorded.{' '}
              {supplies.length > 0 && 'Check the supplying outlets below.'}
            </span>
          )}
        </div>
        {sites.filter((s) => s.assigned).length > 1 && (
          <label>
            Current outlet
            <select
              value={current.id}
              onChange={(e) => {
                choose(e.target.value);
                view('');
                show('All products');
              }}
            >
              {sites
                .filter((s) => s.assigned)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <input
          type="search"
          aria-label="Search all outlet balances"
          placeholder="Search all outlets by product or SKU"
          value={search}
          onChange={(e) => {
            set(e.target.value);
            show('All products');
          }}
        />
      </header>
      <div className="stock-layout">
        <aside>
          {[[current], supplies, remaining].map(
            (group, index) =>
              group.length > 0 && (
                <div key={index}>
                  <h3>{['Current outlet', 'Supplying outlets', 'Other outlets'][index]}</h3>
                  {group.map((o) => (
                    <button
                      type="button"
                      key={o.id}
                      aria-pressed={active === o}
                      onClick={() => {
                        view(o.id);
                        show('All products');
                        if (!results(o).length) set('');
                      }}
                    >
                      {o.name}
                      <span>{results(o).length}</span>
                    </button>
                  ))}
                </div>
              ),
          )}
        </aside>
        <div>
          <h2>{active.name}</h2>
          <nav aria-label="Availability">
            {Object.entries(groups).map(([title, rows]) => (
              <button key={title} aria-pressed={filter === title} onClick={() => show(title)}>
                {title}
                <strong>{rows.length}</strong>
              </button>
            ))}
          </nav>
          {!list.length ? (
            <p role="status">
              {active.items.length
                ? 'No products match these filters.'
                : 'No stock counts recorded here.'}
            </p>
          ) : (
            <div className="stock-results">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>On hand</th>
                    <th>Reserved</th>
                    <th>Available</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((i) => (
                    <tr key={i.sku}>
                      <td>
                        <strong>{i.name}</strong>
                        <small>
                          {i.sku} · {i.unit}
                        </small>
                      </td>
                      <td>{i.onHand}</td>
                      <td>{i.reserved}</td>
                      <td>
                        <b data-empty={i.onHand <= i.reserved}>
                          {Math.max(0, i.onHand - i.reserved)}
                        </b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
export function OutletStock({
  preferred = '',
  property,
  user,
  api,
  outlet = '',
  settings = false,
}: Props & { preferred?: string; outlet?: string; settings?: boolean }) {
  const overview = useQuery({
    queryKey: ['stock-availability', property, user],
    queryFn: () => api<StockLocation[]>('/api/v1/staff/sku/' + property + '/stock-overview'),
    enabled: !settings,
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  });

  const path = '/api/v1/staff/sku/' + property + '/duty-stock';
  const sites = useQuery({
    queryKey: ['stock-duty', property, user],
    queryFn: () => api<{ outlets: Site[] }>(path),
    retry: false,
    gcTime: 0,
  });
  const [choice, pick] = useState(outlet || preferred);
  const options = sites.data?.outlets.filter((s) => !outlet || s.id === outlet);
  const selected =
    overview.data?.find((s) => s.assigned && s.id === choice)?.id ??
    overview.data?.find((s) => s.assigned)?.id ??
    choice;
  const o =
    options?.find((s) => s.id === (settings ? choice : selected))?.id ||
    (settings || overview.isError ? options?.[0]?.id : '') ||
    '';
  const sheet = useQuery({
    queryKey: ['stock-duty', property, user, o],
    queryFn: () => api<Sheet>(path + '?outlet=' + o),
    enabled: !!o,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return (
    <section className="hq-work">
      <header>
        <div>
          <small>INVENTORY</small>
          <h1>
            <Boxes />
            Outlet stock
          </h1>
        </div>
        {(settings || overview.isError) && (
          <label>
            Service outlet
            <select value={o} onChange={(e) => pick(e.target.value)}>
              {options?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {!s.enabled ? ' · Off' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          onClick={() => {
            if (!settings) void overview.refetch();
            void sites.refetch();
            if (o) void sheet.refetch();
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </header>
      {!settings &&
        (overview.isError ? (
          <p role="alert">Stock availability unavailable. Refresh to retry.</p>
        ) : overview.data ? (
          <Availability sites={overview.data} selected={selected} choose={pick} />
        ) : (
          <p>Loading availability…</p>
        ))}
      {sites.isError || sheet.isError ? (
        <p role="alert">Unable to load stock for this outlet.</p>
      ) : !o && !sites.isPending ? (
        settings ? (
          <p>No assigned outlet requires stocktaking.</p>
        ) : null
      ) : sheet.data ? (
        <StockSheet
          key={o + sheet.dataUpdatedAt}
          sheet={sheet.data}
          settings={settings}
          save={async (body) => {
            await api(path + '/' + o, { method: 'POST', body: JSON.stringify(body) });
            await Promise.all([sheet.refetch(), sites.refetch(), !settings && overview.refetch()]);
          }}
        />
      ) : (
        <p>Loading outlet…</p>
      )}
    </section>
  );
}
function StockSheet({
  sheet,
  save,
  settings,
}: {
  sheet: Sheet;
  save: (body: unknown) => Promise<void>;
  settings: boolean;
}) {
  const { site, items, counts, movements, shifts } = sheet;
  const [menu, setMenu] = useState<StockMenu>(site.menuScope);
  const saveScope = (enabled: boolean) => {
    const action = enabled ? (site.enabled ? 'Update' : 'Enable') : 'Disable';
    if (confirm(action + ' stocktaking at ' + site.name + ' · ' + menus[menu] + '?'))
      void send({ action: 'configure', enabled, menuScope: menu, revision: site.revision });
  };
  const [phase, setPhase] = useState('opening'),
    [shift, selectShift] = useState(shifts[0]?.id || '');
  const [panel, setPanel] = useState(
    settings ? 'settings' : site.adjust ? 'balance' : site.count ? 'count' : 'history',
  );
  const [filter, search] = useState(''),
    [lines, setLines] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false),
    [error, fail] = useState('');
  const [lossProduct, chooseProduct] = useState('');
  const product = items.find((i) => i.id === lossProduct && i.local);
  const [target, select] = useState<Row>();
  const [reason, note] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const current = items.filter((i) => i.local && i.active);
  const entered = current.filter((i) => lines[i.id]?.trim()).length;
  const submitted = (p: string) => counts.some((c) => c.own && c.phase === p && c.shift === shift);
  const match = (i: Row) => (i.name + ' ' + i.sku).toLowerCase().includes(filter.toLowerCase());
  const send = async (body: unknown) => {
    setBusy(true);
    fail('');
    try {
      await save(body);
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save. Refresh and retry.');
      setBusy(false);
    }
  };
  const finder = (
    <input
      aria-label="Find stock"
      placeholder="Find a product or SKU"
      value={filter}
      onChange={(e) => search(e.target.value)}
    />
  );
  return (
    <>
      <section className="hq-record">
        <div className="hq-line">
          <div>
            <strong>Stocktaking and keeping · {site.enabled ? 'On' : 'Off'}</strong>
            <small>
              {site.name} · {menus[site.menuScope]}. Count stock once at the supplying outlet.
            </small>
          </div>
          {site.configure && (
            <>
              <label>
                Menus to count
                <select
                  disabled={busy}
                  value={menu}
                  onChange={(e) => setMenu(e.target.value as StockMenu)}
                >
                  {Object.entries(menus).map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {site.enabled && menu !== site.menuScope && (
                <button disabled={busy} onClick={() => saveScope(true)}>
                  Save menus
                </button>
              )}
              <button disabled={busy} onClick={() => saveScope(!site.enabled)}>
                {site.enabled ? 'Disable' : 'Enable'} stocktaking
              </button>
            </>
          )}
        </div>
        {(['drinks', 'food'] as const).map((key) => {
          const route = site.routes[key];
          return (
            <div className="hq-line" key={key}>
              <strong>{key === 'drinks' ? 'Drinks' : 'Food'}</strong>
              <div>
                {route.id === site.id ? 'Local supply' : 'Supplied by ' + route.name}
                <small>
                  {route.enabled ? 'Count at ' + route.name : 'Counting off at ' + route.name}
                  {route.sources.length ? ' · Also supplies ' + route.sources.join(', ') : ''}
                </small>
              </div>
            </div>
          );
        })}
        {site.configure && (
          <small>
            Split Orders determines the supplying outlet. This controls counts and stock
            adjustments. Sales availability, recipe settings, existing balances and history stay
            unchanged.
          </small>
        )}
      </section>
      {error && <p role="alert">{error}</p>}
      {!settings && (
        <>
          <nav>
            {site.enabled && site.adjust && (
              <button aria-pressed={panel === 'balance'} onClick={() => setPanel('balance')}>
                <PackageCheck />
                Update stock
              </button>
            )}
            {site.enabled && site.count && (
              <button aria-pressed={panel === 'count'} onClick={() => setPanel('count')}>
                <ClipboardList />
                Shift count
              </button>
            )}
            {(site.adjust || sheet.losses?.length > 0) && (
              <button aria-pressed={panel === 'loss'} onClick={() => setPanel('loss')}>
                Destroyed items
              </button>
            )}
            <button aria-pressed={panel === 'history'} onClick={() => setPanel('history')}>
              <History />
              History
            </button>
          </nav>
          {panel === 'loss' && (
            <section className="hq-record">
              <h2>Destroyed items · {site.name}</h2>
              <p>
                Record each incident once at the supplying outlet. This does not charge the employee
                or alter a sale.
              </p>
              {site.adjust &&
                (!sheet.onDuty?.length ? (
                  <p>No eligible staff on duty at this outlet.</p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const values = new FormData(e.currentTarget);
                      const shift = String(values.get('shift')),
                        staff = sheet.onDuty.find((s) => s.id === shift);
                      const quantity = Number(values.get('quantity'));
                      if (
                        !product ||
                        !staff ||
                        !confirm(
                          'Record ' +
                            quantity +
                            ' × ' +
                            product.name +
                            ' against ' +
                            staff.name +
                            '? ' +
                            (product.initialized
                              ? 'Stock will be reduced.'
                              : 'Incident only. No stock balance.'),
                        )
                      )
                        return;
                      void send({
                        action: 'destroy',
                        shift,
                        request: key,
                        line: { id: product.id, quantity, revision: product.revision },
                        reason: values.get('reason'),
                        deduct: product.initialized,
                        routingRevision: site.routes.revision,
                      });
                    }}
                  >
                    <div className="hq-fields">
                      <label>
                        Product
                        <select
                          required
                          value={lossProduct}
                          onChange={(e) => chooseProduct(e.target.value)}
                        >
                          <option value="">Choose a local product</option>
                          {items
                            .filter((i) => i.local)
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} · {i.sku}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Staff on shift
                        <select
                          disabled={!product}
                          key={lossProduct}
                          required
                          name="shift"
                          defaultValue=""
                        >
                          <option value="">Select staff</option>
                          {sheet.onDuty
                            .filter((s) => !product || s.sections.includes(product.section))
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} · {s.location} · {new Date(s.from).toLocaleString()} –{' '}
                                {new Date(s.to).toLocaleString()}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Quantity
                        <input type="number" name="quantity" min="1" step="1" required />
                      </label>
                      <label>
                        Reason
                        <ReasonField
                          category="stock"
                          name="reason"
                          minLength={5}
                          maxLength={300}
                          required
                        />
                      </label>
                    </div>
                    {product && (
                      <p>
                        {product.initialized
                          ? 'Posts waste against available stock · ' +
                            (product.onHand - product.reserved) +
                            ' ' +
                            product.unit
                          : 'No opening balance. This is an incident record only.'}
                      </p>
                    )}
                    <button disabled={busy || !product}>Record destroyed items</button>
                  </form>
                ))}
              <h3>Recent incidents</h3>
              {!sheet.losses.length && <p>No incidents recorded.</p>}
              {sheet.losses.map((l) => (
                <div className="hq-line" key={l.id}>
                  <div>
                    <strong>
                      {l.staff} · {l.quantity} × {l.name}
                    </strong>
                    <small>
                      {l.sku} · {l.reason}
                    </small>
                  </div>
                  <div>
                    {l.deducted ? 'Waste posted' : 'Incident only'}
                    <small>
                      {new Date(l.at).toLocaleString()} · {l.actor}
                    </small>
                  </div>
                </div>
              ))}
            </section>
          )}
          {site.enabled && panel === 'balance' && site.adjust && (
            <section className="hq-record">
              <h2>Outlet balances</h2>
              <p>
                Add opening quantities for the products you count. Shared or dedicated supply
                locations must be managed in Stores.
              </p>
              {target && (
                <form
                  key={target.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    if (confirm('Update ' + target.name + ' at ' + site.name + '?'))
                      void send({
                        action: 'adjust',
                        routingRevision: site.routes.revision,
                        siteRevision: site.revision,
                        mode: data.get('mode'),
                        request: key,
                        line: {
                          id: target.id,
                          revision: target.revision,
                          quantity: Number(data.get('quantity')),
                        },
                        reason: data.get('reason'),
                      });
                  }}
                >
                  <h2>
                    {target.name} · {target.onHand} {target.unit}
                  </h2>
                  <div className="hq-fields">
                    <label>
                      Change
                      <select name="mode">
                        <option value="add">Add</option>
                        <option value="reduce">Reduce</option>
                        <option value="set">Set balance</option>
                      </select>
                    </label>
                    <label>
                      Quantity
                      <input type="number" required min={0} max={1000000000} name="quantity" />
                    </label>
                  </div>
                  <label>
                    Reason
                    <ReasonField
                      category="order"
                      name="reason"
                      minLength={4}
                      maxLength={300}
                      required
                    />
                  </label>
                  <button type="button" onClick={() => select(undefined)}>
                    Cancel
                  </button>{' '}
                  <button className="accent" disabled={busy}>
                    Save change
                  </button>
                </form>
              )}
              {finder}
              {items.filter(match).map((i) => (
                <div key={i.id} className="hq-line">
                  <div>
                    <strong>{i.name}</strong>
                    <small>
                      {i.sku} ·{' '}
                      {i.local
                        ? i.active
                          ? i.reserved + ' reserved'
                          : 'No opening balance'
                        : 'Managed at supply location'}
                    </small>
                  </div>
                  <span>
                    {i.onHand} {i.unit}
                  </span>
                  <button
                    disabled={!i.local || busy}
                    onClick={(e) => {
                      select(i);
                      const holder = e.currentTarget.closest('section');
                      requestAnimationFrame(() =>
                        holder?.querySelector('form')?.scrollIntoView({ block: 'start' }),
                      );
                    }}
                  >
                    {i.active ? 'Update' : 'Add stock'}
                  </button>
                </div>
              ))}
            </section>
          )}
          {site.enabled && panel === 'count' && site.count && (
            <section className="hq-record">
              <h2>
                Shift count · {entered} of {current.length}
              </h2>
              <p>
                Record what you physically counted. Differences are saved for review and leave the
                stock balance unchanged.
              </p>
              {!shift ? (
                <p>
                  Start a shift for this outlet. Closing counts remain available for one hour after
                  your shift.
                </p>
              ) : !current.length ? (
                <p>
                  No local stock to count. Check the supply routes above and ask Accounts to verify
                  opening stock.
                </p>
              ) : (
                <>
                  <div className="hq-fields">
                    <label>
                      Shift
                      <select
                        value={shift}
                        onChange={(e) => {
                          selectShift(e.target.value);
                          setLines({});
                          note('');
                        }}
                      >
                        {shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {time(s.startsAt)} – {time(s.endsAt)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      When
                      <select
                        value={phase}
                        onChange={(e) => {
                          setPhase(e.target.value);
                          setLines({});
                          note('');
                        }}
                      >
                        <option value="opening">Opening</option>
                        <option value="closing">Closing</option>
                      </select>
                    </label>
                  </div>
                  {submitted(phase) || submitted('closing') ? (
                    <p>Count already submitted. See History.</p>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (confirm('Submit ' + phase + ' count for ' + site.name + '?'))
                          void send({
                            action: 'count',
                            routingRevision: site.routes.revision,
                            siteRevision: site.revision,
                            phase,
                            shift,
                            note: reason,
                            lines: current.map((i) => ({
                              id: i.id,
                              revision: i.revision,
                              quantity: Number(lines[i.id]),
                            })),
                          });
                      }}
                    >
                      {finder}
                      {current.filter(match).map((i) => (
                        <div key={i.id} className="hq-line">
                          <div>
                            <strong>{i.name}</strong>
                            <small>
                              {i.sku} · Expected {i.onHand} {i.unit}
                            </small>
                          </div>
                          <input
                            aria-label={'Count ' + i.name}
                            type="number"
                            min={0}
                            max={1000000000}
                            required
                            value={lines[i.id] ?? ''}
                            onChange={(e) => setLines({ ...lines, [i.id]: e.target.value })}
                          />
                          <b>{lines[i.id] ? Number(lines[i.id]) - i.onHand : '—'}</b>
                        </div>
                      ))}
                      <label>
                        Handover notes
                        <ReasonField
                          category="order"
                          value={reason}
                          maxLength={400}
                          onValueChange={(reasonText) => note(reasonText)}
                        />
                      </label>
                      <button disabled={busy || entered !== current.length} className="accent">
                        Submit {phase} count
                      </button>
                    </form>
                  )}
                </>
              )}
            </section>
          )}
          {panel === 'history' && (
            <section className="hq-record">
              <h2>Recent counts</h2>
              {!counts.length && <p>No counts recorded yet.</p>}
              {counts.map((c) => (
                <details key={c.shift + c.phase}>
                  <summary>
                    {time(c.at)} · {c.staff} · {c.phase} ·{' '}
                    {c.details.lines.filter((i) => i.variance).length} differences
                  </summary>
                  <p>
                    {time(c.details.from)} – {time(c.details.to)} · {c.details.note}
                  </p>
                  {c.details.lines.map((i) => (
                    <div key={i.sku} className="hq-line">
                      <strong>
                        {i.name} · {i.sku}
                      </strong>
                      <span>Expected {i.expected}</span>
                      <span>Counted {i.quantity}</span>
                      <b>Difference {i.variance}</b>
                    </div>
                  ))}
                </details>
              ))}
              {site.review && (
                <>
                  <h2>Recent balance changes</h2>
                  {movements.map((m) => (
                    <div className="hq-line" key={m.id}>
                      <div>
                        <strong>
                          {m.balance.menuItem.sku} · {m.quantity > 0 ? '+' : ''}
                          {m.quantity}
                        </strong>
                        <small>
                          {m.actor} · {time(m.createdAt)}
                        </small>
                      </div>
                      <span>{m.reason}</span>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
