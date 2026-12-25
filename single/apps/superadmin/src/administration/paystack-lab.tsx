import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ShieldCheck,
  LockKeyhole,
  FlaskConical,
  Archive,
  KeyRound,
  Webhook,
  History,
  RotateCcw,
  Landmark,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { PanelTitle, WorkspaceHeader, type Navigate } from './paystack-workspace.js';
import { adminPages, type OwnerSection } from './navigation-data.js';
import './paystack-lab.css';

const sections = [
  'paystack-lab/compliance',
  'paystack-lab/sandbox',
  'paystack-lab/transfers',
  'paystack-lab/inventory',
] as const;
const labels = {
  business: 'Business verification is complete',
  naming: 'Paystack confirmed the beneficiary format',
  reuse: 'Paystack confirmed the proposed account reuse',
  reconciliation: 'Finance reviewed test results and late payments',
};
type Settings = {
  checks: Record<string, boolean>;
  released: boolean;
  revision: number;
  evidence: string;
  configured: boolean;
  test_revision: number;
  last_callback: string | null;
  synced: string | null;
};
type Entry = {
  id: string;
  beneficiary: string;
  last_four: string;
  bank: string;
  confirmed_at: string | null;
  retirement: string | null;
  replacement: string | null;
  state: string;
  status: string | null;
  eligible: boolean;
  available: string | null;
};
type Snapshot = {
  settings: Settings;
  live: boolean;
  inventory: Entry[];
  accounts: {
    id: string;
    name: string;
    number: string;
    created: string;
    expected: number;
    state: string;
  }[];
  events: {
    source: string;
    scenario: string;
    updated: string;
    ref: string;
    expected: number;
    amount: number;
    deliveries: number;
    result: string;
    replayable: boolean;
  }[];
  activity: { actor: string; action: string; subject: string; at: string }[];
};
type Send = (data: object) => Promise<boolean>;
const when = (s: string | null) =>
  s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not yet';
const money = (n: number) => '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const data = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};
function Amount() {
  return (
    <label>
      Expected transfer (₦)
      <input
        name="amount"
        type="number"
        step="0.01"
        min="1"
        max="10000000"
        defaultValue="15000"
        required
      />
    </label>
  );
}

