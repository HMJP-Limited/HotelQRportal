import { createFileRoute } from '@tanstack/react-router';
import { useState, useEffect } from 'react';
import { api } from '../lib/api.js';
import { requireStaff } from '../lib/store-pages.js';
import { currentUser } from '../lib/auth.js';
import '../features/stocktaking.css';
export const Route = createFileRoute('/business-approvals')({
  beforeLoad: requireStaff,
  component: Approvals,
});
type Rule = {
  module: string;
  operation: string;
  steps: string[];
  mode: string;
  minimum: number;
  delegate?: string;
  cover?: string;
  until?: string;
};
type Ticket = {
  id: string;
  own: boolean;
  name: string;
  operation: string;
  module: string;
  state: string;
  submitted: string;
  expires: string;
  revision: number;
  steps: string[];
  details: Record<string, string>;
  policy: Rule;
  decisions: { name: string; choice: string; step: string; recorded: string; reason: string }[];
};
type Board = {
  exec: boolean;
  staff: { name: string; id: string; role: string }[];
  modules: string[];
  revision: number;
  rules: Rule[];
  tickets: Ticket[];
  history: { revision: number; author: string; reason: string; recorded: string; rules: Rule[] }[];
};
const time = (v: string) =>
  new Date(v).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' }) + ' WAT';
