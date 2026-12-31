import { OrderTimes } from '../features/order-times';
import { SplitTotals } from '../desktop/split-totals.js';
import { ItemCountTable } from './item-count-table.js';
import { itemCounts } from './item-counts.js';
import { useMyShifts, periodLabel } from './my-shifts.js';
import { CorrectRecordedPayment } from '../features/till/recorded-method.js';
import { PeriodPicker, rangeTimes, bounds, titles, type Selection } from './report-period.js';
import { createPortal } from 'react-dom';
import { useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Printer,
  ArrowLeft,
  LockKeyhole,
  ClipboardList,
  ShoppingBasket,
  PackageSearch,
  FileText,
  CreditCard,
  Hourglass,
  FileSpreadsheet,
  FileDown,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { browserDocument } from '../features/assisted-orders/order-document.js';
import { pos } from './bridge.js';
import {
  billState,
  summaryPrintReference,
  summaryPrintKind,
  documentPdf,
  sheet,
  stamp,
  fields,
  dailyBlocks,
  heading,
  period,
  type Report,
  type ReportType,
  reportTypes,
} from './summary-document.js';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import './summary.css';

type Option = {
  propertyId: string;
  id: string;
  name: string;
  today: string;
  reportingDay?: string;
  zone: string;
  shift: boolean;
  finance: boolean;
  hotel: boolean;
  archive: { id: string; kind: string; createdAt: string }[];
};
export function canViewSummary() {
  return (
    !pos?.practice &&
    (!!currentUser()?.grants?.some((g) => g.tasks.includes('summary.read')) ||
      !!currentUser()?.roles.some((r) =>
        [
          ...ASSISTED_ORDER_ROLES,
          'accountant',
          'manager',
          'property_admin',
          'group_admin',
        ].includes(r.role),
      ))
  );
}
export function SummaryButton({
  outletId,
  propertyId,
  lastShift,
  range,
}: {
  outletId?: string;
  propertyId?: string;
  lastShift?: string;
  range?: Selection;
}) {
  const navigate = useNavigate();
  if (!canViewSummary()) return null;
  return (
    <button
      type="button"
      className="ops-button pos-summary-button"
      title="Daily, weekly and monthly summaries"
      onClick={() =>
        void navigate({ to: '/summary', search: { outletId, propertyId, lastShift, range } })
      }
    >
      <Printer size={16} /> Summary
    </button>
  );
}
const icons = {
  full: Printer,
  main: FileText,
  orders: ClipboardList,
  payments: CreditCard,
  items: ShoppingBasket,
  unsold: PackageSearch,
  pending: Hourglass,
};
function methodName(method: string) {
  return (
    (
      {
        terminal: 'POS',
        manual_pos: 'POS',
        transfer: 'Bank transfer',
        manual_transfer: 'Bank transfer',
      } as Record<string, string>
    )[method] ?? method.replaceAll('_', ' ')
  );
}
const path = '/api/v1/staff/pos-summary';
export function SummaryReport({
  site,
  propertyId,
  lastShift,
  range,
  final,
  close,
}: {
  site?: string;
  propertyId?: string;
  lastShift?: string;
  range?: Selection;
  final?: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState('auto'),
    [customFrom, setFrom] = useState(''),
    [customUntil, setUntil] = useState('');
  const [selected, choose] = useState(site ?? ''),
    [mode, scope] = useState(
      final ? 'archive' : (lastShift || range) && !site ? 'mine_all' : 'mine',
    ),
    [selection, selectPeriod] = useState<Selection>(
      !lastShift && range ? range : { kind: lastShift ? 'last_shift' : 'day' },
    ),
    [id, pick] = useState(final ?? ''),
    [busy, setBusy] = useState(false),
    [notice, note] = useState('');
  const operator = currentUser()!.id;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const opts = useQuery({
    queryKey: [path, operator, final],
    queryFn: () => api<Option[]>(path + '/options'),
    gcTime: 0,
  });
  const [pinned, pin] = useState(lastShift);
  const o = selected
    ? opts.data?.find((x) => x.id === selected)
    : opts.data?.find((x) => !propertyId || x.propertyId === propertyId);
  const last = selection.kind === 'last_shift';
  const dates = !['shift', 'archive'].includes(mode);
  const personal = mode === 'mine' || mode === 'mine_all';
  const roster = useMyShifts(personal ? o?.propertyId : undefined, operator);
  const siteSchedule = roster.data?.outlets.find((x) => x.id === o?.id);
  const current = siteSchedule?.current;

  const options = personal && selection.kind === 'day';
  const reporting = options && !!o?.reportingDay && (choice === 'auto' || choice === 'reporting');
  const selectedShift =
    options && !reporting && !roster.isError ? (choice === 'auto' ? current : null) : null;
  const from = selectedShift?.from ?? customFrom,
    until = selectedShift?.to ?? customUntil;
  const timed = !!selectedShift || choice === 'times';
  const shown = selectedShift
    ? { kind: 'day' as const, anchor: selectedShift.day }
    : reporting && !selection.anchor
      ? { ...selection, anchor: o.reportingDay }
      : selection;
  const { start, end, error } = bounds(shown, roster.data?.today ?? o?.today ?? '', 31);
  const shift = dates && selection.kind === 'day' && timed;
  const timeError = shift && (!from || !until || from === until);
  const invalid =
    (options && !reporting && choice === 'auto' && roster.isLoading) ||
    (!last && dates && !!o && !!error) ||
    timeError;
  const title = shift
    ? 'Shift summary'
    : dates
      ? (selection.kind === 'range' ? 'Date range' : titles[selection.kind]) + ' summary'
      : 'Daily summary';
  const params = new URLSearchParams({
    site: o?.id ?? '',
    print: '1',
    mode,
    ...(last
      ? { lastShift: pinned ?? 'latest' }
      : dates
        ? { start: start || o?.today || '', end: end || start || o?.today || '' }
        : {}),
    ...(dates ? rangeTimes(selection) : {}),
    ...(reporting ? { reporting: '1' } : {}),
    ...(shift ? { startTime: from, endTime: until } : {}),
    ...(mode === 'archive' ? { id: id || o?.archive[0]?.id || '' } : {}),
  });
  const q = useQuery({
    queryKey: [path, operator, params.toString()],
    enabled: !!o && !invalid,
    queryFn: async () => {
      const report = await api<Report>(path + '?' + params);
      if (last && (!report.lastShiftId || !report.timed))
        throw new Error('The server could not confirm your last shift.');
      return report;
    },
    gcTime: 0,
    retry: false,
  });
  const [detail, expand] = useState(true);
  const r = invalid ? undefined : q.data;

  const bills = new Map(r?.bills.map((b) => [b.number, b]));
  const [tab, view] = useState('overview');
  const unpaid = r?.bills.filter((bill) => (bill.due ?? 0) > 0) ?? [];
  const missingBalances = r?.bills.some((bill) => bill.due === undefined);

  const money = (n: number) =>
    (n / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  async function output(format: 'pdf' | 'xlsx' | 'print', variant: ReportType = 'full') {
    if (!r || busy) return;
    const preview = r;
    setBusy(true);
    note('');
    try {
      const issue = new URLSearchParams(params);
      if (variant === 'items') issue.set('movementDetail', '1');
      if (last) issue.set('lastShift', preview.lastShiftId!);
      const r = await api<Report>(path + '?' + issue + '&issue=' + format + '&variant=' + variant);
      if (
        last &&
        (r.lastShiftId !== preview.lastShiftId || r.from !== preview.from || r.to !== preview.to)
      )
        throw new Error('Shift changed. Refresh the preview before printing.');
      if ((shift || reporting) && !r.timed)
        throw new Error('Shift reporting requires the updated server.');
      if (dates) r.title = title;
      const bytes =
        format === 'xlsx'
          ? await sheet(r)
          : await documentPdf(r, variant, format === 'pdf' ? 'a4' : r.paper, format === 'print');
      const filename = last
        ? 'My-Last-Shift-' + r.from.slice(0, 10)
        : dates
          ? title.replaceAll(' ', '-') +
            '-' +
            start +
            '-' +
            (shift
              ? from.replace(':', '') + '-' + until.replace(':', '')
              : [end, ...Object.values(rangeTimes(selection)).map((t) => t.replace(':', ''))].join(
                  '-',
                ))
          : undefined;
      const ref =
        r.id ??
        [
          'Summary',
          r.scope,
          r.from.slice(0, 10),
          r.to.slice(0, 10),
          ...(dates && selection.kind === 'range'
            ? [selection.fromTime || 'start', selection.untilTime || 'end']
            : []),
          ...(shift ? [from.replace(':', ''), until.replace(':', '')] : []),
          ...(last ? [r.lastShiftId] : reporting ? [r.from, r.to] : []),
          operator,
        ].join('-');
      if (!pos) {
        const excel = format === 'xlsx';
        note(
          browserDocument(
            new Blob([bytes], {
              type: excel
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'application/pdf',
            }),
            (filename ?? 'Summary-' + r.from.slice(0, 10)) + (excel ? '.xlsx' : '.pdf'),
            format === 'print',
          ),
        );
        return;
      }
      note(
        format === 'print'
          ? ((await pos.print(
              bytes,
              await summaryPrintReference(ref, r.from, variant),
              r.outletId,
              operator,
              undefined,
              r.zone,
              {
                kind: summaryPrintKind(variant),
                repeat: r.marked,
                embedded: r.style?.copies,
              },
            )) ?? 'Could not confirm the hotel time zone. Retry the reprint.')
          : await pos.saveSummary(bytes, format, operator, filename),
      );
    } catch (e) {
      note(
        e instanceof Error
          ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
          : 'Check the destination before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }
  const content = (
    <>
      <header>
        <div>
          <h2>{final ? 'Till closed · Final summary' : title}</h2>
          <small>
            {o?.zone} · {r ? heading(r) : 'Loading report'}
          </small>
        </div>
        <button
          type="button"
          className="ops-button"
          disabled={busy}
          onClick={() => (final ? dialog.current?.close() : close())}
        >
          {final ? (
            <>
              <LockKeyhole size={16} /> Lock terminal
            </>
          ) : (
            <>
              <ArrowLeft size={16} /> Back
            </>
          )}
        </button>
      </header>
      {!final && o && (
        <fieldset disabled={busy} onChange={() => note('')}>
          <label>
            {mode === 'mine_all' ? 'Print from' : 'Outlet'}
            <select
              value={o.id}
              onChange={(e) => {
                choose(e.target.value);
                pin(undefined);
                if (
                  mode !== 'mine_all' ||
                  opts.data?.find((x) => x.id === e.target.value)?.propertyId !== o.propertyId
                )
                  scope('mine');
                pick('');
                setChoice('auto');
                if (!last) selectPeriod({ kind: 'day' });
              }}
            >
              {opts.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Report
            <select
              value={mode}
              onChange={(e) => {
                scope(e.target.value);
                if (last && !['mine', 'mine_all'].includes(e.target.value)) {
                  pin(undefined);
                  selectPeriod({ kind: 'day' });
                }
                setChoice('auto');
                pick('');
              }}
            >
              <option value="mine">My activity</option>
              {(mode === 'mine_all' ||
                (opts.data?.filter((x) => x.propertyId === o.propertyId).length ?? 0) > 1) && (
                <option value="mine_all">All my outlets</option>
              )}
              {o.shift && <option value="shift">My open till</option>}
              {o.finance && <option value="outlet">Whole outlet</option>}
              {o.hotel && <option value="hotel">Whole hotel</option>}
              {!!o.archive.length && <option value="archive">Final reports</option>}
            </select>
          </label>
          {dates && (
            <PeriodPicker
              times
              label="Summary"
              value={shown}
              today={roster.data?.today ?? o.today}
              limit={31}
              options={
                personal
                  ? ['last_shift', 'day', 'week', 'month', 'range']
                  : ['day', 'week', 'month', 'range']
              }
              change={(s) => {
                pin(undefined);
                selectPeriod(s);
                setChoice(s.kind === 'day' && personal && o.reportingDay ? 'reporting' : 'day');
              }}
            />
          )}
          {dates && selection.kind === 'day' && (
            <div className="shift-period">
              <label>
                Shift period
                <select
                  value={
                    reporting
                      ? 'reporting'
                      : selectedShift
                        ? choice
                        : choice === 'times'
                          ? 'times'
                          : 'day'
                  }
                  onChange={(e) => {
                    if (e.target.value === 'last_shift') {
                      pin(undefined);
                      selectPeriod({ kind: 'last_shift' });
                      setChoice('day');
                      return;
                    }
                    if (reporting) selectPeriod(shown);
                    if (selectedShift) {
                      selectPeriod(shown);
                      setFrom(from);
                      setUntil(until);
                    }
                    setChoice(e.target.value);
                  }}
                >
                  {options && o.reportingDay && (
                    <option value="reporting">Daily Summary period</option>
                  )}
                  {options && !o.reportingDay && current && !roster.isError && (
                    <option value="auto">My current shift</option>
                  )}
                  {options && <option value="last_shift">My Last Shift</option>}
                  <option value="day">Full day</option>
                  <option value="times">Choose shift times</option>
                </select>
              </label>
              {reporting && r && (
                <small>
                  {stamp(r.from, r.zone)} – {stamp(r.to, r.zone)}
                  {mode === 'mine_all' ? ' · Same period across all my outlets' : ''}
                </small>
              )}
              {selectedShift && (
                <small>
                  {periodLabel(selectedShift)} · {selectedShift.source}
                  {mode === 'mine_all' ? ' · Same period across all my outlets' : ''}
                </small>
              )}
              {options && roster.isError && (
                <small>Schedule unavailable. Check the period before printing.</small>
              )}
              {options && !!siteSchedule?.ambiguous.length && (
                <small>Review schedule dates in My shifts.</small>
              )}
              {options && !selectedShift && siteSchedule?.off.includes(start) && (
                <small>Scheduled day off</small>
              )}
              {shift && !selectedShift && (
                <>
                  <label>
                    Start time
                    <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
                  </label>
                  <label>
                    End time
                    <input type="time" value={until} onChange={(e) => setUntil(e.target.value)} />
                  </label>
                  <small>
                    {timeError
                      ? 'Choose two different times.'
                      : (until < from ? 'Ends the next day. ' : '') +
                        'The end time belongs to the next shift.'}
                  </small>
                </>
              )}
            </div>
          )}
          {mode === 'archive' && (
            <label>
              Closeout
              <select value={id || o.archive[0]?.id} onChange={(e) => pick(e.target.value)}>
                {o.archive.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.kind} · {stamp(x.createdAt, o.zone)} · {x.id.slice(-5)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
      )}
      <nav className="report-view" aria-label="Report sections">
        {Object.entries({
          overview: 'Overview',
          pending: 'Pending payment / Not paid',
          items: 'Items sold',
          unsold: 'Items not sold',
          transactions: 'Orders & payments',
        }).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => view(key)}>
            {label}
          </button>
        ))}
        <label className="summary-preview">
          <input type="checkbox" checked={detail} onChange={(e) => expand(e.target.checked)} />
          Include transactions in PDF
        </label>
      </nav>
      <div className="daily-scroll" key={tab + params.toString()}>
        {timeError ? (
          <p role="status">Enter the shift start and end in hotel time.</p>
        ) : invalid ? null : q.isError || opts.isError ? (
          <p role="alert">
            {q.error?.message ?? 'Summary unavailable.'}{' '}
            <button type="button" onClick={() => void (o ? q.refetch() : opts.refetch())}>
              Retry
            </button>
          </p>
        ) : !r ? (
          <p>{opts.data && !o ? 'No eligible outlets' : 'Preparing summary…'}</p>
        ) : (
          <>
            <strong>
              {r.property} · {r.outlet} · {r.operator ?? 'All operators'} · {r.currency}
            </strong>
            <p>
              {period(r)} · Issued {stamp(r.issued, r.zone)} · {r.paper}
            </p>
            {tab === 'overview' && (
              <>
                {!r.daily && <SplitTotals bills={r.bills} money={money} />}
                <SummaryGroups report={r} money={money} />
                <p>
                  {r.operator
                    ? 'Your orders and the payments you recorded are counted separately. '
                    : ''}
                  {r.timed && new Date(r.to) > new Date(r.issued)
                    ? 'Shift in progress. Figures are current as of issue time. '
                    : ''}
                  The Not Paid report shows balances still due for orders placed in this period. For
                  handover across dates, use Till → Handover. Room postings are separate from
                  receipts. Refunds follow the original capture. Item values and taxes are before
                  bill credits.
                </p>
              </>
            )}
            {tab === 'pending' &&
              (missingBalances ? (
                <p role="status">
                  This earlier report has no saved balances. Run a fresh summary for this period.
                </p>
              ) : !unpaid.length ? (
                <p role="status">No outstanding payments in this period.</p>
              ) : (
                <>
                  <div className="pending-total">
                    <strong>
                      {unpaid.length} unpaid {unpaid.length === 1 ? 'order' : 'orders'}
                    </strong>
                    <strong>
                      Balance due · {r.currency}{' '}
                      {money(unpaid.reduce((sum, b) => sum + (b.due ?? 0), 0))}
                    </strong>
                  </div>
                  <table aria-label="Pending payments">
                    <thead>
                      <tr>
                        <th>Order / record ID</th>
                        <th>Destination</th>
                        <th>Time</th>
                        <th>Order total</th>
                        <th>Balance due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unpaid.map((b) => (
                        <tr key={b.number}>
                          <td>
                            <strong>{b.number}</strong>
                            {b.dailyNumber && <small>Record ID: {b.dailyNumber}</small>}
                            {b.split && (
                              <small>
                                From {b.splitSource || 'unknown origin'}
                                {b.orderedBy && ' · Ordered by ' + b.orderedBy}
                              </small>
                            )}
                          </td>
                          <td>{b.destination || b.outlet || '—'}</td>
                          <td>
                            <OrderTimes order={{ ...b, placedAt: b.at }} zone={r.zone} />
                          </td>
                          <td>{money(b.amount)}</td>
                          <td>
                            <strong>{money(b.due ?? 0)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ))}
            {tab === 'items' && (
              <ItemCountTable
                zone={r.zone}
                key={JSON.stringify([r.id, r.outletId, r.from, r.to, r.operator, r.issued])}
                items={r.items}
                money={money}
              />
            )}
            {tab === 'unsold' &&
              (!r.unsoldItems ? (
                <p>Stock verification is unavailable for this saved report.</p>
              ) : !r.unsoldItems.length ? (
                <p>No unsold stock recorded for this selection.</p>
              ) : (
                <ItemCountTable
                  zone={r.zone}
                  key={JSON.stringify([r.id, r.outletId, r.from, r.to, r.operator, r.issued])}
                  unsold
                  items={r.unsoldItems}
                  money={money}
                />
              ))}
            {tab === 'transactions' && (
              <>
                {!r.bills.length && !r.receipts.length ? (
                  <p>No orders or payments in this period.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Order / payment</th>
                        <th>Type &amp; balance</th>
                        <th>Time</th>
                        <th>Status or method</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...r.bills, ...r.receipts].map((c, i) => {
                        const bill = 'status' in c ? c : bills.get(c.number);
                        const state = bill && billState(bill);
                        const type =
                          'status' in c
                            ? c.number.startsWith('Request ')
                              ? 'Request'
                              : 'Order'
                            : c.method === 'Room'
                              ? 'Room posting'
                              : c.amount < 0
                                ? c.method === 'Payout'
                                  ? 'Payout'
                                  : 'Refund'
                                : 'Payment';
                        return (
                          <tr key={i}>
                            <td>
                              <strong>{c.number}</strong>
                              {c.dailyNumber && (
                                <small>
                                  <span className="record-label">Record ID:</span> {c.dailyNumber}
                                </small>
                              )}
                              {bill && (
                                <small>
                                  {[bill.destination, bill.outlet].filter(Boolean).join(' · ')}
                                </small>
                              )}
                            </td>
                            <td>
                              <div className="summary-labels">
                                <span data-label={type}>{type}</span>
                                {state && <span data-label={state}>{state}</span>}
                                {bill?.split && (
                                  <span data-label="Split">
                                    Split from {bill.splitSource || 'unknown origin'}
                                    {bill.orderedBy && ' · Ordered by ' + bill.orderedBy}
                                  </span>
                                )}
                                {bill?.breakfast && <span data-label="Breakfast">Breakfast</span>}
                              </div>
                              {'status' in c && !!c.due && <small>Due {money(c.due)}</small>}
                            </td>
                            <td>{stamp(c.at, r.zone)}</td>
                            <td>
                              {'status' in c ? (
                                <span className="summary-method">
                                  {c.status.replaceAll('_', ' ')}
                                </span>
                              ) : (
                                <>
                                  <span className="summary-method">{methodName(c.method)}</span>{' '}
                                  {c.correctionOutlet && o && mode !== 'archive' && (
                                    <CorrectRecordedPayment
                                      key={c.correctionOutlet + c.number}
                                      propertyId={o.propertyId}
                                      outletId={c.correctionOutlet}
                                      number={c.number}
                                    />
                                  )}
                                </>
                              )}
                            </td>
                            <td>{money(c.amount)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </>
        )}
      </div>
      <footer>
        {notice && <p role="status">{notice}</p>}
        {(Object.keys(reportTypes) as ReportType[]).map((variant) => {
          const Icon = icons[variant];
          return (
            <button
              type="button"
              className="ops-button"
              data-action={variant}
              title={'Print ' + reportTypes[variant]}
              key={variant}
              disabled={
                busy ||
                !r ||
                q.isError ||
                q.isFetching ||
                (variant === 'unsold' && !r.unsoldItems) ||
                (variant === 'pending' && missingBalances)
              }
              onClick={() => void output('print', variant)}
            >
              <Icon size={18} />
              {reportTypes[variant]}
            </button>
          );
        })}
        {(['xlsx', 'pdf'] as const).map((f) => (
          <button
            type="button"
            className="ops-button"
            data-action={f}
            key={f}
            disabled={busy || !r || q.isError || q.isFetching}
            onClick={() => void output(f, f === 'pdf' && !detail ? 'main' : 'full')}
          >
            {f === 'xlsx' ? (
              <>
                <FileSpreadsheet size={18} />
                Excel
              </>
            ) : (
              <>
                <FileDown size={18} />
                PDF
              </>
            )}
          </button>
        ))}
      </footer>
    </>
  );
  if (!final)
    return (
      <main className="daily-summary summary-page" aria-label={title}>
        {content}
      </main>
    );
  return createPortal(
    <dialog
      ref={dialog}
      className="daily-summary"
      aria-label={title}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={close}
    >
      {content}
    </dialog>,
    document.body,
  );
}

function SummaryGroups({ report, money }: { report: Report; money: (n: number) => string }) {
  const units = itemCounts(report.items).totals;
  const groups = new Map<string, [string, string][]>();
  let title = 'Combined sales';
  const heads = new Map<string, string>();
  const footers = new Map<string, string>();
  for (const b of dailyBlocks(report)) {
    groups.set(
      b.title,
      b.lines.length ? b.lines.map(([n, v]) => [n, money(v)]) : [['No orders', '']],
    );
    if (b.total !== undefined) {
      heads.set(b.title, b.next ? money(b.total) : report.currency);
      if (!b.next) footers.set(b.title, money(b.total));
    }
  }
  const entries = fields(report);
  for (const [label, value] of report.daily
    ? entries.slice(entries.findIndex(([n]) => n === 'Cash collected'))
    : entries) {
    if (label.startsWith('Executive ')) title = 'Executive';
    if (label === 'Cash collected') title = 'Collections';
    if (label === 'Opening float') title = 'Till';
    const rows = groups.get(title) ?? [];
    rows.push([label, money(value)]);
    groups.set(title, rows);
  }
  groups.set('Order activity', [
    ['Orders', String(report.totals.orders)],
    ['Regular units', String(units.regular)],
    ['Executive units', String(units.executive)],
    ['Total units', String(units.total)],
    ['Cancelled / void', String(report.totals.cancelled)],
  ]);
  return (
    <div className="summary-groups">
      {[...groups].map(([name, rows]) => (
        <section className="summary-group" key={name}>
          <h3 style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            {name}
            <span>{heads.get(name)}</span>
          </h3>
          <dl>
            {rows.map(([label, value]) => (
              <div
                key={label}
                data-total={[
                  'Total sales',
                  'Outstanding',
                  'Net collected',
                  'Total units',
                  'Variance',
                ].includes(label)}
              >
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            {footers.has(name) && (
              <div className="summary-box-total">
                <dt>TOTAL</dt>
                <dd>{footers.get(name)}</dd>
              </div>
            )}
          </dl>
        </section>
      ))}
    </div>
  );
}