export function PaystackLab({
  propertyId,
  section,
  navigate,
}: {
  propertyId: string;
  section: OwnerSection;
  navigate: Navigate;
}) {
  const path = '/api/v1/admin/properties/' + propertyId + '/paystack-lab';
  const q = useQuery({
    queryKey: ['paystack-lab', propertyId],
    staleTime: 0,
    refetchInterval: section === sections[1] || section === sections[2] ? 10000 : false,
    queryFn: () => ownerApi<Snapshot>(path),
  });
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, fail] = useState(false);
  const send: Send = async (body) => {
    if (busy) return false;
    setBusy(true);
    setMessage('');
    fail(false);
    try {
      const result = await ownerApi<{ message: string }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setMessage(result.message);
      return true;
    } catch (e) {
      fail(true);
      setMessage(e instanceof Error ? e.message : 'Action failed. Refresh before retrying.');
      return false;
    } finally {
      await q.refetch();
      setBusy(false);
    }
  };
  const d = q.data;
  if (!d)
    return (
      <div role="status">
        {q.isError ? 'Cannot load Paystack controls.' : 'Loading Paystack controls…'}
        <button onClick={() => q.refetch()}>Retry</button>
      </div>
    );
  const g = d.settings;
  return (
    <div className="collections-page ps-lab">
      <WorkspaceHeader
        area="Paystack · Testing & compliance"
        title={adminPages[section as keyof typeof adminPages]}
        status={g.released ? 'Hold lifted' : 'Live on hold'}
        enabled={g.released}
        refresh={() => q.refetch()}
        fetching={q.isFetching}
        description={
          g.released
            ? 'Live actions follow your collection settings.'
            : 'New Paystack payments and account generation are blocked. Existing accounts may still receive transfers.'
        }
      >
        <button onClick={() => navigate('paystack/settings')}>
          Collection settings <ArrowRight size={16} />
        </button>
      </WorkspaceHeader>
      <nav aria-label="Testing and compliance">
        {sections.map((s, i) => {
          const Icon = [ShieldCheck, KeyRound, FlaskConical, Archive][i]!;
          return (
            <button key={s} aria-pressed={section === s} onClick={() => navigate(s)}>
              <Icon size={16} />
              {adminPages[s]}
            </button>
          );
        })}
      </nav>
      {(message || busy) && (
        <div role={error ? 'alert' : 'status'}>{message || 'Confirming action…'}</div>
      )}
      <fieldset className="lab-body" disabled={busy || q.isError}>
        {section === sections[0] && (
          <>
            <Checklist key={g.revision} g={g} send={send} d={d} navigate={navigate} />
            <section>
              <PanelTitle icon={History}>Recent activity</PanelTitle>
              {!d.activity.length ? (
                <p>Changes, test runs and approvals will appear here.</p>
              ) : (
                <div className="lab-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Operator</th>
                        <th>Action</th>
                        <th>Record</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.activity.map((a, i) => (
                        <tr key={i}>
                          <td>{when(a.at)}</td>
                          <td>{a.actor ?? 'System'}</td>
                          <td>{a.action.slice(9).replaceAll('.', ' · ').replaceAll('_', ' ')}</td>
                          <td>{a.subject === propertyId ? 'Property' : a.subject}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
        {section === sections[1] && (
          <Sandbox
            key={g.test_revision}
            d={d}
            send={send}
            propertyId={propertyId}
            navigate={navigate}
          />
        )}
        {section === sections[2] && <Transfers d={d} send={send} />}
        {section === sections[3] && <Inventory d={d} send={send} navigate={navigate} />}
      </fieldset>
      {q.isError && (
        <div role="alert">Refresh failed. Controls are paused until the connection recovers.</div>
      )}
    </div>
  );
}

function Checklist({
  g,
  send,
  d,
  navigate,
}: {
  g: Settings;
  send: Send;
  d: Snapshot;
  navigate: Navigate;
}) {
  const [checks, set] = useState(g.checks),
    [evidence, edit] = useState(g.evidence),
    [confirmation, type] = useState('');
  const total = Object.keys(labels).filter((k) => checks[k]).length;
  const act = (command: string) =>
    send({
      type: 'gate',
      revision: g.revision,
      command,
      checks: Object.fromEntries(Object.keys(labels).map((k) => [k, !!checks[k]])),
      evidence,
      confirmation,
    });
  return (
    <div className="lab-columns">
      <section>
        <header>
          <PanelTitle icon={ShieldCheck}>Approval record</PanelTitle>
          <strong>{total} of 4 complete</strong>
        </header>
        <progress max={4} value={total} aria-label="Approval progress" />
        <p>Mark each check only after confirmation. Saving this record leaves the hold in place.</p>
        {Object.entries(labels).map(([k, text]) => (
          <label className="lab-check" key={k}>
            <input
              type="checkbox"
              checked={!!checks[k]}
              disabled={g.released}
              onChange={(e) => set({ ...checks, [k]: e.target.checked })}
            />
            {text}
          </label>
        ))}
        <label>
          Approval reference or review notes
          <textarea
            rows={3}
            maxLength={300}
            value={evidence}
            disabled={g.released}
            onChange={(e) => edit(e.target.value)}
            placeholder="Ticket or case ID. Exclude credentials and personal IDs."
          />
        </label>
        {!g.released && (
          <button className="apply" onClick={() => act('save')}>
            Save checklist
          </button>
        )}
      </section>
      <div className="lab-stack">
        <section>
          <PanelTitle icon={LockKeyhole}>Live controls</PanelTitle>
          {g.released ? (
            <>
              <p>
                Apply the hold to stop new collections, account generation and automatic expansion.
              </p>
              <button className="lab-danger" onClick={() => act('hold')}>
                Apply hold now
              </button>
            </>
          ) : (
            <>
              <p>
                Release allows live provisioning and hosted checkout where configured. Direct
                collections still require activation.
              </p>
              <label>
                Type RELEASE after approval
                <input
                  autoComplete="off"
                  value={confirmation}
                  onChange={(e) => type(e.target.value)}
                  disabled={total !== 4 || evidence.trim().length < 8}
                />
              </label>
              <button
                className="lab-danger"
                disabled={total !== 4 || evidence.trim().length < 8 || confirmation !== 'RELEASE'}
                onClick={() => act('release')}
              >
                Release compliance hold
              </button>
            </>
          )}
        </section>
        <section>
          <PanelTitle icon={KeyRound}>Connections</PanelTitle>
          <button onClick={() => navigate('payments/providers')}>
            Live key · {d.live ? 'Configured' : 'Set up'} <ArrowRight size={15} />
          </button>
          <button onClick={() => navigate(sections[1])}>
            Test key · {g.configured ? 'Configured' : 'Set up'} <ArrowRight size={15} />
          </button>
          <p>Last signed test webhook · {when(g.last_callback)}</p>
          <p>Last inventory sync · {when(g.synced)}</p>
        </section>
      </div>
    </div>
  );
}

function Sandbox({
  d,
  send,
  propertyId,
  navigate,
}: {
  d: Snapshot;
  send: Send;
  propertyId: string;
  navigate: Navigate;
}) {
  const g = d.settings;
  const url = location.origin + '/api/v1/payments/paystack-test/' + propertyId + '/webhook';
  return (
    <>
      <div className="lab-columns">
        <section>
          <PanelTitle icon={KeyRound}>Paystack test credentials</PanelTitle>
          <p>
            Use a test secret only. Replacing it starts a new test pool and keeps earlier event
            history.
          </p>
          <form
            onSubmit={(e) => {
              const b = data(e);
              void send({ type: 'testKeys', revision: g.test_revision, ...b });
            }}
          >
            <label>
              Test secret key
              <input
                type="password"
                name="secretKey"
                autoComplete="new-password"
                required
                pattern="sk_test_[A-Za-z0-9_\-]{12,150}"
                placeholder={g.configured ? '•••••••••••• saved' : 'sk_test_…'}
              />
            </label>
            <label>
              Test webhook secret · optional
              <input
                type="password"
                name="webhookSecret"
                autoComplete="new-password"
                maxLength={250}
                placeholder="Leave empty for legacy signatures"
              />
            </label>
            <button className="apply">
              {g.configured ? 'Replace test credentials' : 'Save test credentials'}
            </button>
            {g.configured && (
              <button
                type="button"
                onClick={() =>
                  confirm('Disconnect the test pool and remove the test credentials?') &&
                  send({ type: 'removeKeys', revision: g.test_revision })
                }
              >
                Disconnect
              </button>
            )}
          </form>
        </section>
        <section>
          <PanelTitle icon={Webhook}>Test webhook</PanelTitle>
          <p>
            Set this URL in the Paystack test dashboard. Send a test event, then refresh to verify
            delivery.
          </p>
          <code>{url}</code>
          <button disabled={!g.configured} onClick={() => send({ type: 'testConnection' })}>
            Check test connection
          </button>
          <button onClick={() => navigator.clipboard.writeText(url)}>Copy test URL</button>
          <p>Last signed delivery · {when(g.last_callback)}</p>
          <button onClick={() => navigate(sections[2])}>
            View test transfers <ArrowRight size={16} />
          </button>
        </section>
      </div>
      <section>
        <PanelTitle icon={Landmark}>Test Bank pool</PanelTitle>
        <p>
          Create up to five accounts per batch. Use Paystack’s demo bank within 30 minutes to check
          the expected amount. Never send real money to test accounts.
        </p>
        <form
          onSubmit={(e) => {
            const b = data(e);
            void send({
              type: 'testPool',
              request: crypto.randomUUID(),
              amount: Math.round(Number(b.amount) * 100),
              count: Number(b.count),
            });
          }}
        >
          <Amount />
          <label>
            Accounts
            <input type="number" name="count" defaultValue="1" min="1" max="5" required />
          </label>
          <button className="apply" disabled={!g.configured}>
            Create test accounts
          </button>
        </form>
        {!d.accounts.length ? (
          <p>No accounts for this test key. The simulator works without a key.</p>
        ) : (
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  <th>Created</th>
                  <th>Test Bank</th>
                  <th>Beneficiary</th>
                  <th>Expected</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.accounts.map((a) => (
                  <tr key={a.id}>
                    <td>{when(a.created)}</td>
                    <td>{a.number ?? '—'}</td>
                    <td>{a.name ?? a.id}</td>
                    <td>{money(a.expected)}</td>
                    <td>{a.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
function Transfers({ d, send }: { d: Snapshot; send: Send }) {
  return (
    <>
      <section>
        <PanelTitle icon={FlaskConical}>Simulate a transfer</PanelTitle>
        <p>
          Runs locally with signed sample events. No Paystack call, charge, order or ledger entry.
          Replay a transfer to test duplicate handling.
        </p>
        <form
          onSubmit={(e) => {
            const b = data(e);
            void send({
              type: 'simulate',
              amount: Math.round(Number(b.amount) * 100),
              scenario: b.scenario,
            });
          }}
        >
          <Amount />
          <label>
            Scenario
            <select name="scenario">
              <option value="all">All five scenarios</option>
              <option value="exact">Exact amount</option>
              <option value="short">Short by ₦0.01</option>
              <option value="excess">25% above expected</option>
              <option value="late">One hour late</option>
              <option value="duplicate">Duplicate delivery</option>
            </select>
          </label>
          <button className="apply">Run simulation</button>
        </form>
      </section>
      <section>
        <PanelTitle icon={History}>Test transfers</PanelTitle>
        {d.settings.configured && (
          <form
            onSubmit={(e) => {
              const b = data(e);
              void send({ type: 'verifyTest', ref: b.ref });
            }}
          >
            <label>
              Missed Test Bank transfer
              <input name="ref" placeholder="Paystack test reference" maxLength={200} required />
            </label>
            <button>Verify test transfer</button>
          </form>
        )}
        {!d.events.length ? (
          <p>No test events yet. Run all five scenarios or make a Test Bank transfer.</p>
        ) : (
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  <th>Source / time</th>
                  <th>Scenario / reference</th>
                  <th>Expected</th>
                  <th>Received</th>
                  <th>Result</th>
                  <th>Deliveries</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {d.events.map((r) => (
                  <tr key={r.source + r.ref}>
                    <td>
                      {r.source}
                      <small>{when(r.updated)}</small>
                    </td>
                    <td>
                      {r.scenario}
                      <small>{r.ref}</small>
                    </td>
                    <td>{money(r.expected)}</td>
                    <td>{money(r.amount)}</td>
                    <td>
                      {r.result}
                      {r.deliveries > 1 && <small>Duplicate ignored</small>}
                    </td>
                    <td>{r.deliveries}</td>
                    <td>
                      <button
                        disabled={!r.replayable}
                        onClick={() => send({ type: 'replay', source: r.source, ref: r.ref })}
                      >
                        <RotateCcw size={15} /> Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
function Inventory({ d, send, navigate }: { d: Snapshot; send: Send; navigate: Navigate }) {
  const [chosen, select] = useState<string[]>([]),
    [focus, set] = useState(''),
    [filter, find] = useState('');
  const a = d.inventory.find((x) => x.id === focus);
  const retire = d.inventory.filter((x) => chosen.includes(x.id));
  return (
    <>
      <section>
        <header>
          <PanelTitle icon={Archive}>Live account inventory</PanelTitle>
          <button disabled={!d.live} className="apply" onClick={() => send({ type: 'sync' })}>
            <RefreshCw size={15} /> Sync inventory
          </button>
        </header>
        <p>
          Last sync · {when(d.settings.synced)}. Sync suspends missing, changed or unverified pool
          accounts. It never activates accounts.
        </p>
        <nav>
          <button onClick={() => navigate('paystack/inventory')}>Import verified accounts</button>
          <button onClick={() => navigate('paystack/pool')}>Manage suspensions</button>
          <button onClick={() => navigate('paystack/generation')}>Generation settings</button>
        </nav>
        {!d.inventory.length ? (
          <p>Sync to compare provider accounts with the hotel’s pool.</p>
        ) : (
          <>
            <label>
              Find an account
              <input
                type="search"
                value={filter}
                onChange={(e) => find(e.target.value)}
                placeholder="Name, bank, last four, provider ID or status"
              />
            </label>
            <div className="lab-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Retire</th>
                    <th>Provider ID</th>
                    <th>Account</th>
                    <th>Comparison</th>
                    <th>Local status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {d.inventory
                    .filter((x) =>
                      [x.bank, x.id, x.last_four, x.state, x.status, x.beneficiary]
                        .join(' ')
                        .toLowerCase()
                        .includes(filter.trim().toLowerCase()),
                    )
                    .map((x) => (
                      <tr key={x.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={'Retire ' + x.id}
                            disabled={
                              !!x.retirement ||
                              x.status !== 'suspended' ||
                              !x.eligible ||
                              !x.confirmed_at ||
                              x.state !== 'Verified' ||
                              (chosen.length >= 10 && !chosen.includes(x.id))
                            }
                            checked={chosen.includes(x.id)}
                            onChange={(e) =>
                              select(
                                e.target.checked
                                  ? [...chosen, x.id]
                                  : chosen.filter((id) => id !== x.id),
                              )
                            }
                          />
                        </td>
                        <td>{x.id}</td>
                        <td>
                          {x.beneficiary}
                          <small>
                            {x.bank} · •••• {x.last_four}
                          </small>
                        </td>
                        <td>
                          {x.state}
                          {x.confirmed_at && <small>Name checked · {when(x.confirmed_at)}</small>}
                        </td>
                        <td>
                          {x.status ?? 'Outside pool'}
                          {x.replacement && <small>Replaced by {x.replacement}</small>}
                        </td>
                        <td>
                          <button
                            aria-pressed={x.id === focus}
                            onClick={() => set(focus === x.id ? '' : x.id)}
                          >
                            Review
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      {a && (
        <section key={a.id}>
          <PanelTitle icon={ShieldCheck}>
            Review {a.bank} · •••• {a.last_four}
          </PanelTitle>
          <strong>{a.beneficiary}</strong>
          {a.retirement === 'retired' && !a.replacement ? (
            <form
              onSubmit={(e) => {
                const b = data(e);
                void send({ type: 'replace', id: a.id, ...b });
              }}
            >
              <label>
                Replacement account
                <select name="replacement" required defaultValue="">
                  <option value="">Select a verified account</option>
                  {d.inventory
                    .filter(
                      (x) =>
                        x.status === 'active' &&
                        x.state === 'Verified' &&
                        !d.inventory.some((y) => y.replacement === x.id),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.bank} · {x.last_four} · {x.beneficiary}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Reason
                <input name="note" required minLength={8} maxLength={300} />
              </label>
              <button>Link replacement</button>
            </form>
          ) : a.retirement ? (
            <p>
              {a.replacement
                ? 'Replaced by ' + a.replacement
                : 'Keep frozen until Paystack confirms deactivation. Sync after verification.'}
            </p>
          ) : a.eligible && a.state !== 'Missing at provider' ? (
            <>
              <p>
                Use your bank’s beneficiary lookup independently. Confirm hotel ownership, then
                enter the returned name. QR Admin compares it with a fresh Paystack lookup.
              </p>
              <form
                onSubmit={(e) => {
                  const b = data(e);
                  void send({ type: 'confirmName', id: a.id, ...b });
                }}
              >
                <label>
                  Name returned by bank
                  <input name="name" required maxLength={250} />
                </label>
                <label>
                  Verification note
                  <input
                    name="note"
                    minLength={8}
                    maxLength={300}
                    required
                    placeholder="Bank and lookup date"
                  />
                </label>
                <button>Verify name</button>
              </form>
              {a.status === 'suspended' && <p>Cooldown ends · {when(a.available)}</p>}
            </>
          ) : (
            <p>Check this account in Paystack before continuing.</p>
          )}
        </section>
      )}
      <section>
        <PanelTitle icon={LockKeyhole}>Retire accounts</PanelTitle>
        <p>
          Verify, import and suspend each account. Wait for cooldown and clear open instructions,
          split bindings and unresolved credits. Select up to 10 accounts. Retirement requests live
          deactivation at Paystack and preserves historical payments.
        </p>
        {!!retire.length && (
          <>
            <div className="ps-callout">
              {retire.map((x) => (
                <strong key={x.id}>
                  {x.id} · {x.bank} •••• {x.last_four}
                </strong>
              ))}
            </div>
            <form
              key={chosen.join('-')}
              onSubmit={async (e) => {
                const b = data(e);
                if (await send({ type: 'retire', ids: chosen, ...b })) select([]);
              }}
            >
              <label>
                Reason
                <input name="note" required minLength={8} maxLength={300} />
              </label>
              <label>
                Type RETIRE to confirm
                <input name="confirmation" required pattern="RETIRE" autoComplete="off" />
              </label>
              <button className="lab-danger">Deactivate {chosen.length} at Paystack</button>
            </form>
          </>
        )}
      </section>
    </>
  );
}