function Approvals() {
  const hotels = [...new Set(currentUser()!.roles.map((r) => r.propertyId))];
  const [id, set] = useState(new URLSearchParams(location.search).get('hotel') || hotels[0]);
  return (
    <main className="count-centre">
      {hotels.length > 1 && (
        <label>
          Hotel
          <select value={id} onChange={(e) => set(e.target.value)}>
            {hotels.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        </label>
      )}
      {hotels.includes(id) && <Inbox key={id} p={id} />}
    </main>
  );
}
function Inbox({ p }: { p: string }) {
  const url = '/api/v1/staff/business-approvals/' + p;
  const [data, set] = useState<Board>(),
    [msg, say] = useState(''),
    [busy, wait] = useState(false),
    [section, tab] = useState('Pending'),
    [mode, choose] = useState('Sequential'),
    [process, select] = useState('Expenses'),
    [filter, find] = useState('');
  const load = () =>
    api<Board>(url)
      .then(set)
      .catch((e) => say(e.message));
  useEffect(() => {
    load();
  }, [p]);
  if (!data) return <p role="status">{msg || 'Loading approval settings…'}</p>;
  const d = data,
    people = [...new Map(d.staff.map((i) => [i.id, i])).values()],
    roles = [...new Set(d.staff.map((s) => s.role))];
  const name = (s: string) => people.find((x) => x.id === s)?.name || s.replaceAll('_', ' ');
  const candidates = [...roles, ...people.map((m) => m.id)];
  const authorizations = ['Self', 'None', 'Executive'].includes(mode);
  const apply = async (path: string, body: object) => {
    const reason = prompt('Provide a reason for the audit log. The change applies when saved.');
    if (!reason || reason.trim().length < 6) {
      say('Enter at least six characters to proceed.');
      return;
    }
    wait(true);
    try {
      await api(url + '/' + path, { method: 'POST', body: JSON.stringify({ ...body, reason }) });
      say('Recorded successfully.');
      await load();
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  };
  const save = (rules: Rule[]) => apply('policy', { revision: d.revision, rules });
  const visible = d.tickets.filter(
    (t) =>
      (section === 'Pending' ? t.state === 'Pending' : section === 'My requests' ? t.own : true) &&
      [t.module, t.name, t.operation, t.id].join(' ').toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <>
      <header>
        <div>
          <small>HOTELQR / OPERATIONS</small>
          <h1>Business approvals</h1>
        </div>
        <nav>
          <a href="/">Workspace</a>
          {d.exec && <a href="/stocktaking">Inventory & order rules</a>}
        </nav>
      </header>
      <nav>
        {[
          'Pending',
          'My requests',
          'Decisions',
          ...(d.exec ? ['Settings', 'Rule history'] : []),
        ].map((k) => (
          <button key={k} className={section === k ? 'chosen' : ''} onClick={() => tab(k)}>
            {k}
          </button>
        ))}
        <button onClick={() => load()}>Refresh</button>
      </nav>
      {msg && (
        <p className="flash" role="status" onClick={() => say('')}>
          {msg} ×
        </p>
      )}
      <fieldset disabled={busy}>
        {section === 'Settings' && d.exec ? (
          <section>
            <h2>Hotel approval structure · v{d.revision}</h2>
            <p>
              Rules govern staff requests across hotel modules. Existing permissions, payment
              evidence and operational checks still apply. Requests keep the rules in effect at
              submission. Directors and Super Admins can act directly with fresh MFA.
            </p>
            {d.rules.length === 0 && <p>All modules are using their original controls.</p>}
            {d.rules.map((r, i) => (
              <p key={i}>
                <b>
                  {r.module} · {r.operation || 'All operations'}
                </b>{' '}
                · {r.mode} {r.mode === 'Minimum' && r.minimum} {r.steps.map(name).join(' → ')}{' '}
                {r.delegate &&
                  ' · ' +
                    name(r.delegate) +
                    ' covers ' +
                    name(r.cover!) +
                    ' through ' +
                    r.until}{' '}
                <button onClick={() => save(d.rules.filter((o) => o !== r))}>
                  Restore original controls
                </button>
              </p>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget),
                  read = (s: string) => String(form.get(s) || '').trim();
                const steps = authorizations ? [] : form.getAll('step').map(String).filter(Boolean);
                const r: Rule = {
                  module: process,
                  mode,
                  steps,
                  operation: read('operation'),
                  minimum: mode === 'Minimum' ? +read('minimum') : 1,
                  delegate: read('delegate') || undefined,
                  cover: steps[+read('cover') - 1],
                  until: read('until') || undefined,
                };
                if (
                  confirm(
                    'Set ' +
                      process +
                      ' / ' +
                      (r.operation || 'all operations') +
                      ' to ' +
                      mode +
                      '?',
                  )
                )
                  save([
                    ...d.rules.filter((s) => s.module !== process || s.operation !== r.operation),
                    r,
                  ]);
              }}
            >
              <label>
                Module
                <select value={process} onChange={(e) => select(e.target.value)}>
                  {d.modules.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label>
                Operation · optional
                <input name="operation" placeholder="Exact action from request" maxLength={80} />
              </label>
              <label>
                Approval mode
                <select value={mode} onChange={(e) => choose(e.target.value)}>
                  {[
                    'Sequential',
                    'Parallel',
                    'Single',
                    'Any',
                    'Minimum',
                    'Executive',
                    'Self',
                    'None',
                  ].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              {mode === 'Minimum' && (
                <label>
                  Required votes
                  <input type="number" required min={1} max={8} name="minimum" defaultValue={2} />
                </label>
              )}
              {!authorizations && (
                <>
                  <div className="grid wide">
                    {Array.from({ length: mode === 'Single' ? 1 : 8 }, (_, i) => (
                      <label key={i}>
                        Reviewer {i + 1}
                        <select name="step">
                          <option value="">Unused</option>
                          {candidates.map((s) => (
                            <option key={s} value={s}>
                              {roles.includes(s) ? 'Role · ' : 'Staff · '}
                              {name(s)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <label>
                    Delegate
                    <select name="delegate">
                      <option value="">No delegation</option>
                      {people.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Cover step
                    <input type="number" name="cover" min={1} max={8} />
                  </label>
                  <label>
                    Through
                    <input type="date" name="until" />
                  </label>
                </>
              )}
              <button>Save rule with MFA</button>
            </form>
            <p>
              Use two sequential steps for dual approval. Parallel requires all reviewers. Any
              requires one. Self and None skip the additional review and permit same-person
              completion in supported workflows. Removing a rule restores the original checks.
            </p>
            <h3>Executive workspace</h3>
            <nav>
              {Object.entries({
                'hotel-operations': 'Operations',
                'management/hotel-controls': 'Hotel controls',
                people: 'People & payroll',
                reception: 'Reception',
                finance: 'Finance',
                'management/stock-purchasing': 'Purchasing',
                'management/catalogue/sku': 'Catalogue',
                'management/inventory': 'Stores',
                'all-orders': 'Orders',
                reports: 'Reports',
                promotions: 'Promotions',
                approvals: 'Team approvals',
              }).map(([path, label]) => (
                <a key={path} href={'/' + path + '?propertyId=' + p}>
                  {label}
                </a>
              ))}
            </nav>
          </section>
        ) : section === 'Rule history' && d.exec ? (
          <section>
            {d.history.map((h) => (
              <details key={h.revision}>
                <summary>
                  v{h.revision} · {name(h.author)} · {time(h.recorded)} · {h.reason}
                </summary>
                {h.rules.map((r, i) => (
                  <p key={i}>
                    {r.module} · {r.operation} · {r.mode} · {r.steps.map(name).join(' → ')}
                  </p>
                ))}
                <button onClick={() => save(h.rules)}>Restore as new revision</button>
              </details>
            ))}
          </section>
        ) : (
          <>
            <section>
              <p>
                Approval authorizes one matching submission within 24 hours. Verify the source
                record before signing. The requester must complete the action in the original
                workspace.
              </p>
              <input
                aria-label="Filter requests"
                placeholder="Search module, name or ID"
                value={filter}
                onChange={(e) => find(e.target.value)}
              />
              {!visible.length && <p>No matching requests.</p>}
            </section>
            {visible.map((t) => (
              <section key={t.id}>
                <small>
                  {t.id} · RULE v{t.revision}
                </small>
                <h2>
                  {t.module} · {t.operation} · {t.state}
                </h2>
                <p>
                  {t.name} · {time(t.submitted)} · {t.policy.mode}
                </p>
                <p>
                  {Object.entries(t.details)
                    .map(([k, v]) => k + ' = ' + v)
                    .join(' · ')}
                </p>
                {t.decisions.map((v) => (
                  <p key={v.step}>
                    {v.name} · {v.choice} · {time(v.recorded)} · {v.reason}
                  </p>
                ))}
                <nav>
                  {t.own && ['Pending', 'Approved'].includes(t.state) && (
                    <button
                      onClick={() =>
                        apply('decision', { ticket: t.id, choice: 'Cancel', step: 'Cancel' })
                      }
                    >
                      Withdraw
                    </button>
                  )}
                  {t.state === 'Pending' &&
                    (d.exec ? ['Executive'] : t.steps).map((s) => (
                      <span key={s}>
                        {['Approve', 'Reject'].map((choice) => (
                          <button
                            key={choice}
                            onClick={() => apply('decision', { ticket: t.id, step: s, choice })}
                          >
                            {choice} · {name(s)}
                          </button>
                        ))}
                      </span>
                    ))}
                </nav>
              </section>
            ))}
          </>
        )}
      </fieldset>
    </>
  );
}
