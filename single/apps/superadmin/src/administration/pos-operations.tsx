import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import './pos-operations.css';
type Rule = { source: string; food: string; drinks: string; autoPrint: boolean };
type Terminal = { outlet: string; terminal: string; label: string };
type Options = {
  items: { id: string; outlet: string; section: string }[];
  totals: {
    source: string;
    destination: string;
    section: string;
    units: number;
    orders: number;
    amount: number;
  }[];
  outlets: { id: string; name: string; open: boolean }[];
  routing: { revision: number; settings: { enabled: boolean; rules: Rule[] } };
  moniepoint: { revision: number; settings: { mode: string; terminals: Terminal[] } };
  recent: {
    id: string;
    terminal: string;
    channel: string;
    amount: number;
    simulation: boolean;
    state: string;
    order_number: string | null;
    created: string;
    suffix: string;
    payment_status: string | null;
    method: string | null;
  }[];
  activity: { action: string; reason: string; createdAt: string }[];
};
const date = (d: string) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' });
export function PosOperations({ propertyId, bank }: { propertyId: string; bank: boolean }) {
  const area = bank ? 'moniepoint' : 'routing',
    path = '/api/v1/admin/properties/' + propertyId + '/pos-operations';
  const cache = useQueryClient(),
    q = useQuery({ queryKey: [path], queryFn: () => ownerApi<Options>(path), retry: false });
  const [draft, set] = useState<Options>(),
    [reason, explain] = useState(''),
    [message, tell] = useState('');
  const save = useMutation({
    mutationFn: async (payload: unknown) =>
      ownerApi<Options>(path, { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: (data) => {
      cache.setQueryData([path], data);
      set(undefined);
      explain('');
      tell('Settings saved.');
    },
  });
  const test = useMutation({
    mutationFn: (body: unknown) =>
      ownerApi(path + '/simulate', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: async () => {
      await q.refetch();
      tell('Test recorded. No payment was taken.');
    },
  });
  const data = draft ?? q.data;
  if (!data)
    return (
      <section className="pos-config">
        {q.isError ? 'Unable to load settings.' : 'Loading settings…'}{' '}
        <button onClick={() => void q.refetch()}>Refresh</button>
      </section>
    );
  const { outlets, routing, moniepoint } = data,
    { rules, enabled } = routing.settings,
    { terminals, mode } = moniepoint.settings;
  const edit = (next: Options) => {
    tell('');
    save.reset();
    test.reset();
    set(next);
  };
  const routes = (patch: Partial<typeof routing.settings>) =>
    edit({ ...data, routing: { ...routing, settings: { ...routing.settings, ...patch } } });
  const devices = (next: Terminal[], m = mode) =>
    edit({ ...data, moniepoint: { ...moniepoint, settings: { terminals: next, mode: m } } });
  const update = (i: number, p: Partial<Terminal>) =>
    devices(terminals.map((v, j) => (i === j ? { ...v, ...p } : v)));
  const outlet = (
    label: string,
    id: string,
    onChange: (value: string) => void,
    disabled = false,
  ) => (
    <select
      aria-label={label}
      value={id}
      required
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Choose outlet</option>
      {outlets.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {!o.open ? ' · paused' : ''}
        </option>
      ))}
    </select>
  );
  const find = (regex: RegExp) => outlets.find((o) => regex.test(o.name.trim()))?.id;
  const restaurant = find(/^restaurant$/i),
    bar = find(/^inner bar$/i);
  const preset = outlets.filter(
    (o) =>
      [restaurant, bar].includes(o.id) ||
      /^(outside pool bar|pool bar outside|pool bar inside|pool bar|inner pool bar|poolbar)$/i.test(
        o.name.trim(),
      ),
  );
  const name = (id: string) => outlets.find((o) => o.id === id)?.name ?? 'Unavailable';
  const preview = rules.flatMap((r) =>
    (['food', 'drinks'] as const).map((section) => {
      const eligible = data.items.filter((i) => i.outlet === r.source && i.section === section);
      const offered = new Set(data.items.filter((i) => i.outlet === r[section]).map((i) => i.id));
      return {
        from: name(r.source),
        to: name(r[section]),
        section,
        eligible: eligible.length,
        missing: eligible.filter((i) => !offered.has(i.id)).length,
        open: !!outlets.find((o) => o.id === r[section])?.open,
      };
    }),
  );
  const busy = save.isPending || test.isPending;
  const status = q.data?.[area];
  return (
    <section className="pos-config">
      <div className="pc-bar">
        <div>
          <small>QR ADMIN / {bank ? 'PAYMENTS' : 'ORDER SETTINGS'}</small>
          <h1>{bank ? 'Moniepoint' : 'Split orders'}</h1>
        </div>
        <b>
          {draft
            ? 'Unsaved changes'
            : bank
              ? 'Saved mode · ' + mode
              : enabled
                ? 'Routing enabled'
                : 'Routing off'}
        </b>
        <button disabled={busy || !!draft} onClick={() => void q.refetch()}>
          Refresh
        </button>
      </div>
      <p>
        {bank
          ? 'Record a checked receipt against a POS payment, or practise with test references. No live bank connection or automatic verification.'
          : 'Keep one guest bill and one sale at the ordering outlet. Only preparation tickets travel to the assigned kitchen and bar. Services stay local.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          tell('');
          save.mutate({ ...data[area], area, reason });
        }}
      >
        <fieldset disabled={busy}>
          {bank ? (
            <>
              <h2>Terminal assignments</h2>
              <label>
                Matching mode{' '}
                <select value={mode} onChange={(e) => devices(terminals, e.target.value)}>
                  <option value="off">Off</option>
                  <option value="simulation">Simulation only</option>
                  <option value="manual">Manual verification</option>
                </select>
              </label>
              <p>
                Use the terminal ID on the slip. Keep passwords, account numbers and API keys out of
                these fields. Cashiers must confirm the bank credit independently in manual mode.
              </p>
              {terminals.map((t, i) => (
                <div key={i} className="pc-line">
                  {outlet('Outlet', t.outlet, (outlet) => update(i, { outlet }))}
                  <input
                    required
                    minLength={2}
                    maxLength={45}
                    aria-label="Terminal name"
                    placeholder="Terminal name"
                    value={t.label}
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                  <input
                    required
                    pattern="[A-Za-z0-9_\\-]{3,48}"
                    title="3–48 letters, numbers, underscore or dash"
                    placeholder="Terminal ID"
                    aria-label="Terminal ID"
                    value={t.terminal}
                    onChange={(e) => update(i, { terminal: e.target.value.toUpperCase() })}
                  />
                  <button
                    type="button"
                    onClick={() => devices(terminals.filter((_, j) => i !== j))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => devices([...terminals, { outlet: '', label: '', terminal: '' }])}
              >
                + Add terminal
              </button>
            </>
          ) : (
            <>
              <div className="pc-bar">
                <label>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => routes({ enabled: e.target.checked })}
                  />{' '}
                  Enable split preparation
                </label>
                {restaurant && bar && (
                  <button
                    type="button"
                    onClick={() =>
                      routes({
                        rules: [
                          ...rules.filter((r) => !preset.some((o) => o.id === r.source)),
                          ...preset.map((o) => ({
                            source: o.id,
                            food: restaurant,
                            drinks: o.id === restaurant ? bar : o.id,
                            autoPrint: false,
                          })),
                        ],
                      })
                    }
                  >
                    Preview restaurant &amp; bar defaults
                  </button>
                )}
              </div>
              <p>
                Tick each ordering outlet to configure its destinations. Unselected outlets keep
                their current workflow. Existing orders retain their original routes.
              </p>
              <div className="pc-table">
                <table>
                  <thead>
                    <tr>
                      <th>Ordering outlet</th>
                      <th>Food → kitchen</th>
                      <th>Drinks → bar</th>
                      <th>Allow auto print</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outlets.map((o) => {
                      const r = rules.find((v) => v.source === o.id),
                        remove = rules.filter((v) => v !== r);
                      const change = (patch: Partial<Rule>) =>
                        routes({
                          rules: [
                            ...remove,
                            {
                              source: o.id,
                              food: o.id,
                              drinks: o.id,
                              autoPrint: false,
                              ...r,
                              ...patch,
                            },
                          ],
                        });
                      return (
                        <tr key={o.id}>
                          <td>
                            <label>
                              <input
                                type="checkbox"
                                checked={!!r}
                                onChange={(e) =>
                                  e.target.checked ? change({}) : routes({ rules: remove })
                                }
                              />{' '}
                              {o.name}
                            </label>
                          </td>
                          <td>
                            {outlet(
                              'Food from ' + o.name,
                              r?.food ?? o.id,
                              (food) => change({ food }),
                              !r,
                            )}
                          </td>
                          <td>
                            {outlet(
                              'Drinks from ' + o.name,
                              r?.drinks ?? o.id,
                              (drinks) => change({ drinks }),
                              !r,
                            )}
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={'Automatic printing for ' + o.name}
                              checked={!!r?.autoPrint}
                              disabled={!r}
                              onChange={(e) => change({ autoPrint: e.target.checked })}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!!preview.length && (
                <>
                  <h2>Route preview</h2>
                  {preview.map((r, i) => (
                    <div key={i}>
                      {r.from} → {r.to} · {r.section} · {r.eligible - r.missing} of {r.eligible}{' '}
                      items matched {r.missing > 0 && <strong> · {r.missing} unavailable</strong>}
                      {!r.open && <strong> · destination closed</strong>}
                    </div>
                  ))}
                </>
              )}
              <p>
                Each destination needs the same active menu item. Unavailable items block the order.
                Cross-outlet orders require a connection. For automatic printing, also select the
                receiving outlet in Preparation tickets on one desktop per session.
              </p>
              {rules.some((r) => !outlets.some((o) => o.id === r.source)) && (
                <button
                  type="button"
                  onClick={() =>
                    routes({ rules: rules.filter((r) => outlets.some((o) => o.id === r.source)) })
                  }
                >
                  Remove inactive sources
                </button>
              )}
            </>
          )}
          <div className="pc-bar">
            <input
              required
              placeholder="Reason for change"
              aria-label="Reason for change"
              minLength={5}
              maxLength={200}
              value={reason}
              onChange={(e) => explain(e.target.value)}
            />
            <button
              type="button"
              disabled={!draft}
              onClick={() => {
                set(undefined);
                explain('');
                save.reset();
              }}
            >
              Discard
            </button>
            <button
              className="pc-save"
              disabled={
                !draft || reason.trim().length < 5 || status?.revision !== data[area].revision
              }
            >
              Save settings
            </button>
          </div>
        </fieldset>
      </form>
      {draft && status?.revision !== data[area].revision && (
        <p role="alert">Settings changed elsewhere. Discard and review before saving.</p>
      )}
      {bank && !draft && mode === 'simulation' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            tell('');
            const d = new FormData(e.currentTarget);
            test.mutate({
              terminal: d.get('terminal'),
              reference: d.get('reference'),
              amount: Math.round(Number(d.get('amount')) * 100),
              channel: d.get('channel'),
              order: d.get('order') || undefined,
            });
          }}
        >
          <fieldset disabled={busy}>
            <h2>Test reference matching</h2>
            <p>
              Leave the test bill blank to add a sample. Repeat with the same details and a test
              bill to match it.
            </p>
            <div className="pc-bar">
              <select aria-label="Test terminal" name="terminal">
                {terminals.map((t) => (
                  <option key={t.terminal} value={t.terminal}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select aria-label="Test channel" name="channel">
                <option value="transfer">POS transfer</option>
                <option value="card">Card</option>
              </select>
              <input
                placeholder="Sample reference"
                name="reference"
                required
                minLength={4}
                maxLength={80}
              />
              <input
                placeholder="Amount (₦)"
                type="number"
                step=".01"
                min=".01"
                name="amount"
                required
              />
              <input name="order" placeholder="Test bill (optional)" minLength={2} />
              <button>Run simulation</button>
            </div>
          </fieldset>
        </form>
      )}
      {(message || save.error || test.error || q.isError) && (
        <p role="status">
          {save.error?.message ||
            test.error?.message ||
            (q.isError ? 'Unable to refresh.' : message)}
        </p>
      )}
      {bank && (
        <article>
          <h2>Latest terminal records</h2>
          {!data.recent.length ? (
            'No entries yet.'
          ) : (
            <div className="pc-table">
              <table>
                <thead>
                  <tr>
                    {[
                      'Lagos time',
                      'Terminal',
                      'Channel',
                      'Reference',
                      'Amount',
                      'Order',
                      'Match',
                      'Payment',
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((v) => (
                    <tr key={v.id}>
                      <td>{date(v.created)}</td>
                      <td>{v.terminal}</td>
                      <td>{v.channel}</td>
                      <td>…{v.suffix}</td>
                      <td>₦{(v.amount / 100).toFixed(2)}</td>
                      <td>{v.order_number ?? '—'}</td>
                      <td>
                        {v.simulation ? 'Test · ' : ''}
                        {v.state}
                      </td>
                      <td>
                        {v.payment_status ?? '—'} {v.method}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}
      {!bank && (
        <article>
          <h2>Today’s preparation by outlet</h2>
          <p>
            Includes active orders. Item values exclude order-level fees and adjustments. Each
            ticket belongs to the original sale.
          </p>
          {!data.totals.length ? (
            'No routed orders today.'
          ) : (
            <div className="pc-table">
              <table>
                <thead>
                  <tr>
                    {['From', 'To', 'Menu', 'Orders', 'Units', 'Item value'].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.totals.map((row, i) => (
                    <tr key={i}>
                      <td>{name(row.source)}</td>
                      <td>{name(row.destination)}</td>
                      <td>{row.section}</td>
                      <td>{row.orders}</td>
                      <td>{row.units}</td>
                      <td>₦{(row.amount / 100).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}
      <article>
        <h2>Recent changes</h2>
        {data.activity
          .filter((a) => a.action.endsWith('.' + area))
          .map((a, i) => (
            <p key={i}>
              {date(a.createdAt)} · {a.reason}
            </p>
          ))}
        {!data.activity.some((a) => a.action.endsWith('.' + area)) && 'No changes recorded.'}
      </article>
    </section>
  );
}

type SignInPolicy = {
  signin: { revision: number; settings: { mode: string } };
  phoneCoverage: { total: number; missing: number };
};
export function StaffSignin({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/pos-operations';
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<SignInPolicy>(path),
    retry: false,
  });
  const [draft, set] = useState<{ mode: string; revision: number }>();
  const [reason, explain] = useState('');
  const save = useMutation({
    mutationFn: () =>
      ownerApi<SignInPolicy>(path, {
        method: 'PUT',
        body: JSON.stringify({
          area: 'signin',
          revision: draft?.revision,
          settings: { mode: draft?.mode },
          reason,
        }),
      }),
    onSuccess: (data) => {
      cache.setQueryData([path], data);
      set(undefined);
      explain('');
    },
  });
  const d = q.data;
  if (!d?.signin || !d.phoneCoverage || q.error)
    return (
      <section className="pos-config">
        {q.isPending ? 'Loading…' : 'Unable to load staff sign-in settings.'}
        <button onClick={() => void q.refetch()}>Refresh</button>
      </section>
    );
  const { missing, total } = d.phoneCoverage;
  const current = d.signin.settings.mode;
  return (
    <section className="pos-config">
      <div className="pc-bar">
        <h1>Staff sign-in</h1>
        <button onClick={() => void q.refetch()}>Refresh</button>
      </div>
      <p>
        Choose which identifier staff can use with their password. MFA, passkeys, SSO, badges and
        existing PIN access keep their current rules. Owners retain email access for recovery.
      </p>
      <fieldset disabled={save.isPending}>
        <legend>Password sign-in</legend>
        <label>
          Allowed identifier{' '}
          <select
            value={draft?.mode ?? current}
            onChange={(e) => {
              set({ mode: e.target.value, revision: d.signin.revision });
              save.reset();
            }}
          >
            <option value="both">Email or phone number</option>
            <option value="email">Email only</option>
            <option value="phone" disabled={!!missing || !total}>
              Phone number only
            </option>
          </select>
        </label>
        <p>
          {total - missing} of {total} active staff password accounts have a unique phone number.
          Update missing or shared numbers in Staff Management before choosing phone only.
        </p>
        <div className="pc-bar">
          <input
            aria-label="Reason for change"
            placeholder="Reason for change"
            maxLength={200}
            value={reason}
            onChange={(e) => explain(e.target.value)}
          />
          <button
            className="pc-save"
            disabled={
              !draft ||
              draft.mode === current ||
              draft.revision !== d.signin.revision ||
              reason.trim().length < 5
            }
            onClick={() => save.mutate()}
          >
            Save settings
          </button>
        </div>
        {save.isSuccess && <p role="status">Staff sign-in settings saved.</p>}
        {(save.error || (draft && draft.revision !== d.signin.revision)) && (
          <p role="alert">Could not save. Refresh and check staff profiles and approval.</p>
        )}
      </fieldset>
    </section>
  );
}
