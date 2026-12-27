import { TerminalReview } from './terminal-review.js';
import { useState } from 'react';
import {
  Beaker,
  CheckCheck,
  CircleOff,
  CreditCard,
  FlaskConical,
  History,
  Info,
  MapPin,
  Plus,
  ReceiptText,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { Empty, Metric, PanelTitle, WorkspaceHeader, type Navigate } from './paystack-workspace.js';
import { PaymentLinks } from './payment-settings.js';
import { useSettingsGuard } from './settings-studio.js';
import type { Options } from './pos-operations.js';
import './collections.css';

type Matching = Options['moniepoint']['settings'];
type Props = {
  path: string;
  data: Options;
  saved: Options['moniepoint'];
  navigate: Navigate;
  draft: boolean;
  busy: boolean;
  fetching: boolean;
  refresh: () => void;
  error?: string;
  notice: string;
  reason: string;
  explain: (value: string) => void;
  change: (value: Matching) => void;
  discard: () => void;
  save: (reason: string) => void;
  simulate: (sample: object) => void;
};
const recordColumns = [
  'Lagos time',
  'Terminal',
  'Channel',
  'Reference',
  'Amount',
  'Order',
  'Match',
  'Payment',
] as const;
const modes = [
  ['off', 'Off', CircleOff, 'Keep assignments without matching slips.'],
  ['simulation', 'Simulation only', Beaker, 'Practise with test references. No funds move.'],
  ['manual', 'Manual verification', CheckCheck, 'Record a slip after confirming the bank credit.'],
] as const;
const time = (value: string) =>
  new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const amount = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });

