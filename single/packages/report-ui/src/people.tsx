import { Retro } from './retro364';
import { MigrationDesk, Certification } from './commission354';
import { MyDesk, Launch, FollowUp, Acceptance, type OpenTask } from './launch334';
import { SalaryScenario } from './salary-scenario';
import { Commission } from './commission';
import { Practice } from './practice';
import { Lab } from './rehearsal';
import { WorkforceChecks } from './workforce-checks';
import { ReceiptImport } from './receipt-import';
import { Kiosk, StationCode } from './kiosk';
import { zipSync, strToU8 } from 'fflate';
import { Calendar } from './calendar';
import { sheetDownload } from './spreadsheet';
import { Batch, Planner, Estimate } from './batch';
import { GuideLibrary } from './guides';
import { useState, useEffect, Fragment, type FormEvent } from 'react';
import { Users, RefreshCw, ChevronRight, ClipboardCheck, Search, LockKeyhole } from 'lucide-react';
import './people.css';

type Fields = Record<string, string>;
type Field = {
  key: string;
  type: string;
  initial?: string;
  choices?: [string, string][];
  options?: string[];
  optional: boolean;
};
type Form = { kind: string; title: string; area: string; description: string; fields: Field[] };
type Item = {
  id: string;
  kind: string;
  title: string;
  area: string;
  fields: Fields;
  created: string;
  decision: string | null;
  canReview: boolean;
  reconciled?: boolean;
  filingGroups?: { kind: string; group: string }[];
  submittedBy: string;
  reviewedBy: string;
  reason: string;
  comment?: string;
  lines?: { number: string; details: Fields }[];
};
type Settlement = {
  id: string;
  period: string;
  reference: string;
  cleared: string;
  net: string;
  outstanding: string;
  unsettled: string;
  ready: boolean;
  closed: boolean;
  matched: boolean;
  balanced: boolean;
  payees: { number: string; net: string; reference: string; status: string }[];
  liabilities: { creditor: string; due: string; applied: string; remaining: string }[];
};
type State = {
  pilotOnly?: boolean;
  documents?: { id: string; title: string; expires: string }[];
  training?: Fields[];
  setup?: { kind: string; task: string; status: string; employee?: string }[];
  controls?: Parameters<typeof WorkforceChecks>[0]['checks'];
  sheets?: { area: string; title: string; rows: Fields[] }[];
  alerts?: Fields[];
  transfers?: Fields[];
  plans?: Fields[];
  productivity?: Fields[];
  roster?: Fields[];
  settlements?: Settlement[];
  canCertify?: boolean;
  today: string;
  personal: (Fields & { period: string; net: string })[];
  summary?: Fields;
  trends?: {
    period: string;
    contracts: number;
    exits: number;
    payees: number;
    hours?: string;
    cost?: string;
    overtime?: string;
    serviceShare?: string;
  }[];
  supplements?: Fields[];
  reminders?: { date: string; department: string; number: string; task: string }[];
  clock?: Fields;
  kiosk?: string;
  canReadScan?: boolean;
  canExport?: boolean;
  audit?: Fields[];
  balances: { number: string; type: string; days: number }[];
  records: Item[];
  forms: Form[];
};
const labels: Fields = {
  leaveDates: 'Unpaid working dates and fractions',
  leaveId: 'Approved leave to cancel',
  unpaidRule: 'Unpaid leave deduction method',
  taxMode: 'PAYE method',
  calendarDays: 'Calendar days in pay month',
  number: 'Staff number',
  login: 'Linked staff account',
  end: 'Through',
  start: 'Effective from',
  code: 'Grade code',
  other: 'Other fixed pay',
  floor: 'Band minimum',
  ceiling: 'Band maximum',
  employeeRate: 'Employee pension %',
  employerRate: 'Employer pension %',
  coverRate: 'Employer health %',
  healthRate: 'Employee health %',
  trainingRate: 'ITF %',
  housingRate: 'NHF %',
  compensationRate: 'NSITF %',
  minimum: 'Monthly minimum (NGN)',
  verifiedThrough: 'Next verification',
  percent: 'Pension rate % (otherwise 0)',
  reference: 'Evidence or case reference',
  taxId: 'Tax ID',
  rsa: 'RSA PIN',
  pfa: 'Pension administrator',
  period: 'Pay month',
  annual: 'Annual PAYE',
  chargeable: 'Annual chargeable income',
  rent: 'Annual eligible rent',
  value: 'Amount (NGN)',
  allocation: 'Cost allocation reference',
  providerLines: 'Provider results',
  payDay: 'Payday (1–31)',
  preview: 'Monthly preview',
  statements: 'Private preview slips',
  attempt: 'Unknown payment reference',
  certificates: 'Settlement certificates',
  settlementDesk: 'Monthly settlement desk',
};
const label = (k: string) =>
  labels[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());
const display = (v: string) =>
  /^\d+\.\d\d$/.test(v) ? Number(v).toLocaleString('en-NG', { minimumFractionDigits: 2 }) : v;
