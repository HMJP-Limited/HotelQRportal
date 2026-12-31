import { OutletPrintRules } from './outlet-print-rules.js';
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Check,
  Download,
  Printer,
  RotateCcw,
  FileText,
  ArrowUpRight,
  SlidersHorizontal,
  ShieldCheck,
} from 'lucide-react';
import {
  PRINT_CATALOGUE,
  RECEIPT_PAPERS,
  fixedSheet,
  standardStyle,
  type PrintKind,
  type PrintStyle,
  type ReceiptPaper,
  type ReceiptPrintSettings,
  autoDefaults,
} from '@hotelqr/contracts';
import { adminPages, type OwnerSection } from './administration/navigation-data.js';
import { ownerApi, ownerBlob } from './api.js';
import './print-management.css';
const Preview = lazy(() =>
  import('./receipt-pdf-preview.js').then((m) => ({ default: m.ReceiptPdfPreview })),
);
const groups: Record<string, PrintKind[]> = {
  'printing/receipts': ['sales', 'check', 'combined', 'refund', 'digital', 'vat', 'folio'],
  'printing/stations': ['kot', 'bot'],
  'printing/delivery': ['dispatch', 'room'],
  'printing/cashier': ['summary', 'sales', 'refund', 'combined', 'check'],
  'printing/financial': ['reconciliation', 'folio', 'vat', 'summary'],
  'printing/inventory': ['receive', 'transfer', 'count', 'waste'],
  'printing/designer': Object.keys(PRINT_CATALOGUE) as PrintKind[],
};
type Entry<T> = { revision: number; changedAt: string | null; style: T };
type Auto = typeof autoDefaults;
type Data = {
  settings: ReceiptPrintSettings;
  templates: (Entry<PrintStyle> & { kind: PrintKind })[];
  automatic: Entry<Auto>;
};
type Row = {
  id: string;
  title: string;
  at: string;
  ref?: string;
  status?: string;
  attempts?: number;
  reprint?: boolean;
};
const instructions: Record<PrintKind, string> = {
  sales: 'For confirmed payments. Split tenders and any remaining balance appear automatically.',
  check: 'An itemised bill before payment. Only available while a balance is due.',
  combined:
    'A single table bill with every open round, credits, previous payments and the amount due.',
  digital: 'An A4 copy with item details and payment times, suitable for sharing with the guest.',
  vat: 'The live invoice requires verified supplier and buyer details and a current cleared or reported invoice. The sample has no tax validity.',
  refund: 'Shows confirmed refunds and the remaining transaction value.',
  folio: 'A4 stay statement with rooms, deposits, posted charges and any credit or balance.',
  kot: 'Only kitchen items, quantities, preparation notes and available allergy warnings. No prices.',
  bot: 'Only bar items, quantities, drink options and service instructions. No prices.',
  dispatch: 'A handover slip with the destination and an item checklist for delivery.',
  room: 'Room deliveries with item quantities, instructions and a signature line.',
  summary: 'Daily totals, payment methods, item counts and detailed order and payment tables.',
  reconciliation:
    'Internal A4 report with captures, provider references and matched settlement lines. Finance access required.',
  receive: 'A stock receipt with quantities before and after the delivery.',
  transfer: 'A transfer slip showing the source and receiving location.',
  count: 'A record of the count and change in stock at the time of adjustment.',
  waste: 'A stock write-off with the quantity removed and the recorded reason.',
};
const events: { key: keyof Auto; title: string; help: string }[] = [
  {
    key: 'sales',
    title: 'Sales receipt',
    help: 'After a confirmed payment on an approved Windows till using the automatic XP-80 queue.',
  },
  {
    key: 'kitchen',
    title: 'Kitchen order ticket',
    help: 'On release of a food order to a configured kitchen printer.',
  },
  {
    key: 'bar',
    title: 'Bar order ticket',
    help: 'On release of a drinks order to a configured bar printer.',
  },
];
function readable(e: unknown) {
  return e instanceof Error ? e.message : 'Could not load this document.';
}
function openPdf(blob: Blob, name: string, download = false) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  a.target = '_blank';
  if (download) a.download = name + '.pdf';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