export function Moniepoint({
  path,
  data,
  saved,
  navigate,
  draft,
  busy,
  fetching,
  refresh,
  error,
  notice,
  reason,
  explain,
  change,
  discard,
  save,
  simulate,
}: Props) {
  const [search, find] = useState('');
  const [filter, choose] = useState('all');
  useSettingsGuard(draft, busy);
  const { mode, terminals } = data.moniepoint.settings;
  const assigned = saved.settings.terminals;
  const conflict = saved.revision !== data.moniepoint.revision;
  const duplicate = terminals.some(
    (t, i) =>
      t.terminal.trim() &&
      terminals.some((v, j) => j < i && v.terminal.trim() === t.terminal.trim()),
  );
  const needsDevice = mode !== 'off' && !terminals.length;
  const history = data.activity.filter((a) => a.action.endsWith('.moniepoint'));
  const update = (i: number, patch: Partial<Matching['terminals'][number]>) =>
    change({ mode, terminals: terminals.map((t, j) => (i === j ? { ...t, ...patch } : t)) });
  const records = data.recent.filter(
    (r) =>
      (filter === 'all' || (filter === 'test') === r.simulation) &&
      [r.terminal, r.channel, r.suffix, r.order_number, r.state, r.payment_status, r.method]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const showRecords = (type: string) => {
    choose(type);
    find('');
    jump('terminal-records');
  };
  return (
    <div className="collections-page mp-page">
      <WorkspaceHeader
        area="Payments & reconciliation"
        title="Moniepoint"
        description="Assign POS terminals to outlets and check payment references."
        enabled={saved.settings.mode === 'manual'}
        status={'Saved · ' + modes.find(([id]) => id === saved.settings.mode)?.[1]}
        refresh={refresh}
        fetching={fetching || busy || draft}
      >
        <button type="button" className="apply" onClick={() => jump('terminal-setup')}>
          <SlidersHorizontal size={16} />
          Manage terminals
        </button>
      </WorkspaceHeader>
      <div className="collection-stats">
        <Metric
          icon={CreditCard}
          name="Terminals"
          value={assigned.length}
          hint="Saved assignments"
          open={() => jump('terminal-setup')}
        />
        <Metric
          icon={MapPin}
          name="Outlets"
          value={new Set(assigned.map((t) => t.outlet)).size}
          hint="With a terminal"
          open={() => jump('terminal-setup')}
        />
        <Metric
          icon={ReceiptText}
          name="Manual slips"
          value={data.recent.filter((r) => !r.simulation).length}
          hint="In recent records"
          open={() => showRecords('manual')}
        />
        <Metric
          icon={FlaskConical}
          name="Test entries"
          value={data.recent.filter((r) => r.simulation).length}
          hint="Excluded from payments"
          open={() => showRecords('test')}
        />
      </div>
      <PaymentLinks current="payments/moniepoint" navigate={navigate} />
      <TerminalReview key={path} path={path} />
      <form
        className="mp-editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            draft &&
            !busy &&
            !conflict &&
            !needsDevice &&
            !duplicate &&
            reason.trim().length >= 5
          )
            save(reason);
        }}
      >
        <fieldset disabled={busy}>
          <section>
            <PanelTitle icon={SlidersHorizontal}>Matching mode</PanelTitle>
            <nav className="ps-modes" aria-label="Matching mode">
              {modes.map(([id, title, Icon, hint]) => (
                <button
                  key={id}
                  type="button"
                  aria-label={title}
                  aria-pressed={mode === id}
                  onClick={() => {
                    if (mode !== id) change({ mode: id, terminals });
                  }}
                >
                  <Icon size={20} />
                  <span>
                    {title}
                    <small>{hint}</small>
                  </span>
                </button>
              ))}
            </nav>
            <p className="ps-note">
              <Info size={16} />
              Moniepoint has no live bank connection here. Cashiers must verify the credit
              independently before recording a payment.
            </p>
          </section>
          <section id="terminal-setup">
            <header>
              <PanelTitle icon={CreditCard}>Terminal assignments</PanelTitle>
              <button
                className="apply"
                type="button"
                disabled={terminals.length >= 150}
                onClick={() => {
                  change({
                    mode,
                    terminals: [...terminals, { outlet: '', label: '', terminal: '' }],
                  });
                  requestAnimationFrame(() =>
                    document.getElementById('mp-outlet-' + terminals.length)?.focus(),
                  );
                }}
              >
                <Plus size={16} />
                Add terminal
              </button>
            </header>
            <p>
              Use the terminal ID printed on the slip. Keep passwords, account numbers and API keys
              out of these fields.
            </p>
            {!terminals.length && (
              <Empty icon={CreditCard} title="No terminals assigned">
                Add a terminal and select its outlet to begin.
              </Empty>
            )}
            {terminals.map((t, i) => (
              <div className="mp-terminal" key={i}>
                <label>
                  Outlet
                  <select
                    aria-label="Outlet"
                    id={'mp-outlet-' + i}
                    required
                    value={t.outlet}
                    onChange={(e) => update(i, { outlet: e.target.value })}
                  >
                    <option value="">Choose outlet</option>
                    {data.outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {!o.open ? ' · paused' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Terminal name
                  <input
                    required
                    minLength={2}
                    maxLength={45}
                    value={t.label}
                    placeholder="e.g. Bar counter"
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                </label>
                <label>
                  Terminal ID
                  <input
                    required
                    pattern="[A-Za-z0-9_\-]{3,48}"
                    title="3–48 letters, numbers, underscore or dash"
                    placeholder="ID on slip"
                    value={t.terminal}
                    onChange={(e) => update(i, { terminal: e.target.value.toUpperCase() })}
                  />
                </label>
                <button
                  type="button"
                  className="mp-remove"
                  onClick={() => change({ mode, terminals: terminals.filter((_, j) => i !== j) })}
                >
                  <Trash2 size={15} />
                  Remove
                </button>
              </div>
            ))}
            {duplicate && <p role="alert">Each terminal ID must be unique.</p>}
            {needsDevice && <p role="alert">Assign at least one terminal to use this mode.</p>}
            {conflict && (
              <p role="alert">Settings changed elsewhere. Discard and review before saving.</p>
            )}
            {draft && (
              <div className="ps-draft">
                <strong>Unsaved changes</strong>
                <label>
                  Reason for change
                  <input
                    required
                    placeholder="At least five characters"
                    minLength={5}
                    maxLength={200}
                    value={reason}
                    onChange={(e) => explain(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    explain('');
                    discard();
                  }}
                >
                  Discard
                </button>
                <button
                  className="apply"
                  disabled={reason.trim().length < 5 || conflict || duplicate || needsDevice}
                >
                  <Save size={16} />
                  Save settings
                </button>
              </div>
            )}
          </section>
        </fieldset>
      </form>
      {!draft && mode === 'simulation' && (
        <section>
          <PanelTitle icon={FlaskConical}>Test reference matching</PanelTitle>
          <p>
            Leave the test bill blank to create a sample. Repeat the same details with a test bill
            to match it. Use test data only.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              simulate({
                terminal: d.get('terminal'),
                reference: d.get('reference'),
                amount: Math.round(Number(d.get('amount')) * 100),
                channel: d.get('channel'),
                order: d.get('order') || undefined,
              });
            }}
          >
            <fieldset className="mp-test" disabled={busy}>
              <label>
                Test terminal
                <select name="terminal" required>
                  {terminals.map((t) => (
                    <option key={t.terminal} value={t.terminal}>
                      {t.label} · {t.terminal}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Test channel
                <select name="channel">
                  <option value="transfer">POS transfer</option>
                  <option value="card">Card</option>
                </select>
              </label>
              <label>
                Sample reference
                <input
                  name="reference"
                  required
                  minLength={4}
                  maxLength={80}
                  placeholder="Test reference"
                />
              </label>
              <label>
                Amount (₦)
                <input
                  type="number"
                  name="amount"
                  required
                  min=".01"
                  step=".01"
                  placeholder="0.00"
                />
              </label>
              <label>
                Test bill (optional)
                <input name="order" minLength={2} maxLength={60} />
              </label>
              <button className="apply">
                <Beaker size={16} />
                Run simulation
              </button>
            </fieldset>
          </form>
        </section>
      )}
      {(notice || error) && <p role={error ? 'alert' : 'status'}>{error || notice}</p>}
      <section id="terminal-records">
        <header>
          <PanelTitle icon={ReceiptText}>Latest terminal records</PanelTitle>
          <small>Latest 50 · Lagos time</small>
        </header>
        <div className="mp-filters">
          <label className="ps-search">
            <Search size={16} />
            <input
              aria-label="Search terminal records"
              placeholder="Terminal, order or reference suffix"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <nav aria-label="Record type">
            {[
              ['all', 'All records'],
              ['manual', 'Manual'],
              ['test', 'Simulation'],
            ].map(([key, title]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => choose(key)}>
                {title}
              </button>
            ))}
          </nav>
        </div>
        {!records.length ? (
          <Empty
            title={data.recent.length ? 'No matching records' : 'No terminal records yet'}
            icon={ReceiptText}
          >
            Manual slips and simulations appear here with their reference suffix.
          </Empty>
        ) : (
          <div className="ps-table" tabIndex={0} role="region" aria-label="Terminal records">
            <table>
              <thead>
                <tr>
                  {recordColumns.map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td data-label={recordColumns[0]}>{time(r.created)}</td>
                    <td data-label={recordColumns[1]}>{r.terminal}</td>
                    <td data-label={recordColumns[2]}>{r.channel}</td>
                    <td data-label={recordColumns[3]}>…{r.suffix}</td>
                    <td data-label={recordColumns[4]}>
                      <strong>{amount.format(r.amount / 100)}</strong>
                    </td>
                    <td data-label={recordColumns[5]}>{r.order_number ?? '—'}</td>
                    <td data-label={recordColumns[6]}>
                      <span className="ps-state" data-active={!r.simulation}>
                        {r.simulation ? 'Test · ' : ''}
                        {r.state}
                      </span>
                    </td>
                    <td data-label={recordColumns[7]}>
                      {r.payment_status ?? '—'} {r.method}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section>
        <PanelTitle icon={History}>Recent changes</PanelTitle>
        {history.length ? (
          history.map((a, i) => (
            <div className="mp-event" key={i}>
              <small>{time(a.createdAt)} · Lagos</small>
              {a.reason}
            </div>
          ))
        ) : (
          <Empty title="No recent changes" />
        )}
      </section>
    </div>
  );
}