function Facts({ fields }: { fields: Fields }) {
  return (
    <dl>
      {Object.entries(fields).map(([k, v]) => (
        <div key={k}>
          <dt>{label(k)}</dt>
          <dd>{display(v) || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
function Input({ f, caption }: { f: Field; caption?: string }) {
  const opts = f.choices ?? f.options?.map((x) => [x, x]);
  const common = { name: f.key, required: !f.optional, defaultValue: f.initial ?? '' };
  return (
    <label>
      {caption ?? label(f.key)}
      {f.optional ? ' (optional)' : ''}
      {opts ? (
        <select {...common}>
          <option value="">{opts.length ? 'Select…' : 'No eligible records'}</option>
          {opts.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      ) : f.type === 'textarea' ? (
        <textarea rows={5} maxLength={12000} {...common} />
      ) : (
        <input
          {...common}
          type={f.type}
          min={f.type === 'number' ? 0 : undefined}
          maxLength={180}
          step={f.type === 'number' ? '0.01' : undefined}
        />
      )}
    </label>
  );
}
function Breakdown({ item }: { item: Item }) {
  const lines = item.lines;
  if (!lines) return null;
  if (item.kind === 'TeamPool')
    return (
      <table>
        <caption>Incentive shares · NGN</caption>
        <thead>
          <tr>
            <th>Staff</th>
            <th>Weight</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.number}>
              <td>{l.number}</td>
              <td>{l.details.weight}</td>
              <td>{l.details.share}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  if (
    item.kind === 'ExitEstimate' ||
    item.kind === 'StaffLetter' ||
    item.kind === 'CyclePay' ||
    item.kind === 'SalesBonus'
  )
    return (
      <table>
        <caption>{item.title}</caption>
        <tbody>
          {Object.entries(lines[0]!.details).map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  const sum = (...names: string[]) =>
    lines.reduce(
      (n, line) => n + names.reduce((a, k) => a + Math.round(Number(line.details[k]) * 100), 0),
      0,
    );
  const ledger = [
    ['Salary expense', sum('gross'), 0],
    ['Employer contributions', sum('employerCost') - sum('gross'), 0],
    ['Net payable', 0, sum('net')],
    ['PAYE', 0, sum('paye')],
    ['Pensions', 0, sum('employeePension', 'employerPension')],
    ['Housing and health', 0, sum('nhf', 'health', 'employerHealth')],
    ['NSITF and ITF', 0, sum('nsitf', 'itf')],
    ['Other deductions', 0, sum('recovery')],
  ] as const;
  const keys = ['gross', 'deductions', 'net', 'employerCost'];
  return (
    <div className="pp-scroll">
      <h3>NGN · Parallel run</h3>
      <details>
        <summary>Journal preview · no postings</summary>
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Debit</th>
              <th>Credit</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map(([name, d, c]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{display((d / 100).toFixed(2))}</td>
                <td>{display((c / 100).toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <table>
        <thead>
          <tr>
            <th>Staff number</th>
            {keys.map((k) => (
              <th key={k}>{label(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((x) => (
            <tr key={x.number}>
              <td>{x.number}</td>
              {keys.map((k) => (
                <td key={k}>{display(x.details[k] ?? '')}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            {keys.map((k) => (
              <th key={k}>
                {display(
                  (
                    lines.reduce((n, x) => n + Math.round(Number(x.details[k]) * 100), 0) / 100
                  ).toFixed(2),
                )}
              </th>
            ))}
          </tr>
        </tfoot>
      </table>
      {lines.map((x) => (
        <details key={x.number}>
          <summary>{x.number} · View calculation</summary>
          <Facts fields={x.details} />
        </details>
      ))}
    </div>
  );
}
function SettlementDesk({
  selected,
  pick,
  runs,
  certificate,
  busy,
}: {
  selected: string;
  pick: (id: string) => void;
  runs: Settlement[];
  certificate?: (id: string) => void;
  busy: boolean;
}) {
  const [exceptions, filter] = useState(false);
  const r = runs.find((x) => x.id === selected) ?? runs[0];
  if (!r) return <p>Reconcile a monthly preview to start matching payments.</p>;
  const open = r.payees.filter((x) => x.status !== 'Cleared');
  const next = r.closed
    ? 'Closed'
    : !r.balanced
      ? 'Review journal difference'
      : open.length
        ? 'Check outstanding payments'
        : !r.matched
          ? 'Match the bank statement'
          : r.ready
            ? 'Ready for final review'
            : 'Record remaining remittances';
  return (
    <section className="pp-settlement">
      <div className="pp-heading">
        <div>
          <h2>Monthly settlement</h2>
          <strong>{next}</strong>
        </div>
        <label>
          Reconciled preview
          <select value={r.id} onChange={(e) => pick(e.target.value)}>
            {runs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.period} · {x.reference}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Facts
        fields={{
          netPay: r.net,
          cleared: r.cleared,
          stillPayable: r.outstanding,
          creditorsDue: r.unsettled,
        }}
      />
      <div className="pp-heading">
        <h3>Bank results · {r.payees.length} payees</h3>
        <button aria-pressed={exceptions} onClick={() => filter(!exceptions)}>
          {exceptions ? 'Show all payees' : 'Outstanding only (' + open.length + ')'}
        </button>
      </div>
      <div className="pp-scroll">
        <table>
          <thead>
            <tr>
              <th>Staff number</th>
              <th>Net (NGN)</th>
              <th>Original reference</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {(exceptions ? open : r.payees).map((x) => (
              <tr key={x.number}>
                <td>{x.number}</td>
                <td>{display(x.net)}</td>
                <td>{x.reference || '—'}</td>
                <td>
                  <strong data-result={x.status}>{x.status}</strong>
                </td>
              </tr>
            ))}
            {!(exceptions ? open : r.payees).length && (
              <tr>
                <td colSpan={4}>No matching payments.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p>
        {r.matched
          ? 'No statement outstanding.'
          : 'Match the original bank references after all payments clear.'}{' '}
        Investigate unknown responses before retrying.
      </p>
      <h3>Creditor balances · NGN</h3>
      <div className="pp-scroll">
        <table>
          <thead>
            <tr>
              <th>Creditor</th>
              <th>Due</th>
              <th>Accounted for</th>
              <th>Remaining</th>
            </tr>
          </thead>
          <tbody>
            {r.liabilities.map((x) => (
              <tr key={x.creditor}>
                <td>{x.creditor}</td>
                <td>{display(x.due)}</td>
                <td>{display(x.applied)}</td>
                <td>{display(x.remaining)}</td>
              </tr>
            ))}
            {!r.liabilities.length && (
              <tr>
                <td colSpan={4}>No liabilities for this preview.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {r.closed && certificate && (
        <button className="pp-primary" disabled={busy} onClick={() => certificate(r.id)}>
          Download A4 verification PDF
        </button>
      )}
    </section>
  );
}
export function People({
  staffOrigin,
  property,
  api,
  admin = false,
}: {
  staffOrigin?: string;
  property: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
  admin?: boolean;
}) {
  const [showHelp, help] = useState(false);
  const url = '/api/v1/staff/hotel-controls/' + property + '/people';
  const [sample, showSample] = useState<Record<string, string>>({});
  const [state, set] = useState<State>(),
    [selected, pick] = useState(''),
    [epoch, reload] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [cards, setCards] = useState<string[]>([]),
    [area, choose] = useState(
      admin
        ? 'QR Admin'
        : new URLSearchParams(window.location.search).has('invite')
          ? 'Self service'
          : 'Overview',
    ),
    [subject, setSubject] = useState(''),
    [edit, editForm] = useState(''),
    [open, view] = useState(''),
    [q, search] = useState(''),
    [message, notify] = useState('');
  useEffect(() => {
    let live = true;
    set(undefined);
    fail('');
    api<State>(url, { cache: 'no-store' })
      .then((data) => {
        if (live) set(data);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, epoch, api]);
  function reset() {
    reload((n) => n + 1);
    editForm('');
    view('');
    search('');
  }
  async function filingBundle(item: Item) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      const files: Record<string, Uint8Array> = {};
      const parts = [
        ...[
          'FilingPack',
          'AnnualRegister',
          'RemittanceEvidence',
          'Liabilities',
          'SupplementRegister',
          'NHFSchedule',
          'HealthSchedule',
          'NSITFSchedule',
          'ITFSchedule',
        ].map((kind) => ({ kind, group: '' })),
        ...(item.filingGroups ?? []),
      ];
      const contents = [
        'LadyLynx POS — ' + item.fields.period,
        'Confidential working papers. Verify registration details and the authority template before submission. Keep filing receipts and payment evidence separately.',
      ];
      for (const [i, { kind, group }] of parts.entries()) {
        const { content } = await api<{ content: string }>(url, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            id: crypto.randomUUID(),
            kind,
            fields: { id: item.id, group },
            reason: 'Monthly filing bundle',
          }),
        });
        const file =
          String(i + 1).padStart(2, '0') + '-' + kind + (kind === 'FilingPack' ? '.pdf' : '.csv');
        files[file] = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
        contents.push(file + ' ' + group);
      }
      files['Readme.txt'] = strToU8(contents.join('\r\n'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' }),
      );
      a.download = 'LadyLynx-POS-Statutory-' + item.fields.period + '.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      fail('Bundle incomplete. No archive downloaded. ' + (e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function download(kind: string, fields: Fields) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      const { content } = await api<{ content: string }>(url, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          kind,
          fields,
          reason: 'Private file download',
        }),
      });
      const [type, extension] =
        kind === 'PensionDraft'
          ? ['application/json', 'json']
          : kind === 'StaffLetterPDF' ||
              kind === 'CardSheet' ||
              kind === 'PersonnelPDF' ||
              kind === 'StaffCard' ||
              kind === 'FilingPack' ||
              kind === 'TaxStatement' ||
              kind === 'LetterPDF' ||
              kind === 'Slip' ||
              kind === 'CloseReport'
            ? ['application/pdf', 'pdf']
            : kind === 'MyPage' ||
                kind === 'FilingImageRead' ||
                kind === 'Scan' ||
                kind === 'GuideImage'
              ? ['image/jpeg', 'jpg']
              : ['text/csv', 'csv'];
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([bytes], { type }));
      link.download =
        (kind === 'CloseReport' ||
        kind === 'FilingPack' ||
        kind === 'TaxStatement' ||
        kind === 'LetterPDF'
          ? 'LadyLynx-POS-'
          : 'HotelQR-') +
        kind +
        '-' +
        (fields.period || fields.id) +
        (fields.group ? '-' + fields.group.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) : '') +
        '.' +
        extension;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (ex) {
      fail((ex as Error).message);
    } finally {
      wait(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>, kind: string, id?: string) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const file = data.get('scan');
    data.delete('scan');
    const fields = Object.fromEntries(data) as Fields;
    const reason = fields.reason;
    delete fields.reason;
    wait(true);
    fail('');
    notify('');
    try {
      let scan: string | undefined;
      if (file instanceof File) {
        if (!file.size || file.size > 585 * 1024) throw Error('Choose a scan up to 585 KiB.');
        scan = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
          reader.onerror = () => reject(Error('Unable to read this file.'));
          reader.readAsDataURL(file);
        });
      }
      await api(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          kind,
          scan,
          reason,
          fields: id ? { id } : fields,
        }),
      });
      reset();
      notify(
        kind === 'ClockIn'
          ? 'Clocked in.'
          : id
            ? 'Review recorded.'
            : 'Submitted for independent review.',
      );
    } catch (ex) {
      fail((ex as Error).message);
    } finally {
      wait(false);
    }
  }
  const [previewVersion, resetPreview] = useState(0);
  const tour = [
    'Employee',
    'FileReview',
    'InterviewRating',
    'DutyPay',
    'ClockModel',
    'PayMapping',
    'ReturnReview',
    'Acceptance',
  ]
    .map((k) => (state?.forms ?? []).find((f) => f.kind === k))
    .filter((f): f is Form => !!f);
  const records = state?.records ?? [],
    forms = state?.forms ?? [];
  const openTask: OpenTask = (kind, values = {}) => {
    const f = forms.find((x) => x.kind === kind);
    if (!f) return;
    choose(f.area);
    editForm(kind);
    setSubject(values.employee ?? '');
    requestAnimationFrame(() => {
      const node = document.querySelector<HTMLFormElement>(
        'form[data-workforce-task="' + kind + '"]',
      );
      if (!node) return;
      for (const [name, v] of Object.entries(values)) {
        const field = node.elements.namedItem(name);
        if (
          field instanceof HTMLSelectElement ||
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement
        )
          field.value = v;
      }
      node.scrollIntoView({ block: 'center' });
      node.querySelector<HTMLElement>('input,select,textarea')?.focus({ preventScroll: true });
    });
  };
  const pending = records.filter((r) => r.canReview);
  const areas = Array.from(
    new Set([
      'Overview',
      'Reviews',
      ...(state?.sheets?.filter((s) => s.rows.length).map((s) => s.area) ?? []),
      ...(state?.roster?.length ? ['Roster'] : []),
      ...forms.map((x) => x.area),
      ...records.map((x) => x.area),
    ]),
  );
  const shown = (
    area === 'Reviews' ? pending : records.filter((r) => area === 'Overview' || area === r.area)
  ).filter((r) =>
    [r.title, ...Object.values(r.fields), r.decision || 'Pending']
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const unlinked =
    forms.find((f) => f.kind === 'Employee')?.fields.find((f) => f.key === 'login')?.choices ?? [];
  const form = forms.find((f) => f.kind === edit);
  const reason = (
    <label>
      Reason or review note
      <input required name="reason" minLength={5} maxLength={300} />
    </label>
  );
  const overdue = records.filter(
    (r, index) =>
      !records
        .slice(0, index)
        .some(
          (x) =>
            x.decision === 'Approved' &&
            x.kind === 'Profile' &&
            x.fields.employee === (r.fields.number || r.fields.employee) &&
            ['Employee', 'Profile'].includes(r.kind),
        ) &&
      r.decision === 'Approved' &&
      (r.fields.verifiedThrough || r.fields.deadline || '9999-12-31') < (state?.today ?? '') &&
      !records.some(
        (x) => x.kind === 'Filing' && x.fields.calendar === r.id && x.decision === 'Approved',
      ),
  );
  return (
    <div className="pp-module">
      <div className="pp-heading">
        <div>
          <small>
            <LockKeyhole size={14} /> Private workspace · NGN
          </small>
          <h1>People &amp; Payroll</h1>
        </div>
        <button disabled={busy} onClick={reset}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      <details key={area} onToggle={(e) => help(e.currentTarget.open)}>
        <summary>Guides for {area}</summary>
        {showHelp && (
          <GuideLibrary
            key={property + area}
            api={api}
            property={property}
            topic={
              (
                {
                  Settlement: 'settlement',
                  Recruitment: 'Recruitment',
                  Roster: 'Roster',
                  Payroll: 'Payroll',
                  'Self service': 'Staff self service',
                  'QR Admin': 'admin',
                } as Record<string, string>
              )[area]
            }
          />
        )}
      </details>
      <p className="pp-preview">
        {state?.pilotOnly && (
          <>
            <strong>Parallel payroll only.</strong> Live salary payments and bank files are
            disabled. Rehearsals leave staff purchases unpaid in the POS.{' '}
          </>
        )}
        Review tax estimates and file separately. Use secure references for supporting documents.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!state && !error && <p>Loading your workspace…</p>}
      {state && (
        <>
          <nav aria-label="People and payroll">
            {areas.map((a) => (
              <button
                key={a}
                aria-pressed={a === area}
                onClick={() => {
                  choose(a);
                  editForm('');
                  search('');
                  view('');
                  notify('');
                }}
              >
                {a === 'Self service' ? 'My Employment' : a}
                {a === 'Reviews' ? ' (' + pending.length + ')' : ''}
              </button>
            ))}
          </nav>
          {area === 'Payroll' && (
            <Certification
              rows={
                state.sheets?.find((s) => s.title.startsWith('Payroll migration ·'))?.rows ?? []
              }
            />
          )}
          {area === 'People' &&
            state.sheets
              ?.find((s) => s.title === 'Renewal escalations')
              ?.rows.filter((x) => x.priority !== 'Within 30 days')
              .map((x) => (
                <p className="pp-batch" key={[x.employee, x.kind, x.check].join('/')}>
                  <strong>
                    {x.priority} · {x.number} · {x.check}
                  </strong>{' '}
                  · {x.owner} · {x.due}{' '}
                  {x.kind && x.employee && forms.some((f) => f.kind === x.kind) && (
                    <button
                      onClick={() =>
                        openTask(x.kind!, {
                          employee: x.employee!,
                          ...(x.kind === 'Document'
                            ? { documentType: x.check ?? '' }
                            : x.kind === 'JoinCheck'
                              ? { joinStep: x.check ?? '' }
                              : {}),
                        })
                      }
                    >
                      {x.action}
                    </button>
                  )}
                </p>
              ))}
          {area === 'People' && forms.some((f) => f.kind === 'Employee') && (
            <MigrationDesk
              key={'migration-' + url}
              open={openTask}
              rows={state.sheets?.find((s) => s.title === 'Staff migration register')?.rows ?? []}
            />
          )}
          {area === 'People' &&
            !state.sheets?.some((s) => s.title === 'Staff migration register') &&
            unlinked.length > 0 && (
              <details className="pp-batch">
                <summary>Accounts without a staff file · {unlinked.length}</summary>
                <p>
                  Confirm identity and number before creating a file. Existing roles stay unchanged.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>Staff login</th>
                      <th>Identity check</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unlinked.map(([id, name]) => (
                      <tr key={id}>
                        <td>
                          {name} · {id.slice(-6)}
                        </td>
                        <td>
                          {unlinked.filter((x) => x[1] === name).length > 1
                            ? 'Same name · verify account'
                            : 'Check staff number'}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => {
                              editForm('Employee');
                              setSubject(id);
                              requestAnimationFrame(() =>
                                document
                                  .querySelector('.pp-fields')
                                  ?.scrollIntoView({ block: 'center' }),
                              );
                            }}
                          >
                            Prepare file
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          {area === 'Self service' &&
            forms.some((f) => f.kind === 'Starter') &&
            state.sheets
              ?.find((s) => s.title === 'My invitation')
              ?.rows.filter((r) => r.invitation)
              .map((r) => (
                <button
                  key={r.invitation}
                  onClick={() => openTask('Starter', { inviteId: r.invitation! })}
                >
                  Complete employment details · expires {r.expiry}
                </button>
              ))}
          {area === 'People' &&
            (!admin || staffOrigin) &&
            state.sheets
              ?.find((s) => s.title === 'Staff invitations')
              ?.rows.filter((r) => r.invitation && r.status === 'Awaiting onboarding')
              .map((r) => (
                <p key={r.invitation}>
                  {r.recipient} ·{' '}
                  <a
                    href={
                      new URL(
                        '/people?propertyId=' +
                          encodeURIComponent(property) +
                          '&invite=' +
                          encodeURIComponent(r.invitation!),
                        staffOrigin || window.location.origin,
                      ).href
                    }
                  >
                    Private onboarding link
                  </a>{' '}
                  · {r.expiry}
                </p>
              ))}
          {area === 'Self service' && (
            <MyDesk
              forms={forms}
              open={openTask}
              rows={state.sheets?.find((s) => s.title === 'My renewals')?.rows ?? []}
              requests={
                forms.find((x) => x.kind === 'Request')?.fields.find((f) => f.key === 'requestType')
                  ?.options ?? []
              }
            />
          )}
          {area === 'Attendance' && forms.some((f) => f.kind === 'Time') && (
            <section className="pp-batch">
              <h2>Verify attendance</h2>
              <p>
                Compare signed station evidence with duties and approved hours. Ask a supervisor to
                verify breaks and missing punches. Only approved worked shifts feed payroll.
              </p>
              {forms
                .filter((f) =>
                  ['Time', 'AttendanceCase', 'StationKey', 'ClockDevice'].includes(f.kind),
                )
                .map((f) => (
                  <button key={f.kind} onClick={() => openTask(f.kind)}>
                    {f.title}
                  </button>
                ))}
            </section>
          )}
          {(area === 'Overview' || area === 'QR Admin') && (
            <Launch
              rows={state.sheets?.find((s) => s.title === 'Payroll launch centre')?.rows ?? []}
              forms={forms}
              open={openTask}
            />
          )}
          {(area === 'Overview' || area === 'QR Admin') &&
            forms.some((f) => f.kind === 'ActionCase') && (
              <FollowUp
                rows={state.sheets?.find((s) => s.title === 'Management follow-up')?.rows ?? []}
                open={openTask}
              />
            )}
          {area === 'QR Admin' && forms.some((f) => f.kind === 'DepartmentTrial') && (
            <Certification
              department
              rows={
                state.sheets?.find((s) => s.title === 'Department acceptance matrix')?.rows ?? []
              }
            />
          )}
          {area === 'QR Admin' && forms.some((f) => f.kind === 'DepartmentTrial') && (
            <Acceptance
              rows={
                state.sheets?.find((s) => s.title === 'Department acceptance matrix')?.rows ?? []
              }
              open={openTask}
            />
          )}
          {(area === 'Overview' || area === 'QR Admin' || area === 'People') && (
            <Commission
              key={'checks-' + url}
              records={records}
              forms={forms}
              open={(f, id) => {
                choose(f.area);
                editForm(f.kind);
                setSubject(id);
                requestAnimationFrame(() =>
                  document.querySelector('.pp-fields')?.scrollIntoView({ block: 'center' }),
                );
              }}
            />
          )}
          {(area === 'Overview' || area === 'QR Admin') && state.controls && (
            <WorkforceChecks
              checks={state.controls}
              open={(a, title) => {
                choose(a);
                editForm('');
                search('');
                view('');
                notify('');
                requestAnimationFrame(() => document.getElementById('check-' + title)?.focus());
              }}
            />
          )}
          {(area === 'Overview' || area === 'QR Admin') && (
            <Practice kinds={forms.map((f) => f.kind)} />
          )}
          {!!tour.length && (area === 'Overview' || area === 'QR Admin') && (
            <details className="pp-batch">
              <summary>Guided practice · {tour.length} available tasks</summary>
              <p>
                Open a task to inspect the fields. Use the simulators for practice. Submitting a
                form creates a real request.
              </p>
              {tour.map((f) => (
                <p key={f.kind}>
                  <button
                    type="button"
                    onClick={() => {
                      choose(f.area);
                      editForm(f.kind);
                      setSubject('');
                      requestAnimationFrame(() =>
                        document.querySelector('.pp-fields')?.scrollIntoView({ block: 'center' }),
                      );
                    }}
                  >
                    {f.title}
                  </button>{' '}
                  {f.description}
                </p>
              ))}
            </details>
          )}
          {area === 'QR Admin' &&
            state.sheets
              ?.filter((s) => s.title === 'Acceptance and recovery')
              .map((s) => {
                const checks =
                  state.sheets
                    ?.filter((x) => x === s || x.rows.some((r) => r.progress && r.step))
                    .flatMap((x) =>
                      x.rows.map((r) => ({
                        control: r.test || r.step || '',
                        owner: r.owner ?? '',
                        status: r.next ?? '',
                        expires: r.expires || r.renew || '',
                      })),
                    ) ?? [];
                return (
                  <div key={s.title} className="pp-preview">
                    <strong>
                      {checks.filter((x) => x.status === 'Complete').length} of {checks.length}{' '}
                      readiness checks complete
                    </strong>{' '}
                    <button
                      type="button"
                      onClick={() => sheetDownload('Workforce readiness', checks, 'xlsx')}
                    >
                      Download readiness report
                    </button>
                  </div>
                );
              })}
          {(area === 'Overview' || area === 'QR Admin') && !!state.setup?.length && (
            <details open={!state.setup.some((s) => s.status === 'Complete')}>
              <summary>
                Setup and onboarding · {state.setup.filter((s) => s.status !== 'Complete').length}{' '}
                to review
              </summary>
              <progress
                style={{ width: '100%' }}
                max={state.setup.length}
                value={state.setup.filter((s) => s.status === 'Complete').length}
              />
              <button
                type="button"
                onClick={() =>
                  sheetDownload(
                    'Implementation checklist',
                    state.setup!.map(({ task, status }) => ({ task, status })),
                    'xlsx',
                  )
                }
              >
                Download checklist
              </button>
              <div className="pp-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Step</th>
                      <th>Approval status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.setup.map((s, i) => {
                      const target = forms.find((x) => x.kind === s.kind);
                      return (
                        <tr key={i}>
                          <td>{s.task}</td>
                          <td>{s.status}</td>
                          <td>
                            {target && (
                              <button
                                onClick={() => {
                                  choose(target.area);
                                  editForm(target.kind);
                                  setSubject(s.employee ?? '');
                                  requestAnimationFrame(() =>
                                    document
                                      .querySelector('.pp-fields')
                                      ?.scrollIntoView({ block: 'center' }),
                                  );
                                }}
                              >
                                Open {target.title}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {area === 'Compliance' && (
            <section className="pp-scroll">
              <h2>Statutory Compliance Centre</h2>
              <p>
                Review due dates, confirm amounts and retain separate payment and filing receipts.
                Download schedules from a reconciled payroll run.
              </p>
            </section>
          )}
          {forms
            .filter(
              (f) =>
                f.area === area &&
                [
                  'Employee',
                  'Salary',
                  'Adjustment',
                  'Duty',
                  'Time',
                  'Grade',
                  'Contract',
                  'ParallelLedger',
                ].includes(f.kind),
            )
            .map((f) => (
              <Batch
                linked={records
                  .filter((x) => x.kind === 'Employee' && x.decision !== 'Declined')
                  .map((x) => x.fields.login || '')}
                reserved={records
                  .filter((x) => x.kind === 'Employee' && x.decision !== 'Declined')
                  .map((x) => x.fields.number || '')}
                key={f.kind}
                form={f}
                post={async (rows) => {
                  await api(url, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      kind: 'BulkEntry',
                      id: crypto.randomUUID(),
                      fields: { batchType: f.kind, providerLines: JSON.stringify(rows) },
                      reason: 'Reviewed spreadsheet import',
                    }),
                  });
                  notify(
                    rows.length + ' submitted for independent review. Refresh to see new records.',
                  );
                }}
              />
            ))}
          {area === 'QR Admin' &&
            forms
              .filter((f) => f.kind === 'ClockModel')
              .map((f) => (
                <Lab
                  key={f.kind}
                  models={f.fields.find((x) => x.key === 'terminalModel')?.options ?? []}
                  run={(fields) =>
                    api(url, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        id: crypto.randomUUID(),
                        kind: 'ClockLab',
                        fields,
                        reason: 'Device simulation',
                      }),
                    }) as Promise<{ results: Fields[] }>
                  }
                />
              ))}
          {area === 'Roster' && forms.some((f) => f.kind === 'Staffing') && (
            <Planner
              call={(kind, fields) =>
                api(url, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    id: crypto.randomUUID(),
                    kind,
                    fields,
                    reason: 'Staff scheduling',
                  }),
                })
              }
              post={async (rows) => {
                await api(url, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    id: crypto.randomUUID(),
                    kind: 'BulkEntry',
                    fields: { batchType: 'Duty', providerLines: JSON.stringify(rows) },
                    reason: 'Proposed roster',
                  }),
                });
                reset();
                notify('Duties submitted for review.');
              }}
            />
          )}
          {((area === 'QR Admin' && forms.some((f) => f.kind === 'ClockModel')) ||
            (area === 'Payroll' && forms.some((f) => f.kind === 'Run'))) && (
            <Lab
              run={(fields) =>
                api(url, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    id: crypto.randomUUID(),
                    kind: 'PayrollLab',
                    fields,
                    reason: 'Payroll rehearsal',
                  }),
                }) as Promise<{ results: Fields[] }>
              }
            />
          )}
          {area === 'Payroll' && forms.some((f) => f.kind === 'Run') && (
            <SalaryScenario
              key={'batch-' + url}
              rates={state.sheets?.find((s) => s.title.startsWith('Contract cost'))?.rows ?? []}
            />
          )}
          {area === 'Payroll' && forms.some((f) => f.kind === 'Run') && (
            <Estimate
              staff={
                forms.find((f) => f.kind === 'Salary')?.fields.find((x) => x.key === 'employee')
                  ?.choices ?? []
              }
              run={(fields) =>
                api(url, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    id: crypto.randomUUID(),
                    kind: 'Estimate',
                    fields,
                    reason: 'Payroll simulation',
                  }),
                })
              }
            />
          )}
          {area === 'Self service' && (
            <section className="pp-preview">
              <h3>My Employment</h3>
              <p>
                Review your schedule, documents and requests. For private HR matters enter a case
                reference only.
              </p>
              <nav
                aria-label="My Employment sections"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}
              >
                {state.sheets
                  ?.filter((s) => s.area === area && s.rows.length)
                  .map((s) => (
                    <button
                      key={s.title}
                      onClick={() => document.getElementById('my-' + s.title)?.focus()}
                    >
                      {s.title} ({s.rows.length})
                    </button>
                  ))}
              </nav>
            </section>
          )}
          {area === 'Self service' && !!state.documents?.length && (
            <div className="pp-batch">
              <h3>My documents</h3>
              {state.documents.map((d) => (
                <button key={d.id} disabled={busy} onClick={() => download('MyPage', { id: d.id })}>
                  {d.title} · until {d.expires}
                </button>
              ))}
            </div>
          )}
          {area === 'People' && cards.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => download('CardSheet', { id: cards.join(',') })}
            >
              Download {cards.length} staff cards
            </button>
          )}
          {area === 'Roster' && (
            <Calendar
              swap={
                forms.some((f) => f.kind === 'Swap')
                  ? async (dutyRef, secondDuty, reference) => {
                      await api(url, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                          id: crypto.randomUUID(),
                          kind: 'Swap',
                          fields: { dutyRef, secondDuty, reference },
                          reason: 'Exchange with documented consent',
                        }),
                      });
                      reload((n) => n + 1);
                    }
                  : undefined
              }
              today={state.today}
              rows={state.sheets?.find((s) => s.title === 'Duty calendar')?.rows ?? []}
            />
          )}
          {state.sheets
            ?.filter((s) => s.area === area && s.rows.length)
            .map((s) => (
              <div key={s.title} tabIndex={-1} id={'check-' + s.title} className="pp-scroll">
                <table>
                  <caption tabIndex={-1} id={'my-' + s.title}>
                    {s.title}{' '}
                    {state.canExport &&
                      [
                        'PAYE',
                        'Pension',
                        'NHF',
                        'Health',
                        'NSITF',
                        'ITF',
                        'Group life',
                        'Compliance',
                        'Payroll',
                      ].includes(area) &&
                      (['xlsx', 'csv'] as const).map((format) => (
                        <button
                          key={format}
                          type="button"
                          onClick={() => sheetDownload(s.title, s.rows, format)}
                        >
                          {format.toUpperCase()}
                        </button>
                      ))}
                  </caption>
                  <thead>
                    <tr>
                      {Object.keys(s.rows[0]!).map((k) => (
                        <th key={k}>{label(k)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r, i) => (
                      <tr key={i}>
                        {Object.keys(s.rows[0]!).map((k) => (
                          <td key={k}>{r[k]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          {area === 'Overview' && (
            <div className="pp-metrics">
              <button onClick={() => choose('Reviews')}>
                <ClipboardCheck />
                Awaiting my review<strong>{pending.length}</strong>
              </button>
              <div>
                <Users />
                Approved files in view
                <strong>
                  {records.filter((x) => x.kind === 'Employee' && x.decision === 'Approved').length}
                </strong>
              </div>
              <div>
                Past review dates<strong>{overdue.length}</strong>
              </div>
            </div>
          )}
          {(area === 'Overview' || area === 'Self service') && state.clock && (
            <section className="pp-clock">
              {state.kiosk && (
                <Kiosk
                  employee={state.kiosk}
                  send={async (id, fields) => {
                    await api(url, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        id,
                        fields,
                        kind: 'KioskEvent',
                        reason: 'Review signed offline punch',
                      }),
                    });
                  }}
                />
              )}
              <h2>{state.clock.arrival ? 'On shift · ' + state.clock.outlet : 'My attendance'}</h2>
              {state.clock.arrival ? (
                <>
                  <p>Started {state.clock.arrival.replace('T', ' ')} · Hotel time</p>
                  <form onSubmit={(e) => submit(e, 'ClockOut')}>
                    <input type="hidden" name="reference" value={state.clock.reference} />
                    <input type="hidden" name="reason" value="Employee clock-out" />
                    <StationCode />
                    <label>
                      Unpaid break in minutes
                      <input
                        required
                        name="breakMinutes"
                        type="number"
                        min="0"
                        max="1439"
                        defaultValue="0"
                      />
                    </label>
                    <button disabled={busy} className="pp-primary">
                      Clock out for review
                    </button>
                  </form>
                  <details>
                    <summary>Missed a punch or started in error?</summary>
                    <form onSubmit={(e) => submit(e, 'MissedPunch')}>
                      <p>This will close the timer and ask HR to verify your hours.</p>
                      <input type="hidden" name="reference" value={state.clock.reference} />
                      {reason}
                      <button disabled={busy}>Send to HR</button>
                    </form>
                  </details>
                </>
              ) : (
                <form onSubmit={(e) => submit(e, 'ClockIn')}>
                  <input type="hidden" name="reason" value="Employee clock-in" />
                  <StationCode />
                  <button disabled={busy} className="pp-primary">
                    Clock in
                  </button>
                </form>
              )}
            </section>
          )}
          {area === 'Overview' && state.reminders && (
            <details open>
              <summary>HR follow-up · overdue and next 30 days ({state.reminders.length})</summary>
              {state.reminders.length ? (
                <div className="pp-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Due</th>
                        <th>Staff number</th>
                        <th>Department</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.reminders.map((r, i) => (
                        <tr key={i}>
                          <td>
                            {r.date}
                            {r.date < state.today ? ' · Overdue' : ''}
                          </td>
                          <td>{r.number}</td>
                          <td>{r.department}</td>
                          <td>{r.task}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No follow-ups due.</p>
              )}
            </details>
          )}
          {area === 'Overview' && state.summary && (
            <details open>
              <summary>Staffing and labour costs · latest reconciled preview</summary>
              <Facts fields={state.summary} />
            </details>
          )}
          {area === 'Overview' && !!state.trends?.length && (
            <details open>
              <summary>Reconciled monthly previews · last 12 available periods</summary>
              <div className="pp-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Month',
                        'Contracts started',
                        'Exits',
                        'Payees',
                        'Hours',
                        'Overtime (NGN)',
                        'Service share (NGN)',
                        'Employer cost (NGN)',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {state.trends.map((x) => (
                      <tr key={x.period}>
                        <td>{x.period}</td>
                        <td>{x.contracts}</td>
                        <td>{x.exits}</td>
                        <td>{x.payees}</td>
                        <td>{x.hours ?? '—'}</td>
                        {[x.overtime, x.serviceShare, x.cost].map((v, i) => (
                          <td key={i}>{v ? display(v) : '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Contract and exit counts reflect current records. Pay and hours reflect frozen
                previews. Small groups have restricted totals. Off-cycle reviews are separate.
              </p>
            </details>
          )}
          {area === 'Overview' && overdue.length > 0 && (
            <details>
              <summary>Review dates that have passed</summary>
              {overdue.map((r) => (
                <p key={r.id}>
                  {r.title} · {r.fields.number || r.fields.employee || r.fields.scheme} ·{' '}
                  {r.fields.verifiedThrough || r.fields.deadline}
                </p>
              ))}
            </details>
          )}
          {area === 'Overview' && state.audit && (
            <details>
              <summary>Access log · 50 most recent events</summary>
              {state.audit.map((row, i) => (
                <p key={i}>
                  {row.recorded} · {row.actor} · {row.action}
                </p>
              ))}
            </details>
          )}
          {area === 'Self service' && (
            <>
              {!!state.supplements?.length && (
                <details>
                  <summary>Off-cycle previews · excluded from monthly totals</summary>
                  {state.supplements.map((x, i) => (
                    <Facts key={i} fields={x} />
                  ))}
                </details>
              )}
              <h2>My payroll previews</h2>
              {!state.personal.length && <p>No reconciled previews available.</p>}
              {state.personal.map((x) => (
                <details key={x.period}>
                  <summary>
                    {x.period} · Estimated net NGN {display(x.net)}
                  </summary>
                  <p>
                    Year totals cover reconciled monthly previews only. Save private files on a
                    trusted device.
                  </p>
                  <button disabled={busy} onClick={() => download('Slip', { period: x.period })}>
                    Download payslip PDF
                  </button>
                  {forms.some(
                    (f) =>
                      f.kind === 'Request' &&
                      f.fields
                        .find((field) => field.key === 'requestType')
                        ?.options?.includes('Payslip correction'),
                  ) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        openTask('Request', {
                          requestType: 'Payslip correction',
                          start: x.period + '-01',
                          end: x.period + '-01',
                          reference: 'Payslip ' + x.period + ' - ',
                        })
                      }
                    >
                      Query this payslip
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => download('TaxStatement', { period: x.period })}
                  >
                    Year-to-date tax statement
                  </button>
                  <Facts fields={x} />
                </details>
              ))}
            </>
          )}
          {['Self service', 'Attendance'].includes(area) &&
            state.balances.map((x) => (
              <p key={x.number + x.type}>
                {x.number} · {x.type} · {x.days} days remaining
              </p>
            ))}
          {area === 'QR Admin' && !!state.training?.length && (
            <div className="pp-scroll">
              <table>
                <caption>Training acknowledgements</caption>
                <thead>
                  <tr>
                    {Object.keys(state.training[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.training.map((d, i) => (
                    <tr key={i}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {area === 'Settlement' && !!state.transfers?.length && (
            <div className="pp-scroll">
              <table>
                <caption>Bank transfers · Refresh to check progress</caption>
                <thead>
                  <tr>
                    {Object.keys(state.transfers[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.transfers.map((d, i) => (
                    <tr key={i}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {area === 'Overview' && !!state.alerts?.length && (
            <div className="pp-scroll">
              <table>
                <caption>Review and readiness</caption>
                <thead>
                  <tr>
                    {Object.keys(state.alerts[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.alerts.map((d, i) => (
                    <tr key={i}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {area === 'Overview' && !!state.plans?.length && (
            <div className="pp-scroll">
              <table>
                <caption>Scheduled recoveries</caption>
                <thead>
                  <tr>
                    {Object.keys(state.plans[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.plans.map((d) => (
                    <tr key={JSON.stringify(d)}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {area === 'Overview' && !!state.productivity?.length && (
            <div className="pp-scroll">
              <table>
                <caption>Labour productivity</caption>
                <thead>
                  <tr>
                    {Object.keys(state.productivity[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.productivity.map((d) => (
                    <tr key={JSON.stringify(d)}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {area === 'Roster' && !!state.roster?.length && (
            <div className="pp-scroll">
              <table>
                <thead>
                  <tr>
                    {Object.keys(state.roster[0]!).map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.roster.map((d) => (
                    <tr key={d.duty}>
                      {Object.entries(d).map(([k, v]) => (
                        <td key={k}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {area === 'Settlement' && state.settlements && !form && (
            <SettlementDesk
              selected={selected}
              pick={pick}
              runs={state.settlements}
              busy={busy}
              certificate={state.canCertify ? (id) => download('CloseReport', { id }) : undefined}
            />
          )}
          {area !== 'Overview' && area !== 'Reviews' && (
            <div className="pp-actions">
              {forms
                .filter((x) => area === x.area)
                .map((x) => (
                  <button
                    key={x.kind}
                    aria-pressed={edit === x.kind}
                    onClick={() => {
                      setSubject('');
                      editForm(edit === x.kind ? '' : x.kind);
                    }}
                  >
                    {x.title}
                    <ChevronRight size={15} />
                  </button>
                ))}
            </div>
          )}
          {form && (
            <form
              data-workforce-task={edit}
              key={edit + subject}
              onChange={(e) => {
                if (edit === 'Correction') resetPreview((n) => n + 1);
                if (['BadgeStyle', 'LetterDesign', 'StaffLetter'].includes(edit))
                  showSample(
                    Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>,
                  );
              }}
              autoComplete="off"
              onSubmit={(e) => submit(e, edit)}
            >
              <h2>{form.title}</h2>
              {edit === 'Correction' && forms.some((f) => f.kind === 'Run') && (
                <Retro
                  key={previewVersion}
                  run={(fields) =>
                    api(url, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        id: crypto.randomUUID(),
                        kind: 'CorrectionPreview',
                        fields,
                        reason: 'Preview correction',
                      }),
                    }) as Promise<{ results: Fields[] }>
                  }
                />
              )}
              <p>{form.description}</p>
              {['Employee', 'Profile', 'Contract', 'JoinCheck', 'ProbationReview'].includes(
                edit,
              ) && (
                <nav aria-label="New starter steps" className="pp-actions">
                  {['Employee', 'Profile', 'Contract', 'JoinCheck', 'ProbationReview'].map(
                    (kind, i) => {
                      const step = forms.find((x) => x.kind === kind);
                      return step && step.area === area ? (
                        <button
                          key={kind}
                          type="button"
                          aria-current={edit === kind ? 'step' : undefined}
                          aria-pressed={edit === kind}
                          onClick={() => editForm(kind)}
                        >
                          {i + 1}. {step.title}
                        </button>
                      ) : null;
                    },
                  )}
                </nav>
              )}
              {(edit === 'Statement' || edit === 'PortalReceipt') && (
                <ReceiptImport bank={edit === 'Statement'} />
              )}
              {['BadgeStyle', 'LetterDesign', 'StaffLetter'].includes(edit) && (
                <aside
                  style={{
                    border: '1px solid #c7d4df',
                    borderTop:
                      '6px solid ' +
                      (sample.accent === 'Burgundy'
                        ? '#802443'
                        : sample.accent === 'Navy'
                          ? '#122944'
                          : '#185848'),
                    padding: 18,
                    maxWidth: edit === 'BadgeStyle' ? 340 : 550,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  <small>Design preview</small>
                  <h3>
                    {edit === 'StaffLetter'
                      ? sample.letterType
                      : sample.heading || 'Human Resources'}
                  </h3>
                  {edit === 'BadgeStyle' ? (
                    <>
                      Sample employee
                      <br />
                      {sample.layout === 'Department first'
                        ? 'Restaurant · Supervisor'
                        : 'Supervisor · Restaurant'}
                    </>
                  ) : edit === 'StaffLetter' ? (
                    sample.instructions
                  ) : (
                    'Employment letter'
                  )}
                  <hr />
                  {sample.reference}
                </aside>
              )}
              <div className="pp-fields">
                {form.fields.map((f) => (
                  <Input
                    key={f.key}
                    f={
                      (f.key === 'employee' || (edit === 'Employee' && f.key === 'login')) &&
                      subject &&
                      f.choices?.some(([id]) => id === subject)
                        ? { ...f, initial: subject }
                        : area === 'Settlement' &&
                            f.key === 'run' &&
                            f.choices?.some(([id]) => id === selected)
                          ? { ...f, initial: selected }
                          : f
                    }
                    caption={
                      edit === 'Statement' && f.key === 'providerLines'
                        ? 'Statement lines'
                        : undefined
                    }
                  />
                ))}
                {(edit === 'FilingImage' || edit === 'Document' || edit === 'Guide') && (
                  <label>
                    Scan
                    <input required type="file" name="scan" accept="image/jpeg,image/png" />
                  </label>
                )}
                {reason}
              </div>
              <div className="pp-actions">
                <button className="pp-primary" disabled={busy}>
                  Submit for review
                </button>
                <button type="button" onClick={() => editForm('')}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="pp-heading">
            <h2>
              {area === 'Reviews' ? 'Independent reviews' : 'Records'} · {shown.length}
            </h2>
            <label className="pp-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search records"
                placeholder="Find a record"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </div>
          <div className="pp-scroll">
            <table>
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Record</th>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>{new Date(r.created).toLocaleDateString('en-GB')}</td>
                      <td>
                        <b>{r.title}</b>
                      </td>
                      <td>
                        {r.fields.number ||
                          r.fields.employee ||
                          r.fields.period ||
                          r.fields.code ||
                          r.fields.reference}
                      </td>
                      <td>
                        <span data-status={r.decision || 'Pending'}>{r.decision || 'Pending'}</span>
                      </td>
                      <td>
                        <button
                          aria-expanded={open === r.id}
                          onClick={() => view(open === r.id ? '' : r.id)}
                        >
                          {open === r.id ? 'Close' : r.canReview ? 'Review' : 'View'}
                        </button>
                      </td>
                    </tr>
                    {open === r.id && (
                      <tr>
                        <td colSpan={5}>
                          <Facts
                            fields={{
                              ...r.fields,
                              submittedBy: r.submittedBy,
                              reviewedBy: r.reviewedBy,
                              reason: r.reason,
                              review: r.comment ?? '',
                            }}
                          />
                          {r.kind === 'Letter' && r.decision === 'Approved' && (
                            <button
                              disabled={busy}
                              onClick={() => download('LetterPDF', { id: r.id })}
                            >
                              Employment letter PDF
                            </button>
                          )}
                          {r.kind === 'StaffLetter' && r.decision === 'Approved' && (
                            <button
                              disabled={busy}
                              onClick={() => download('StaffLetterPDF', { id: r.id })}
                            >
                              StaffLetter PDF
                            </button>
                          )}
                          {state.canReadScan &&
                            r.kind === 'Employee' &&
                            r.decision === 'Approved' && (
                              <>
                                <button
                                  disabled={busy}
                                  onClick={() => download('PersonnelPDF', { id: r.id })}
                                >
                                  Personnel file PDF
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => download('StaffCard', { id: r.id })}
                                >
                                  Staff ID card
                                </button>
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={cards.includes(r.id)}
                                    disabled={!cards.includes(r.id) && cards.length >= 24}
                                    onChange={() =>
                                      setCards((prev) =>
                                        prev.includes(r.id)
                                          ? prev.filter((id) => id !== r.id)
                                          : [...prev, r.id],
                                      )
                                    }
                                  />
                                  Include in A4 sheet
                                </label>
                              </>
                            )}
                          {r.kind === 'FilingImage' && r.decision !== 'Declined' && (
                            <button
                              disabled={busy}
                              onClick={() => download('FilingImageRead', { id: r.id })}
                            >
                              View receipt page
                            </button>
                          )}
                          <Breakdown item={r} />
                          {r.kind === 'Guide' && r.decision !== 'Declined' && (
                            <button
                              disabled={busy}
                              onClick={() => download('GuideImage', { id: r.id })}
                            >
                              Review guide screenshot
                            </button>
                          )}
                          {r.kind === 'Document' &&
                            r.decision !== 'Declined' &&
                            state.canReadScan && (
                              <button
                                disabled={busy}
                                onClick={() => download('Scan', { id: r.id })}
                              >
                                Download confidential scan
                              </button>
                            )}
                          {r.kind === 'Exchange' && r.decision === 'Approved' && (
                            <button
                              disabled={busy}
                              onClick={() => download('BatchCSV', { id: r.id })}
                            >
                              Download reviewed CSV
                            </button>
                          )}
                          {state.canExport && !!r.filingGroups?.length && (
                            <details>
                              <summary>Download by tax authority or pension administrator</summary>
                              <div className="pp-actions">
                                {r.filingGroups.map(({ kind, group }) => (
                                  <button
                                    type="button"
                                    key={kind + group}
                                    disabled={busy}
                                    onClick={() => download(kind, { id: r.id, group })}
                                  >
                                    {kind === 'PAYESchedule' ? 'PAYE' : 'Pension'} · {group} CSV
                                  </button>
                                ))}
                              </div>
                            </details>
                          )}
                          {state.canExport && r.reconciled && (
                            <details>
                              <summary>Pension provider and statutory returns</summary>
                              <button type="button" disabled={busy} onClick={() => filingBundle(r)}>
                                Download filing bundle ZIP
                              </button>
                              <p>
                                Download the reconciled schedule for the approved provider. Check
                                its current template before upload. Record the receipt in
                                Compliance.
                              </p>
                              <div className="pp-actions">
                                {['PensionExchange', 'ComplianceRegister', 'PayrollVariance'].map(
                                  (kind, i) => (
                                    <button
                                      key={kind}
                                      type="button"
                                      disabled={busy}
                                      onClick={() => download(kind, { id: r.id })}
                                    >
                                      {
                                        [
                                          'Provider schedule CSV',
                                          'Filing tracker CSV',
                                          'Parallel payroll comparison CSV',
                                        ][i]
                                      }
                                    </button>
                                  ),
                                )}
                              </div>
                            </details>
                          )}
                          {state.canExport && r.reconciled && (
                            <div className="pp-actions">
                              {[
                                'Register',
                                'Journal',
                                'Liabilities',
                                'NHFSchedule',
                                'HealthSchedule',
                                'NSITFSchedule',
                                'ITFSchedule',
                                'SupplementRegister',
                                'RemittanceEvidence',
                                'PensionDraft',
                                'FilingPack',
                                'AnnualRegister',
                                'PensionSchedule',
                                'PAYESchedule',
                              ].map((k) => (
                                <button
                                  key={k}
                                  disabled={busy}
                                  onClick={() => download(k, { id: r.id })}
                                >
                                  {k === 'PensionDraft'
                                    ? 'PayPen mandatory draft JSON'
                                    : k === 'FilingPack'
                                      ? 'Filing worksheets PDF'
                                      : k.replace(/(Schedule|Evidence|Register)$/, ' $1') + ' CSV'}
                                </button>
                              ))}
                            </div>
                          )}
                          {r.canReview && (
                            <form
                              onSubmit={(e) =>
                                submit(
                                  e,
                                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ||
                                    'Decline',
                                  r.id,
                                )
                              }
                            >
                              {reason}
                              <div className="pp-actions">
                                <button value="Approve" disabled={busy} className="pp-primary">
                                  Approve
                                </button>
                                <button value="Decline" disabled={busy}>
                                  Decline
                                </button>
                              </div>
                            </form>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {!shown.length && (
              <p>
                {area === 'Reviews'
                  ? 'No records awaiting your review.'
                  : 'No matching records. Select an available task to get started.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