async function sampleSummary(base: string, style: PrintStyle, paper: ReceiptPaper) {
  const [{ documentPdf }, header] = await Promise.all([
    import('../../staff/src/desktop/summary-document.js'),
    ownerApi<{ property: string; zone: string; currency: string; logo?: string; design: string }>(
      base + '/summary-header',
    ),
  ]);
  const at = '2026-12-01T10:15:00Z',
    number = 'SAMPLE-001',
    amount = 550000;
  const bytes = await documentPdf(
    {
      ...header,
      property: 'SAMPLE · ' + header.property,
      style: { ...style, copies: 1 },
      paper,
      kind: 'X',
      scope: 'day',
      operator: 'Sample cashier',
      outlet: 'Restaurant',
      outletId: 'sample',
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-02T00:00:00Z',
      issued: at,
      totals: {
        orders: 1,
        cancelled: 0,
        sales: amount,
        vat: 34884,
        service: 50000,
        credits: 0,
        outstanding: 0,
        cash: 300000,
        transfer: 0,
        terminal: 250000,
        online: 0,
        room: 0,
        payout: 0,
        refunded: 0,
        net: amount,
      },
      items: [{ name: 'Grilled vegetables', qty: 2, amount: 500000 }],
      bills: [{ number, at, amount, status: 'delivered' }],
      receipts: [
        { number, at, method: 'cash', amount: 300000 },
        { number, at, method: 'terminal', amount: 250000 },
      ],
    },
    true,
  );
  return new Blob([bytes], { type: 'application/pdf' });
}
function Guard({ dirty }: { dirty: boolean }) {
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: Event) => {
      if (e.type === 'beforeunload' || !confirm('Discard unsaved print settings?'))
        e.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    window.addEventListener('hotelqr:before-admin-navigation', ask);
    return () => {
      window.removeEventListener('beforeunload', ask);
      window.removeEventListener('hotelqr:before-admin-navigation', ask);
    };
  }, [dirty]);
  return null;
}
function Records({ base, kind }: { base: string; kind?: PrintKind }) {
  const [rows, set] = useState<Row[]>(),
    [msg, tell] = useState(''),
    [q, search] = useState(''),
    [filter, show] = useState(''),
    [version, reload] = useState(0);
  useEffect(() => {
    let active = true;
    set(undefined);
    tell('');
    const t = setTimeout(
      () =>
        ownerApi<Row[]>(
          base + (kind ? '/records/' + kind + '?q=' + encodeURIComponent(q) : '/history'),
        )
          .then((r) => {
            if (active) set(r);
          })
          .catch((e) => {
            if (active) tell(readable(e));
          }),
      180,
    );
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [base, kind, kind ? q : '', version]);
  const matches = rows?.filter(
    (r) =>
      kind ||
      ((!filter ||
        (filter === 'repeat' ? r.reprint || Number(r.attempts) > 1 : r.status === filter)) &&
        [r.title, r.ref].join(' ').toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <article className="pm-card">
      <div className="pm-title">
        <h2>{kind ? 'Print a saved record' : 'Recent activity'}</h2>
        <button onClick={() => reload((v) => v + 1)}>Refresh</button>
      </div>
      <p>
        {kind
          ? 'Up to 50 matching records from this hotel.'
          : 'Latest 200 events. Generated means a PDF was created. Submitted means Windows accepted the job. Check physical output before retrying.'}
      </p>
      <div className="pm-row">
        <input
          type="search"
          aria-label="Search records"
          placeholder={
            kind
              ? groups['printing/inventory']!.includes(kind)
                ? 'Search movement reason'
                : 'Search order number'
              : 'Search document or reference'
          }
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {!kind && (
          <select
            aria-label="Filter activity"
            value={filter}
            onChange={(e) => show(e.target.value)}
          >
            <option value="">All events</option>
            <option value="repeat">Reprints and retries</option>
            {[
              'generated',
              'prepared',
              'submitted',
              'printed',
              'pending',
              'printing',
              'suppressed',
              'failed',
              'dlq',
              'unconfirmed',
            ].map((k) => (
              <option key={k} value={k}>
                {k === 'dlq' ? 'Needs review' : k}
              </option>
            ))}
          </select>
        )}
      </div>
      {msg && <p role="alert">{msg}</p>}
      {!rows && !msg ? (
        <p>Loading records…</p>
      ) : !matches?.length ? (
        <p>No matching records.</p>
      ) : (
        <div className="pm-scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Document</th>
                {!kind && <th>Reference</th>}
                <th>{kind ? 'PDF' : 'Event'}</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((r) => (
                <tr key={r.id}>
                  <td>
                    {new Date(r.at).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td>{r.title}</td>
                  {!kind && <td>{r.ref}</td>}
                  <td>
                    {kind ? (
                      <button
                        onClick={async () => {
                          try {
                            openPdf(
                              await ownerBlob(base + '/records/' + kind + '/' + r.id + '/pdf'),
                              kind,
                            );
                          } catch (e) {
                            tell(readable(e));
                          }
                        }}
                      >
                        Open PDF
                      </button>
                    ) : (
                      <span
                        className="pm-state"
                        data-bad={['dlq', 'failed', 'unconfirmed'].includes(r.status ?? '')}
                      >
                        {r.status === 'dlq' ? 'Needs review' : r.status}
                        {r.reprint ? ' · Reprint' : ''}
                        {Number(r.attempts) > 1 ? ' · ' + r.attempts + ' attempts' : ''}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
export function PrintManagement(props: Parameters<typeof TemplatePanel>[0]) {
  return props.page === 'printing/rules' ? (
    <OutletPrintRules propertyId={props.propertyId} />
  ) : (
    <TemplatePanel {...props} />
  );
}
function TemplatePanel({
  propertyId,
  page,
  navigate,
}: {
  propertyId: string;
  page: string;
  navigate: (s: OwnerSection) => void;
}) {
  const base = '/api/v1/admin/properties/' + propertyId + '/print-management',
    kinds = groups[page] ?? [],
    isAuto = page === 'printing/automatic',
    history = page === 'printing/history';
  const [data, setData] = useState<Data>(),
    [kind, choose] = useState<PrintKind>(kinds[0] ?? 'sales'),
    [draft, edit] = useState<PrintStyle>(),
    [auto, toggle] = useState<Auto>(),
    [busy, working] = useState(false),
    [error, fail] = useState(''),
    [note, tell] = useState(''),
    [preview, display] = useState<Blob>(),
    [problem, warn] = useState(''),
    [reload, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    fail('');
    ownerApi<Data>(base)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) fail(readable(e));
      });
    return () => {
      active = false;
    };
  }, [base, reload]);
  const entry = data?.templates.find((t) => t.kind === kind),
    style = draft ?? entry?.style,
    eventsStyle = auto ?? data?.automatic.style;
  const paper = style?.paper ?? data?.settings.paper,
    dirty =
      JSON.stringify(isAuto ? eventsStyle : style) !==
      JSON.stringify(isAuto ? data?.automatic.style : entry?.style);
  const station = kind === 'kot' || kind === 'bot',
    records =
      groups['printing/inventory']!.includes(kind) || groups['printing/delivery']!.includes(kind);
  useEffect(() => {
    display(undefined);
    warn('');
    if (isAuto || history || !style || !paper) return;
    let active = true;
    const timer = setTimeout(() => {
      const promise =
        kind === 'summary'
          ? sampleSummary(base, style, paper)
          : ownerBlob(base + '/preview.pdf', {
              method: 'POST',
              body: JSON.stringify({ kind, style }),
            });
      promise
        .then((b) => {
          if (active) display(b);
        })
        .catch((e) => {
          if (active) warn(readable(e));
        });
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [base, kind, style, paper, isAuto, history]);
  function clear() {
    edit(undefined);
    toggle(undefined);
    tell('');
    fail('');
  }
  function switchKind(k: PrintKind) {
    if (k !== kind && (!dirty || confirm('Discard unsaved print settings?'))) {
      clear();
      choose(k);
    }
  }
  function patch(v: Partial<PrintStyle>) {
    if (style) edit({ ...style, ...v });
    tell('');
    fail('');
  }
  async function save() {
    working(true);
    tell('');
    fail('');
    try {
      const item = isAuto ? data!.automatic : entry!;
      const updated = await ownerApi<Data>(base, {
        method: 'PUT',
        body: JSON.stringify({
          revision: item.revision,
          draft: { kind: isAuto ? 'automatic' : kind, style: isAuto ? eventsStyle : style },
        }),
      });
      setData(updated);
      clear();
      tell('Saved for this hotel. New documents will use these settings.');
    } catch (e) {
      fail(readable(e));
    } finally {
      working(false);
    }
  }
  return (
    <div className="pm">
      <Guard dirty={dirty} />
      <header className="pm-hero">
        <div>
          <span>Print &amp; Document Management</span>
          <h1>{adminPages[page as keyof typeof adminPages]}</h1>
        </div>
        <button onClick={() => navigate('settings/printers')}>
          <Printer size={16} /> Printer Management <ArrowUpRight size={15} />
        </button>
      </header>
      {error && (
        <div role="alert">
          {error}{' '}
          <button
            onClick={() => {
              if (!dirty || confirm('Discard your changes and reload?')) {
                clear();
                refresh((x) => x + 1);
              }
            }}
          >
            Reload
          </button>
        </div>
      )}
      {history ? (
        <Records base={base} />
      ) : !data || !entry || !style || !eventsStyle || !paper ? (
        !error && <div className="pm-loading" role="status" aria-label="Loading settings" />
      ) : (
        <>
          {isAuto ? (
            <article className="pm-card">
              <h2>Automatic events</h2>
              <p>
                Applies to new events across this hotel. Existing queue entries and manual printing
                are unchanged.
              </p>
              {events.map((e) => (
                <label key={e.key} className="pm-switch">
                  <span>
                    {e.title}
                    <small>{e.help}</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={eventsStyle[e.key]}
                    disabled={busy}
                    onChange={() => {
                      toggle({ ...eventsStyle, [e.key]: !eventsStyle[e.key] });
                      tell('');
                    }}
                  />
                </label>
              ))}
              <p>
                Set the destination for each outlet in Printer Management. Turning on an event does
                not create a printer connection.
              </p>
            </article>
          ) : (
            <>
              <div className="pm-pick">
                <FileText size={19} />
                <label htmlFor="pm-select">Document</label>
                <select
                  id="pm-select"
                  disabled={busy}
                  value={kind}
                  onChange={(e) => switchKind(e.target.value as PrintKind)}
                >
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {PRINT_CATALOGUE[k]}
                    </option>
                  ))}
                </select>
                <span className="pm-state">
                  {entry.revision ? 'Custom · v' + entry.revision : 'Hotel defaults'}
                </span>
                <button onClick={() => navigate('settings/receipts')}>
                  <SlidersHorizontal size={15} /> Paper &amp; receipt designs
                </button>
              </div>
              <div className="pm-grid">
                <div className="pm-stack">
                  <article className="pm-card">
                    <div className="pm-title">
                      <h2>{PRINT_CATALOGUE[kind]}</h2>
                      <button disabled={busy} onClick={() => patch(standardStyle(kind))}>
                        <RotateCcw size={14} /> Reset
                      </button>
                    </div>
                    <p>{instructions[kind]}</p>
                    <fieldset disabled={busy}>
                      <legend>Paper and layout</legend>
                      <div className="pm-fields">
                        <label>
                          Paper size
                          <select
                            disabled={fixedSheet(kind)}
                            value={style.paper ?? ''}
                            onChange={(e) =>
                              patch({ paper: (e.target.value as ReceiptPaper) || null })
                            }
                          >
                            <option value="">Hotel default · {data.settings.paper}</option>
                            {Object.entries(RECEIPT_PAPERS).map(([v, p]) => (
                              <option key={v} value={v}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {kind === 'check' ? 'Other print channels' : 'Print copies'}
                          {kind === 'check' && (
                            <small>
                              Staff POS and web print two original checks for the guest and service
                              unit. Reprints use one copy.
                            </small>
                          )}
                          <select
                            value={style.copies}
                            onChange={(e) => patch({ copies: Number(e.target.value) })}
                          >
                            {[1, 2, 3].map((n) => (
                              <option key={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Text size
                          <select
                            value={style.font}
                            onChange={(e) => patch({ font: e.target.value as PrintStyle['font'] })}
                          >
                            <option value="standard">Standard</option>
                            <option value="large">Large</option>
                          </select>
                        </label>
                        <label>
                          Line spacing
                          <select
                            value={style.spacing}
                            onChange={(e) =>
                              patch({ spacing: e.target.value as PrintStyle['spacing'] })
                            }
                          >
                            <option value="tight">Compact</option>
                            <option value="normal">Normal</option>
                            <option value="relaxed">Relaxed</option>
                          </select>
                        </label>
                      </div>
                      <small>
                        Copies apply to direct print jobs. Sample and guest downloads contain one
                        copy.
                      </small>
                      {station && (
                        <small>
                          Station printers use text tickets. Logo and contact details apply to PDF
                          tickets only.
                        </small>
                      )}
                    </fieldset>
                    <fieldset disabled={busy}>
                      <legend>Content</legend>
                      {(['logo', 'contact', 'staff'] as const).map((f) =>
                        kind === 'summary' && f === 'contact' ? null : (
                          <label className="pm-switch" key={f}>
                            <span>
                              {
                                {
                                  logo: 'Hotel logo',
                                  contact: 'Hotel address and enabled contacts',
                                  staff: 'Staff name',
                                }[f]
                              }
                            </span>
                            <input
                              type="checkbox"
                              role="switch"
                              checked={style[f]}
                              onChange={() => patch({ [f]: !style[f] })}
                            />
                          </label>
                        ),
                      )}
                      <label>
                        Footer message
                        <input
                          value={style.footer}
                          placeholder="Leave blank for no footer"
                          maxLength={120}
                          onChange={(e) => patch({ footer: e.target.value })}
                        />
                      </label>
                      <small>
                        Payment totals, tax identifiers and safety warnings stay on applicable
                        documents.
                      </small>
                    </fieldset>
                  </article>
                  {records && <Records base={base} kind={kind} key={kind} />}
                </div>
                <aside className="pm-card pm-proof">
                  <div className="pm-title">
                    <h2>Live preview</h2>
                    <span className="pm-state">{RECEIPT_PAPERS[paper].label}</span>
                  </div>
                  <div className="pm-paper">
                    {problem ? (
                      <p role="alert">{problem}</p>
                    ) : preview ? (
                      <Suspense fallback={<div className="pm-loading" />}>
                        <Preview blob={preview} label={PRINT_CATALOGUE[kind] + ' preview'} />
                      </Suspense>
                    ) : (
                      <div className="pm-loading" />
                    )}
                  </div>
                  <div className="pm-actions">
                    <button
                      disabled={!preview}
                      onClick={() => openPdf(preview!, kind + '-sample', true)}
                    >
                      <Download size={15} /> Sample PDF
                    </button>
                    <button disabled={!preview} onClick={() => openPdf(preview!, kind + '-test')}>
                      <Printer size={15} /> Test print
                    </button>
                  </div>
                  <small>
                    Test print opens a sample PDF. Choose Print in the viewer and use actual size.
                  </small>
                </aside>
              </div>
            </>
          )}
          <footer className="pm-card">
            <span role="status">
              <ShieldCheck size={17} />
              {note || (dirty ? 'Unsaved changes' : 'Saved settings')}
            </span>
            <button disabled={busy || !dirty} onClick={clear}>
              Discard
            </button>
            <button className="pm-save" disabled={busy || !dirty} onClick={save}>
              <Check size={16} />
              {busy ? 'Saving…' : isAuto ? 'Save events' : 'Save template'}
            </button>
          </footer>
        </>
      )}
    </div>
  );
}
