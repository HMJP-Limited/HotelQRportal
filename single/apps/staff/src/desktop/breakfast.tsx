import { OrderTimes } from '../features/order-times';
import { BreakfastAnalytics } from './breakfast-analytics.js';
import { cashierAccess } from '@hotelqr/contracts';
import { serviceReasons } from './service-reasons.js';
import { ReasonField } from '@hotelqr/report-ui';
import {
  ServiceButtons,
  useBilling,
  settlement,
  BillingChoice,
  resultText,
  type Settlement,
  ExtraFields,
  BillLines,
  serviceTotal,
  type Rates,
  type ServiceLine,
} from './breakfast-services.js';
import { type BreakfastReport, reportSections } from './breakfast-summary.js';
import { createPortal } from 'react-dom';
import { BreakfastBatch } from './breakfast-batch.js';
import { PeriodPicker, bounds, titles, type Selection } from './report-period.js';
import type { BreakfastPeriod, ExceptionsReport } from './breakfast-document.js';
import { pos } from './bridge.js';
import { browserDocument } from '../features/assisted-orders/order-document.js';
import { useRef, useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  ArrowLeft,
  Square,
  SquareCheck,
  ListChecks,
  X,
  CalendarDays,
  ChevronRight,
  Coffee,
  ExternalLink,
  FileText,
  History,
  CheckCircle2,
  PencilLine,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import { usePosConnection } from './connection.js';
import './breakfast.css';

const labels = {
  waiting: 'Waiting',
  pending: 'Needs approval',
  requested: 'Requested',
  ready: 'Ready',
  served: 'Served',
  declined: 'Declined',
  missed: 'No-show',
};
type Status = keyof typeof labels;
type Mode = 'restaurant' | 'delivery';
type Person = {
  scheduled?: boolean;
  pending?: boolean;
  guest: string;
  own?: boolean;
  assigned?: boolean;
  stage?: string;
  instructions?: string;
  decision?: string;
  correction?: { own: boolean; reason?: string };
  status: Status;
  mode?: Mode;
  meal?: string;
  orderId?: string;
  extraOrderIds?: string[];
  at: string;
};
type Room = {
  id: string;
  number: string;
  floor?: string | null;
  revision: number;
  people: Person[] | null;
  activeStay: boolean;
  changed: boolean;
  staff?: string;
  updatedAt?: string;
};
export type Board = {
  analytics?: boolean;
  reportId?: string;
  policy: {
    revision: number;
    start: string;
    end: string;
    inHours: boolean;
    extras: string;
    freeExtras: number;
    approveLimit: number;
    corrections: string;
    multiUnit: boolean;
    delivery: boolean;
    independentPayment: boolean;
    requirePreparation: boolean;
    requireClaim: boolean;
    alertMinutes: number;
  };
  closedAt: string | null;
  propertyName: string;
  logo?: string;
  design?: string;
  style?: import('@hotelqr/contracts').PrintStyle;
  paper: string;
  reportOutlet?: string;
  paymentOutlet?: string;
  canAmendHistory?: boolean;
  canRecord?: boolean;
  canCorrect?: boolean;
  day: string;
  today: string;
  zone: string;
  deliveryMinor: number;
  prices?: Rates;
  canPrice?: boolean;
  executiveDirect?: boolean;
  beneficiaries?: { id: string; name: string }[];
  methods: string[];
  rights: Record<
    | 'identity'
    | 'financial'
    | 'close'
    | 'afterHours'
    | 'audit'
    | 'view'
    | 'occupancy'
    | 'guests'
    | 'approve'
    | 'requests'
    | 'prepare'
    | 'delivery'
    | 'payment'
    | 'correct'
    | 'reports',
    boolean
  >;
  outlet: string | null;
  rooms: Room[];
  bills: (import('../features/assisted-orders/reassign.js').Assignment & {
    id: string;
    number: string;
    placedAt?: string;
    dailyNumber?: string;
    outletId?: string;
    ownDelivery: boolean;
    executivePending?: boolean;
    financialRevision: number;
    due: number;
    paymentState?: 'paid' | 'pending' | 'partial' | 'no_charge' | 'owner' | null;
    collected?: Record<'pos' | 'cash' | 'transfer' | 'online' | 'room' | 'credits', number>;
    lines?: ServiceLine[];
    gross?: number;
    total: number;
    quantity: number;
    status: string;
    method: string;
  })[];
};
export type Command = {
  settlement?: Settlement;
  action:
    | 'claim'
    | 'fail'
    | 'accept'
    | 'prepare'
    | 'reject'
    | 'confirmReset'
    | 'denyReset'
    | 'register'
    | 'add'
    | 'approve'
    | 'request'
    | 'serve'
    | 'recordPastService'
    | 'amendGuest'
    | 'decline'
    | 'missed'
    | 'ready'
    | 'vacant'
    | 'reset';
  instructions?: string;
  guests?: string[];
  extraBreakfast?: number;
  extraProtein?: number;
  quantity?: number;
  reason?: string;
  slots?: number[];
  method?: string;
  mode?: Mode;
  meal?: string;
};
const money = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: n % 100 ? 2 : 0 });
const methodName = (m: string) =>
  m === 'owner_internal'
    ? 'Executive account'
    : m === 'manual_pos'
      ? 'POS terminal'
      : 'Bank transfer';
const filters = { all: 'Rooms', unknown: 'Unconfirmed', vacant: 'Vacant', ...labels };
type Filter = keyof typeof filters;
function matches(room: Room, filter: Filter) {
  if (filter === 'all') return true;
  if (filter === 'unknown') return room.people === null;
  if (filter === 'vacant') return room.people?.length === 0;
  return room.people?.some((p) => p.status === filter);
}
function summary(room: Room) {
  if (!room.people) return room.activeStay ? 'Check guest' : 'Unconfirmed';
  if (!room.people.length) return 'Vacant';
  return [
    ...new Set(
      room.people.map((p) =>
        p.scheduled && p.status === 'requested' ? 'Scheduled' : labels[p.status],
      ),
    ),
  ].join(' · ');
}
export function Breakfast({
  propertyId,
  openReceipts,
  initialReports = false,
  initialDay = '',
  user,
  close,
}: {
  propertyId: string;
  openReceipts?: (day: string) => void;
  initialReports?: boolean;
  initialDay?: string;
  user: StaffIdentity;
  close: () => void;
}) {
  const connection = usePosConnection();
  const online = connection ? connection.state === 'online' : navigator.onLine;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [day, date] = useState(initialDay),
    [term, search] = useState(''),
    [filter, show] = useState<Filter>('all'),
    [selected, select] = useState(
      () => new URLSearchParams(window.location.search).get('room') || '',
    );
  const [selection, setSelection] = useState<{
    key: string;
    policy: number;
    picks: PickedRoom[];
  }>();
  const [amend, setAmend] = useState(false);
  const [inspectRoom, setInspectRoom] = useState(!!selected);
  const roomTrigger = useRef<HTMLButtonElement>(null);
  const [closing, toggleClose] = useState(false),
    [note, setNote] = useState(''),
    [lane, chooseLane] = useState('');
  const [saving, busy] = useState(false),
    [error, warn] = useState('');
  const [roomError, setRoomError] = useState('');
  const [success, setSuccess] = useState('');
  const roles = user.roles.filter((r) => r.propertyId === propertyId);
  const superAdmin = roles.some((role) => role.role === 'group_admin' && !role.outletId);
  const portal = useQuery({
    queryKey: ['staff-public-capabilities'],
    queryFn: async () => {
      const response = await fetch('/api/v1/auth/sso/status');
      if (!response.ok) throw new Error('Portal details unavailable');
      return response.json() as Promise<{ adminOrigin?: string | null }>;
    },
    staleTime: 300_000,
    enabled: superAdmin,
  });
  let settingsUrl: string | undefined;
  if (superAdmin && portal.data?.adminOrigin) {
    try {
      const admin = new URL(portal.data.adminOrigin);
      if (admin.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(admin.hostname))
        settingsUrl = new URL('/settings/breakfast', admin).href;
    } catch {
      // The link is available when QR Admin has a valid origin.
    }
  }
  const url = '/api/v1/staff/breakfast/' + propertyId + '?propertyId=' + propertyId;
  const query = useQuery({
    queryKey: ['breakfast', user.id, url, day],
    enabled: online,
    queryFn: ({ signal }) => api<Board>(url + (day ? '&day=' + day : ''), { signal }),
    retry: false,
    refetchInterval: saving ? false : 15000,
    gcTime: 0,
  });

  const data =
    query.error instanceof ApiError && [401, 403].includes(query.error.status)
      ? undefined
      : query.data;
  const people = data?.rooms.flatMap((r) => r.people ?? []) ?? [];
  const queue =
    lane ||
    (data?.rights.occupancy
      ? 'all'
      : data?.rights.payment
        ? 'unpaid'
        : data?.rights.requests
          ? 'all'
          : data?.rights.prepare
            ? 'kitchen'
            : data?.rights.approve
              ? 'approval'
              : data?.rights.delivery
                ? 'runner'
                : 'all');
  const pending = people.filter((p) => p.status === 'pending' || p.correction);
  const overdue = pending.filter(
    (p) => Date.now() - Date.parse(p.at) >= (data?.policy.alertMinutes ?? 10) * 60000,
  );
  function assignedRoom(r: Room) {
    if (queue === 'all') return true;
    if (queue === 'changed') return r.changed;
    return r.people?.some((p) =>
      queue === 'kitchen'
        ? p.status === 'requested'
        : queue === 'runner'
          ? p.mode === 'delivery' && p.status === 'ready'
          : queue === 'approval'
            ? p.status === 'pending' || p.correction
            : queue === 'unpaid'
              ? data?.bills.some(
                  (b) => (b.id === p.orderId || p.extraOrderIds?.includes(b.id)) && b.due > 0,
                )
              : p.status === 'waiting' || p.status === 'ready',
    );
  }
  const results =
    data?.rooms.filter(
      (r) =>
        assignedRoom(r) &&
        matches(r, filter) &&
        [r.number, r.floor, ...(r.people ?? []).map((p) => p.guest)]
          .join(' ')
          .toLowerCase()
          .includes(
            term
              .trim()
              .toLowerCase()
              .replace(/^room\s+/, ''),
          ),
    ) ?? [];
  const room = results.find((record) => record.id === selected);
  const historical = !!data && data.day !== data.today;
  const future = !!data && data.day > data.today;
  const canRecord = data?.canRecord ?? data?.canAmendHistory;
  const batchKey = propertyId + ':' + data?.day;
  const batch = canRecord && selection?.key === batchKey ? selection : undefined;
  const picks = batch?.picks ?? [];
  const updatePicks = (updated: PickedRoom[]) => {
    if (batch) setSelection({ ...batch, picks: updated });
    setRoomError('');
  };
  const activeRoomIds = batch
    ? picks.map((p) => p.room.id)
    : selected && selected === room?.id
      ? [selected]
      : [];
  useEffect(() => {
    if (data) client.setQueryData(['bf-selection', propertyId, user.id, data.day], activeRoomIds);
  }, [client, propertyId, user.id, data?.day, activeRoomIds.join(',')]);
  const editingPast = historical && !!data.canAmendHistory && amend;
  const readOnly = !online || query.isError || saving;
  const roomReadOnly = readOnly || (historical ? !editingPast : !!data?.closedAt);
  const switchDay = (value: string) => {
    date(value);
    setSelection(undefined);
    setAmend(false);
    setInspectRoom(false);
    toggleClose(false);
    showReports(false);
    setNote('');
    warn('');
    setRoomError('');
    setSuccess('');
    select('');
  };
  async function recordRooms(meal: string, reason: string, choices: DeliveryChoice[]) {
    if (!data || !batch || !picks.length || readOnly) return;
    busy(true);
    setRoomError('');
    try {
      await api('/api/v1/staff/breakfast/' + propertyId + '/past-rooms?propertyId=' + propertyId, {
        method: 'POST',
        body: JSON.stringify({
          day: data.day,
          policyRevision: batch.policy,
          meal: meal.trim() || undefined,
          reason: reason.trim(),
          rooms: picks.map(({ room, requestId, guest, slots }, index) => ({
            ...choices[index],
            roomId: room.id,
            revision: room.revision,
            requestId,
            ...(room.people?.length ? { slots } : { guests: [guest.trim()] }),
          })),
        }),
      });
      setSuccess(
        (future ? 'Breakfast scheduled for ' : 'Breakfast recorded for ') +
          picks.length +
          (picks.length === 1 ? ' room' : ' rooms') +
          ' on ' +
          data.day +
          (choices.some((c) => c.method)
            ? ' · ' +
              money(choices.reduce((sum, c) => sum + serviceTotal(data, c), 0)) +
              ' billed, unpaid.'
            : '.'),
      );
      setSelection(undefined);
      setInspectRoom(false);
      chooseLane('all');
      show('all');
      search('');
      select(picks[0]!.room.id);
    } catch (e) {
      setRoomError(
        e instanceof ApiError ? e.message : 'Check the refreshed register before trying again.',
      );
    } finally {
      await query.refetch();
      busy(false);
    }
  }
  async function closeDay() {
    if (!data || historical || readOnly || note.trim().length < 3) return;
    busy(true);
    warn('');
    try {
      await api('/api/v1/staff/breakfast/' + propertyId + '/close', {
        method: 'POST',
        body: JSON.stringify({ day: data.day, closed: !data.closedAt, reason: note }),
      });
      toggleClose(false);
      setNote('');
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Refresh the breakfast register.');
    } finally {
      await query.refetch();
      busy(false);
    }
  }
  const save = async (command: Command) => {
    const recordPast = command.action === 'recordPastService';
    if (!room || !data || (recordPast ? readOnly || !canRecord : roomReadOnly)) return;
    busy(true);
    setRoomError('');
    setSuccess('');
    try {
      const response = await api<{ orderId: string | null }>(url, {
        method: 'POST',
        body: JSON.stringify({
          ...command,
          ...((editingPast || recordPast) && { amendHistory: true }),
          requestId: crypto.randomUUID(),
          roomId: room.id,
          policyRevision: data.policy.revision,
          revision: room.revision,
          day: data.day,
        }),
      });
      if (response.orderId)
        void client.invalidateQueries({
          predicate: (q) => String(q.queryKey[0]).includes('payment'),
        });
      if (recordPast)
        setSuccess(
          (future ? 'Breakfast scheduled for Room ' : 'Breakfast recorded for Room ') +
            room.number +
            ' on ' +
            data.day +
            (response.orderId
              ? ' · ' +
                money(serviceTotal(data, command)) +
                ' · ' +
                resultText(command.settlement, data.executiveDirect)
              : '.'),
        );
      else {
        chooseLane('all');
        select(room.id);
        show('all');
        search('');
      }
    } catch (e) {
      setRoomError(
        'Room ' +
          room.number +
          ' · ' +
          (e instanceof ApiError ? e.message : 'Check the refreshed register before trying again.'),
      );
    } finally {
      await query.refetch();
      busy(false);
    }
  };
  const bills = (data?.bills ?? []).filter(
    (b) => !['voided', 'expired', 'cancelled'].includes(b.status),
  );
  const [reports, showReports] = useState(initialReports);
  const [period, changePeriod] = useState<Selection>({ kind: 'week' });
  const dates = bounds(period, data?.today ?? '');
  const previewSource = useRef({ multi: false, audit: false });
  const [preview, setPreview] = useState<BreakfastReport>();
  const previewDialog = useRef<HTMLDialogElement>(null);
  const printReport = async (multi = false, audit = false, printNow = false) => {
    if (!data?.rights.reports || saving || !online) return;
    busy(true);
    warn('');
    try {
      if (multi && dates.error) throw Error(dates.error);
      const fresh = audit
        ? await api<ExceptionsReport>(
            '/api/v1/staff/breakfast/' +
              propertyId +
              '/exceptions?' +
              new URLSearchParams({ from: dates.start, through: dates.end }),
          )
        : multi && period.kind !== 'day'
          ? {
              ...(await api<BreakfastPeriod>(
                '/api/v1/staff/breakfast/' +
                  propertyId +
                  '/report?' +
                  new URLSearchParams({ from: dates.start, through: dates.end }),
              )),
              title: titles[period.kind],
            }
          : await api<Board>(url + '&summary=1&day=' + (multi ? dates.start : data.day));
      if ('day' in fresh && !fresh.rights.reports)
        throw Error('Breakfast reporting access required.');
      if (
        !printNow ||
        !preview ||
        preview.paper !== fresh.paper ||
        JSON.stringify(reportSections(preview, user.name)) !==
          JSON.stringify(reportSections(fresh, user.name))
      ) {
        previewSource.current = { multi, audit };
        setPreview(fresh);
        if (!previewDialog.current?.open) previewDialog.current?.showModal();
        if (printNow) warn('The register changed. Review the updated summary before printing.');
        return;
      }
      previewDialog.current?.close();
      const reference =
        'day' in fresh
          ? fresh.day
          : (audit ? 'exceptions' : period.kind) + '-' + fresh.from + '-' + fresh.through;
      const { breakfastPdf } = await import('./breakfast-document.js');
      let source = fresh;
      if (!pos && fresh.reportOutlet) {
        const { route } = await import('./print-rules.js');
        const plan = await route(fresh.reportOutlet, undefined, {
          kind: 'day' in fresh ? 'breakfast' : 'breakfastPeriod',
        });
        if (plan.original?.copies === 0)
          throw Error('Printing is disabled for this document at this outlet.');
        if (plan.original && fresh.style)
          source = { ...fresh, style: { ...fresh.style, copies: plan.original.copies } };
      }
      const bytes = await breakfastPdf(source, user.name);
      if (!pos) {
        warn(
          browserDocument(
            new Blob([bytes], { type: 'application/pdf' }),
            'Breakfast-' + reference + '.pdf',
            true,
          ),
        );
        return;
      }
      if (!fresh.reportOutlet)
        throw Error('Configure a rooms outlet before printing breakfast reports.');
      warn(
        (await pos.print(
          bytes,
          'Breakfast-' + reference + '-' + fresh.paper,
          fresh.reportOutlet,
          user.id,
          undefined,
          fresh.zone,
          { kind: 'day' in fresh ? 'breakfast' : 'breakfastPeriod', embedded: fresh.style?.copies },
        )) ?? 'Check the printer.',
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not print breakfast summary.');
    } finally {
      busy(false);
    }
  };
  async function printWorksheet(thermal = false) {
    if (!data?.rights.reports || saving || !data.rooms.length) return;
    busy(true);
    warn('');
    setSuccess('');
    try {
      const { breakfastWorksheetPdf, worksheetRoll } = await import('./breakfast-worksheet.js');
      const paper = thermal ? worksheetRoll(data.paper) : 'a4';
      const name = 'Breakfast-worksheet-' + data.day;
      if (pos && thermal && !data.reportOutlet)
        throw Error('Configure a rooms outlet before printing breakfast worksheets.');
      const bytes = await breakfastWorksheetPdf(data, paper);
      if (pos && thermal) {
        const result = await pos.print(
          bytes,
          name + '-' + paper,
          data.reportOutlet!,
          user.id,
          undefined,
          data.zone,
          { kind: 'worksheet' },
        );
        setSuccess(result ?? 'Check the printer.');
      } else if (pos) {
        const result = await pos.saveSummary(bytes, 'pdf', user.id, name);
        setSuccess(
          result === 'Document saved.' ? 'Worksheet saved. Open the PDF to print on A4.' : result,
        );
      } else {
        const filename = name + (thermal ? '-' + paper : '') + '.pdf';
        setSuccess(browserDocument(new Blob([bytes], { type: 'application/pdf' }), filename, true));
      }
    } catch (error) {
      warn(error instanceof Error ? error.message : 'Could not prepare the breakfast worksheet.');
    } finally {
      busy(false);
    }
  }
  return (
    <main
      className="bf"
      aria-label={data?.analytics ? 'Breakfast analytics' : 'Breakfast register'}
    >
      {createPortal(
        <dialog
          ref={previewDialog}
          className="bf-batch bf-preview"
          aria-label="Breakfast summary preview"
          onCancel={(e) => {
            if (saving) e.preventDefault();
          }}
          onClose={() => setPreview(undefined)}
        >
          <header>
            <div>
              <small>
                {preview?.propertyName} ·{' '}
                {preview &&
                  ('day' in preview ? preview.day : preview.from + ' – ' + preview.through)}
              </small>
              <h2>
                {preview &&
                  ('title' in preview
                    ? preview.title + ' breakfast summary'
                    : 'events' in preview
                      ? 'Breakfast exceptions'
                      : 'Breakfast daily summary')}
              </h2>
              {preview && 'day' in preview && preview.reportId && (
                <strong>Report ID: {preview.reportId}</strong>
              )}
            </div>
            <button
              type="button"
              disabled={saving}
              aria-label="Close summary"
              onClick={() => previewDialog.current?.close()}
            >
              <X size={18} />
            </button>
          </header>
          <div
            className="bf-preview-body"
            key={preview && ('day' in preview ? preview.day : preview.from)}
          >
            {preview && 'events' in preview && !preview.events.length && (
              <p>No exceptions or approval activity.</p>
            )}
            {preview &&
              reportSections(preview, user.name)
                .slice(1)
                .map((group, index) => (
                  <section key={index} className={'day' in preview ? 'bf-wide' : undefined}>
                    {group.title === 'CONFIRMED ROOMS' && <h2>BREAKFAST DAILY SUMMARY II</h2>}
                    <h3>{group.title}</h3>
                    {group.tiles && (
                      <dl className="bf-metrics" data-columns={group.columns}>
                        {group.tiles.map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {group.deliveries && (
                      <table className="bf-delivered" aria-label={group.title}>
                        <thead>
                          <tr>
                            <th scope="col">Room</th>
                            <th scope="col">Order ID</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.deliveries.map(({ room, order, record, status, quantity }, i) => (
                            <tr key={i}>
                              <th scope="row">
                                {room}
                                {quantity && <small> × {quantity}</small>}
                              </th>
                              <td>
                                <div>
                                  <span>
                                    {order}
                                    {record && <small> :: {record}</small>}
                                  </span>
                                  <strong data-status={status}>{status}</strong>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {!group.tiles && !group.deliveries && !group.lines.length && <p>No entries</p>}
                    {group.lines.map((line, i) => (
                      <p key={i} className={line.strong ? 'bf-emphasis' : ''}>
                        {line.text}
                      </p>
                    ))}
                  </section>
                ))}
          </div>
          <footer>
            {error && <p role="alert">{error}</p>}
            <div>
              <small>
                {preview?.zone} · {user.name} · Internal use only
              </small>
              <button
                type="button"
                disabled={saving}
                onClick={() => previewDialog.current?.close()}
              >
                Close
              </button>
              <button
                className="bf-save"
                type="button"
                disabled={!online || saving || !preview}
                onClick={() =>
                  void printReport(previewSource.current.multi, previewSource.current.audit, true)
                }
              >
                <Printer size={15} /> Print summary
              </button>
            </div>
          </footer>
        </dialog>,
        document.body,
      )}
      <header className="bf-heading">
        <div className="bf-title">
          <span className="bf-mark">
            <Coffee size={24} aria-hidden />
          </span>
          <div>
            <h1>{data?.analytics ? 'Breakfast analytics' : 'Breakfast register'}</h1>
            <p>{data?.propertyName ?? 'Breakfast service'}</p>
          </div>
        </div>
        <div className="bf-heading-actions">
          {data && !data.analytics && (
            <BreakfastBatch
              key={data.day}
              data={data}
              propertyId={propertyId}
              disabled={readOnly || !!batch}
              done={(message) => {
                setSuccess(message);
                chooseLane('all');
                show('all');
                search('');
              }}
            />
          )}
          {settingsUrl && (
            <a className="ops-button" href={settingsUrl}>
              <ExternalLink size={16} aria-hidden /> Settings
            </a>
          )}
          {(data?.rights.financial || data?.rights.payment) && (
            <button
              disabled={saving}
              onClick={() =>
                openReceipts
                  ? openReceipts(data.day)
                  : void navigate({
                      to: '/breakfast-receipts',
                      search: { propertyId, day: data.day },
                    })
              }
            >
              <ReceiptText size={16} aria-hidden /> Receipts
            </button>
          )}
          {data?.rights.reports && (
            <>
              {!data.analytics && (
                <>
                  <button
                    type="button"
                    title="Print a blank A4 worksheet for all rooms on the selected service date"
                    disabled={saving || !data.rooms.length}
                    onClick={() => void printWorksheet()}
                  >
                    <FileText size={16} aria-hidden /> Worksheet A4
                  </button>
                  <button
                    type="button"
                    title={
                      pos
                        ? 'Send a blank worksheet to the configured receipt printer'
                        : 'Open a receipt-roll worksheet PDF'
                    }
                    disabled={saving || !data.rooms.length}
                    onClick={() => void printWorksheet(true)}
                  >
                    <Printer size={16} aria-hidden /> Print Worksheet
                  </button>
                </>
              )}
              <button
                aria-label="Daily summary"
                aria-haspopup="dialog"
                disabled={saving || !online}
                onClick={() => void printReport()}
              >
                <FileText size={16} aria-hidden /> Daily summary
              </button>
              <button
                type="button"
                aria-expanded={reports}
                disabled={saving}
                onClick={() => {
                  changePeriod({ kind: 'week', anchor: data.day });
                  showReports(!reports);
                  warn('');
                }}
              >
                <FileText size={16} aria-hidden /> Period reports
              </button>
            </>
          )}
          <button aria-label="Back from breakfast register" disabled={saving} onClick={close}>
            <ArrowLeft size={16} aria-hidden /> Back
          </button>
        </div>
      </header>
      {data && (
        <ServiceButtons
          key={data.day}
          data={data}
          propertyId={propertyId}
          selected={activeRoomIds}
          disabled={readOnly}
          done={(msg, id) => {
            setSuccess(msg);
            if (id) {
              setSelection(undefined);
              search('');
              show('all');
              chooseLane('all');
              select(id);
            }
          }}
        />
      )}
      <div className="bf-date-bar">
        <label>
          <CalendarDays size={17} aria-hidden />
          <span>Service date</span>
          <input
            aria-label="Service date"
            type="date"
            max={canRecord ? undefined : data?.today}
            value={day || data?.day || ''}
            disabled={saving || !data?.rights.reports}
            onChange={(e) => switchDay(e.target.value)}
          />
        </label>
        <button
          disabled={saving}
          className={historical ? 'bf-main' : undefined}
          onClick={() => switchDay('')}
        >
          Today
        </button>
        <button
          aria-label="Refresh breakfast"
          disabled={saving || !online || query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden /> Refresh
        </button>
        {data?.zone && <small className="bf-zone">{data.zone}</small>}
      </div>
      {data?.rights.reports && reports && (
        <fieldset className="bf-report-period" disabled={saving || !online}>
          <legend>Breakfast summaries</legend>
          <PeriodPicker
            label="Breakfast"
            today={data.today}
            options={['day', 'week', 'month', 'quarter', 'year', 'range']}
            value={period}
            change={(v) => {
              changePeriod(v);
              warn('');
            }}
          />
          <button type="button" disabled={!!dates.error} onClick={() => void printReport(true)}>
            <FileText size={16} />
            Preview summary
          </button>
          {data.rights.audit && (
            <button
              type="button"
              disabled={!!dates.error}
              onClick={() => void printReport(true, true)}
            >
              Preview exceptions
            </button>
          )}
        </fieldset>
      )}
      {(!online || query.isError || error) && (
        <div role="alert">
          {!online
            ? 'Offline · Reconnect before recording breakfast.'
            : query.isError
              ? 'Cannot refresh breakfast. Check your access and retry.'
              : error}
        </div>
      )}
      {!data ? (
        <p className="bf-empty">
          {query.isFetching ? 'Loading rooms…' : 'Breakfast records unavailable.'}
        </p>
      ) : data.analytics ? (
        <>
          {success && <p role="status">{success}</p>}
          <BreakfastAnalytics key={data.day} board={data} propertyId={propertyId} />
        </>
      ) : (
        <>
          <section
            className="bf-service"
            aria-label="Service status"
            data-mode={historical ? 'past' : data.closedAt ? 'closed' : 'live'}
          >
            <div className="bf-service-state">
              {historical ? <History size={20} aria-hidden /> : <Coffee size={20} aria-hidden />}
              <div>
                <strong>
                  {historical
                    ? editingPast
                      ? future
                        ? 'Editing future records'
                        : 'Correcting past records'
                      : future
                        ? 'Scheduled service day'
                        : 'Past service day'
                    : data.closedAt
                      ? 'Service closed'
                      : data.policy.inHours
                        ? 'Breakfast service open'
                        : 'Outside breakfast hours'}
                </strong>
                <small>
                  {historical
                    ? editingPast
                      ? 'A reason is saved in the audit log for each correction.'
                      : data.canAmendHistory
                        ? batch
                          ? 'Choose rooms, then select restaurant or room delivery for each room.'
                          : future
                            ? 'Select a room to schedule breakfast. Delivery bills are created now.'
                            : 'Select a room to record a restaurant breakfast or bill a room delivery.'
                        : 'Review the selected day’s records, receipts, and summary.'
                    : `${data.policy.start} – ${data.policy.end} · One included breakfast per occupied room`}
                </small>
                {!historical && (
                  <small>
                    {data.policy.extras === 'blocked'
                      ? 'Extras disabled'
                      : data.policy.extras === 'automatic'
                        ? 'Automatic extras per room · ' + data.policy.freeExtras
                        : 'Extras require independent approval'}
                  </small>
                )}
              </div>
            </div>
            <div className="bf-service-actions">
              {!!overdue.length && !historical && (
                <button
                  className="bf-urgent"
                  onClick={() => {
                    chooseLane('approval');
                    show('all');
                    select('');
                    search('');
                    setInspectRoom(false);
                  }}
                >
                  {overdue.length} overdue
                </button>
              )}
              {canRecord && !editingPast && (
                <button
                  className={batch ? undefined : 'bf-main'}
                  aria-pressed={!!batch}
                  disabled={saving || (!batch && readOnly)}
                  onClick={() => {
                    setSelection(
                      batch
                        ? undefined
                        : { key: batchKey, policy: data.policy.revision, picks: [] },
                    );
                    setInspectRoom(false);
                    setRoomError('');
                    setSuccess('');
                  }}
                >
                  <ListChecks size={17} aria-hidden />
                  {batch ? 'Cancel selection' : 'Select multiple rooms'}
                </button>
              )}
              {data.canAmendHistory && data.canCorrect !== false && historical && !batch && (
                <button
                  aria-pressed={editingPast}
                  disabled={readOnly}
                  onClick={() => {
                    setAmend(!editingPast);
                    warn('');
                  }}
                >
                  <PencilLine size={16} aria-hidden />{' '}
                  {editingPast
                    ? 'Finish corrections'
                    : future
                      ? 'Edit scheduled records'
                      : 'Correct past records'}
                </button>
              )}
              {data.rights.close && !historical && (
                <button
                  aria-expanded={closing}
                  disabled={readOnly}
                  onClick={() => toggleClose(!closing)}
                >
                  {data.closedAt ? 'Reopen service' : 'Close service'}
                </button>
              )}
            </div>
          </section>
          {closing && data.rights.close && !historical && (
            <div className="bf-close-card">
              <strong>
                {data.closedAt ? 'Reopen this service day' : 'Close this service day'}
              </strong>
              <span>
                {data.rooms.filter((r) => !r.people).length} unconfirmed ·{' '}
                {people.filter((p) => p.status === 'waiting').length} waiting · {pending.length}{' '}
                awaiting review
              </span>
              <ReasonField
                category="correction"
                suggestions={
                  data.closedAt
                    ? [
                        'Correct service outcome',
                        'Missed register entry',
                        'Incorrect room occupancy',
                      ]
                    : [
                        'Breakfast service completed',
                        'Register reviewed and reconciled',
                        'End of breakfast service',
                      ]
                }
                aria-label="Service review reason"
                placeholder="Reason or handover notes"
                maxLength={160}
                value={note}
                onValueChange={(reasonText) => setNote(reasonText)}
              />
              <button
                className="bf-main"
                disabled={readOnly || note.trim().length < 3}
                onClick={() => void closeDay()}
              >
                {data.closedAt ? 'Confirm reopening' : 'Confirm close'}
              </button>
              <button onClick={() => toggleClose(false)}>Cancel</button>
            </div>
          )}
          {success && (
            <p className="bf-record-success" role="status">
              <CheckCircle2 size={18} aria-hidden /> {success}
            </p>
          )}
          <nav className="bf-status-filter" aria-label="Filter rooms by breakfast status">
            {(Object.keys(filters) as Filter[]).map((f) => (
              <button
                key={f}
                disabled={saving}
                aria-pressed={f === filter}
                onClick={() => {
                  chooseLane('all');
                  show(f);
                  setInspectRoom(false);
                  select('');
                  search('');
                }}
              >
                <b>{data.rooms.filter((r) => matches(r, f)).length}</b>
                {filters[f]}
              </button>
            ))}
          </nav>
          <div
            className="bf-work"
            data-room-open={inspectRoom && (!!batch || !!room)}
            data-batch={!!batch}
          >
            <section className="bf-directory" aria-labelledby="bf-rooms-heading">
              <header className="bf-directory-heading">
                <div>
                  <h2 id="bf-rooms-heading">Rooms</h2>
                  <small>
                    {results.length} of {data.rooms.length} shown
                  </small>
                </div>
                <label className="bf-queue">
                  <span>Queue</span>
                  <select
                    aria-label="Breakfast queue"
                    value={queue}
                    onChange={(e) => {
                      chooseLane(e.target.value);
                      show('all');
                      select('');
                      search('');
                      setInspectRoom(false);
                    }}
                  >
                    <option value="all">All rooms</option>
                    <option value="service">Restaurant service</option>
                    <option value="kitchen">Kitchen queue</option>
                    <option value="runner">Room deliveries</option>
                    <option value="approval">Awaiting review ({pending.length})</option>
                    {(data.rights.payment || data.rights.financial) && (
                      <option value="unpaid">Unpaid deliveries</option>
                    )}
                    <option value="changed">Stay changes</option>
                  </select>
                </label>
              </header>
              <div className="bf-search">
                <Search size={17} aria-hidden />
                <input
                  aria-label="Find room"
                  type="search"
                  placeholder="Room, floor or guest reference"
                  disabled={saving}
                  value={term}
                  onChange={(e) => {
                    search(e.target.value);
                    select('');
                    setInspectRoom(false);
                  }}
                />
              </div>
              {batch && (
                <div className="bf-selection">
                  <strong aria-live="polite">{picks.length} selected</strong>
                  <button disabled={saving || !picks.length} onClick={() => updatePicks([])}>
                    Clear
                  </button>
                  <button
                    className="bf-main bf-review"
                    disabled={!picks.length}
                    onClick={() => {
                      setInspectRoom(true);
                      requestAnimationFrame(() => document.getElementById('bf-review')?.focus());
                    }}
                  >
                    Review <ChevronRight size={15} />
                  </button>
                </div>
              )}
              <div className="bf-rooms">
                {results.map((r) => (
                  <button
                    key={r.id}
                    disabled={
                      saving ||
                      (!!batch &&
                        !picks.some((p) => p.room.id === r.id) &&
                        (picks.length >= 100 || (!!r.people?.length && !eligibleDiners(r).length)))
                    }
                    aria-pressed={activeRoomIds.includes(r.id)}
                    onClick={(event) => {
                      roomTrigger.current = event.currentTarget;
                      if (batch) {
                        const diners = eligibleDiners(r);
                        updatePicks(
                          picks.some((p) => p.room.id === r.id)
                            ? picks.filter((p) => p.room.id !== r.id)
                            : [
                                ...picks,
                                {
                                  room: r,
                                  requestId: crypto.randomUUID(),
                                  guest: ('Room ' + r.number).slice(0, 48),
                                  slots: diners.length === 1 ? [diners[0]!.index] : [],
                                },
                              ],
                        );
                        return;
                      }
                      select(r.id);
                      setInspectRoom(true);
                      setRoomError('');
                      requestAnimationFrame(() =>
                        document.getElementById('bf-room-title')?.focus(),
                      );
                    }}
                  >
                    <span className="bf-room-label">
                      <b>Room {r.number}</b>
                      <span
                        className="bf-room-status"
                        data-tone={
                          matches(r, 'served')
                            ? 'good'
                            : matches(r, 'pending')
                              ? 'warning'
                              : undefined
                        }
                      >
                        {summary(r)}
                      </span>
                    </span>
                    {batch ? (
                      picks.some((p) => p.room.id === r.id) ? (
                        <SquareCheck size={18} aria-hidden />
                      ) : (
                        <Square size={18} aria-hidden />
                      )
                    ) : (
                      <ChevronRight size={15} aria-hidden />
                    )}
                  </button>
                ))}
                {!results.length && <p>No matching rooms</p>}
              </div>
            </section>
            <section className="bf-room-detail" aria-label="Room details">
              {batch ? (
                <>
                  <button
                    className="bf-back-rooms"
                    onClick={() => {
                      setInspectRoom(false);
                      requestAnimationFrame(() => roomTrigger.current?.focus());
                    }}
                  >
                    <ArrowLeft size={16} /> Back to rooms
                  </button>
                  <div className="bf-room-heading">
                    <h2 tabIndex={-1} id="bf-review">
                      {future ? 'Schedule breakfast' : 'Record breakfast served'}
                    </h2>
                    <small>{data.day}</small>
                  </div>
                  <PastGroup
                    picks={picks}
                    data={data}
                    update={updatePicks}
                    save={recordRooms}
                    disabled={readOnly}
                    error={roomError}
                    policy={batch.policy}
                  />
                </>
              ) : room ? (
                <>
                  <button
                    className="bf-back-rooms"
                    onClick={() => {
                      setInspectRoom(false);
                      requestAnimationFrame(() => roomTrigger.current?.focus());
                    }}
                  >
                    <ArrowLeft size={16} aria-hidden /> Back to rooms
                  </button>
                  <div className="bf-room-heading">
                    <h2 id="bf-room-title" tabIndex={-1}>
                      Room {room.number}
                    </h2>
                    <small>
                      {historical
                        ? editingPast
                          ? future
                            ? 'Edit scheduled breakfast'
                            : 'Past correction'
                          : future
                            ? 'Scheduled service day'
                            : 'Past service day'
                        : room.activeStay
                          ? 'Active stay'
                          : room.people?.length
                            ? 'Confirmed occupied'
                            : summary(room)}
                    </small>
                  </div>
                  {room.staff && room.updatedAt && (
                    <small>
                      Last change · {room.staff} ·{' '}
                      {new Date(room.updatedAt).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: data.zone,
                      })}
                    </small>
                  )}
                  {roomError && <p role="alert">{roomError}</p>}
                  {canRecord &&
                    !editingPast &&
                    (!room.people?.length || entryGuests(room, future).length > 0) && (
                      <details
                        className="bf-direct"
                        key={data.day + room.id + room.revision}
                        open={historical || !!data.closedAt}
                      >
                        <summary>
                          {future ? 'Schedule breakfast' : 'Record breakfast'} · Restaurant or room
                          delivery
                        </summary>
                        <PastBreakfast
                          data={data}
                          key={'past:' + data.day + ':' + room.id + ':' + room.revision}
                          room={room}
                          day={data.day}
                          readOnly={readOnly}
                          save={save}
                        />
                      </details>
                    )}
                  <RoomEditor
                    key={data.day + room.id + ':' + room.revision + ':' + editingPast}
                    room={room}
                    data={data}
                    save={save}
                    readOnly={roomReadOnly}
                    historyMode={editingPast}
                  />
                  {bills
                    .filter((b) =>
                      room.people?.some(
                        (p) => p.orderId === b.id || p.extraOrderIds?.includes(b.id),
                      ),
                    )
                    .map((b) => {
                      const outletId = data.paymentOutlet ?? data.outlet;
                      const needsReviewer = b.ownDelivery && data.policy.independentPayment;
                      const canSettle =
                        !!outletId &&
                        data.rights.payment &&
                        (!b.outletId || b.outletId === outletId);
                      const cashier = roles.some(
                        (r) => cashierAccess(r) && (!r.outletId || r.outletId === outletId),
                      );
                      return (
                        <div key={b.id} className="bf-bill">
                          <div className="bf-bill-heading">
                            <div>
                              <strong>{b.number}</strong>
                              <OrderTimes order={b} />
                              <small>
                                {methodName(b.method)}
                                {b.dailyNumber && ' · Record ID ' + b.dailyNumber}
                              </small>
                            </div>
                            <strong className="bf-chip" data-tone={b.due ? 'warning' : 'good'}>
                              {b.method === 'owner_internal'
                                ? 'Executive order'
                                : b.executivePending
                                  ? 'Executive review'
                                  : b.due
                                    ? 'Payment due'
                                    : 'Paid'}
                            </strong>
                          </div>
                          <BillLines bill={b} />
                          {money(b.total)} ·{' '}
                          {b.method === 'owner_internal'
                            ? 'Internal'
                            : b.due
                              ? money(b.due) + ' due'
                              : 'Paid'}
                          {b.due > 0 && needsReviewer && (
                            <small>Another employee must verify this payment.</small>
                          )}
                          {b.due > 0 &&
                            !b.executivePending &&
                            !needsReviewer &&
                            canSettle &&
                            outletId && (
                              <>
                                {(superAdmin || !cashier) && (
                                  <BreakfastSettlement
                                    key={b.id + ':' + b.due + b.method}
                                    bill={b}
                                    outlet={outletId}
                                    disabled={readOnly}
                                    refresh={() => query.refetch()}
                                    busy={busy}
                                  />
                                )}
                                {cashier && (
                                  <button
                                    disabled={readOnly}
                                    onClick={() =>
                                      void navigate({
                                        to: '/assisted-orders/cashier',
                                        search: { outletId, bill: b.number, collection: 'manual' },
                                      })
                                    }
                                  >
                                    Open in till
                                  </button>
                                )}
                              </>
                            )}
                        </div>
                      );
                    })}
                </>
              ) : (
                <p>Select a room to review breakfast.</p>
              )}
            </section>
          </div>
          {data.rights.reports && (
            <footer>
              <span>
                {data.rooms.filter((r) => r.people?.length).length} occupied · {people.length}{' '}
                guests ·{' '}
                {people.filter((p) => p.status === 'served' && p.mode === 'restaurant').length}{' '}
                dine-in
              </span>
              {data.rights.financial && (
                <b>
                  {bills.length} bills · {bills.reduce((s, b) => s + b.quantity, 0)} units ·{' '}
                  {money(
                    bills.reduce((s, b) => s + (b.method === 'owner_internal' ? 0 : b.total), 0),
                  )}{' '}
                  billed · {money(bills.reduce((s, b) => s + b.due, 0))} due
                </b>
              )}
            </footer>
          )}
        </>
      )}
    </main>
  );
}

function eligibleDiners(room: Room) {
  return (room.people ?? []).flatMap((person, index) =>
    !person.pending &&
    !person.correction &&
    !person.orderId &&
    (['waiting', 'requested', 'ready'].includes(person.status) ||
      (person.status === 'served' && person.mode === 'restaurant'))
      ? [{ person, index }]
      : [],
  );
}
type PickedRoom = {
  room: Room;
  requestId: string;
  guest: string;
  slots: number[];
  choice?: DeliveryChoice;
};
type DeliveryChoice = Pick<
  Command,
  'mode' | 'method' | 'quantity' | 'extraBreakfast' | 'extraProtein'
>;
function ServiceType({
  data,
  choice,
  change,
  units,
  count,
  required,
  billed,
}: {
  data: Board;
  choice: DeliveryChoice;
  change: (v: DeliveryChoice) => void;
  units: number;
  count: number;
  required: boolean;
  billed?: boolean;
  deliveryOnly?: boolean;
}) {
  const delivery = required || choice.mode === 'delivery';
  if (billed) return <p>Delivery already billed. Confirm service using the existing bill.</p>;
  return (
    <div className="bf-mode">
      {
        <div className="bf-row">
          <button
            type="button"
            disabled={required}
            aria-pressed={!delivery}
            onClick={() => change({ ...choice, mode: 'restaurant', quantity: undefined })}
          >
            Restaurant · Included
          </button>
          <button
            type="button"
            disabled={!data.policy.delivery}
            aria-pressed={delivery}
            onClick={() =>
              change({ ...choice, mode: 'delivery', method: data.methods[0], quantity: 1 })
            }
          >
            Room delivery · {money(data.deliveryMinor)}
          </button>
        </div>
      }
      <ExtraFields data={data} value={choice} change={(e) => change({ ...choice, ...e })} />
      {(delivery || !!serviceTotal(data, choice)) &&
        (!data.methods.length || (delivery && !data.policy.delivery) ? (
          <strong role="alert">
            Enable room delivery, an active Rooms outlet and POS or transfer in hotel settings.
          </strong>
        ) : (
          <>
            <label>
              Payment method
              <select
                required
                value={choice.method ?? data.methods[0]}
                onChange={(e) => change({ ...choice, method: e.target.value })}
              >
                {data.methods.map((m) => (
                  <option key={m} value={m}>
                    {methodName(m)}
                  </option>
                ))}
              </select>
            </label>
            {delivery && units > 1 && data.policy.multiUnit && (
              <label>
                Delivery units per room
                <select
                  value={choice.quantity ?? 1}
                  onChange={(e) => change({ ...choice, quantity: Number(e.target.value) })}
                >
                  {Array.from({ length: units }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
            )}
            <strong>
              {count} × {money(serviceTotal(data, choice))} ·{' '}
              {money(serviceTotal(data, choice) * count)} due
            </strong>
            <small>One bill per room. Verify payment before marking a bill paid.</small>
          </>
        ))}
    </div>
  );
}
function PastGroup({
  picks,
  data,
  policy,
  update,
  save,
  disabled,
  error,
}: {
  picks: PickedRoom[];
  data: Board;
  policy: number;
  update: (picks: PickedRoom[]) => void;
  save: (meal: string, reason: string, choices: DeliveryChoice[]) => void;
  disabled: boolean;
  error: string;
}) {
  const [meal, setMeal] = useState('');
  const [reason, setReason] = useState('');
  const needsDelivery = (p: PickedRoom) =>
    p.slots.some(
      (i) => p.room.people?.[i]?.mode === 'delivery' || p.room.people?.[i]?.status === 'served',
    );
  const choices: DeliveryChoice[] = picks.map((p) =>
    needsDelivery(p) || p.choice?.mode === 'delivery'
      ? {
          ...p.choice,
          mode: 'delivery',
          method: p.choice?.method ?? data.methods[0],
          quantity: Math.min(Math.max(1, p.slots.length), p.choice?.quantity ?? 1),
        }
      : {
          ...p.choice,
          mode: 'restaurant',
          quantity: undefined,
          method:
            p.choice?.extraBreakfast || p.choice?.extraProtein
              ? (p.choice?.method ?? data.methods[0])
              : undefined,
        },
  );
  const due = choices.reduce((sum, c) => sum + serviceTotal(data, c), 0);
  const stale = (pick: PickedRoom) =>
    data.rooms.find((r) => r.id === pick.room.id)?.revision !== pick.room.revision;
  const valid =
    choices.every((c) => c.mode !== 'delivery' || (data.policy.delivery && !!c.method)) &&
    policy === data.policy.revision &&
    picks.length > 0 &&
    reason.trim().length >= 3 &&
    picks.every(
      (p) => !stale(p) && (p.room.people?.length ? p.slots.length > 0 : !!p.guest.trim()),
    );
  const guests = picks.reduce((n, p) => n + (p.room.people?.length ? p.slots.length : 1), 0);
  return (
    <form
      className="bf-past-entry"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !disabled) void save(meal, reason, choices);
      }}
    >
      <fieldset disabled={disabled}>
        <legend>
          {picks.length} rooms · {guests} guests
        </legend>
        <p>
          Select unconfirmed rooms or eligible guests. For unconfirmed rooms, the room number serves
          as the reference for one guest unless you replace it.
        </p>
        {!!picks.length && (
          <div className="bf-picked">
            {picks.map((p, index) => {
              const replace = (props: Partial<PickedRoom>) =>
                update(picks.map((item) => (item === p ? { ...p, ...props } : item)));
              return (
                <div key={p.room.id}>
                  <b>Room {p.room.number}</b>
                  {stale(p) ? (
                    <strong role="alert">Room updated. Remove and select again.</strong>
                  ) : p.room.people?.length ? (
                    <div className="bf-past-guests">
                      {eligibleDiners(p.room).map(({ person, index }) => (
                        <label key={index}>
                          <input
                            type="checkbox"
                            checked={p.slots.includes(index)}
                            onChange={(e) =>
                              replace({
                                slots: e.target.checked
                                  ? [...p.slots, index]
                                  : p.slots.filter((s) => s !== index),
                              })
                            }
                          />
                          {person.guest}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <input
                      aria-label={'Reference for Room ' + p.room.number}
                      required
                      maxLength={48}
                      value={p.guest}
                      onChange={(e) => replace({ guest: e.target.value })}
                    />
                  )}
                  <ServiceType
                    data={data}
                    choice={choices[index]!}
                    change={(choice) => replace({ choice })}
                    units={Math.max(1, p.slots.length)}
                    count={1}
                    required={needsDelivery(p)}
                  />
                  <button
                    type="button"
                    aria-label={'Remove Room ' + p.room.number}
                    onClick={() => update(picks.filter((item) => item !== p))}
                  >
                    <X size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <strong>Delivery total · {money(due)}</strong>
        <label>
          Meal for all (optional)
          <input value={meal} maxLength={120} onChange={(e) => setMeal(e.target.value)} />
        </label>
        <label>
          Reason for recording
          <ReasonField
            category="breakfast"
            suggestions={serviceReasons(choices)}
            required
            minLength={3}
            maxLength={160}
            value={reason}
            onValueChange={(reasonText) => setReason(reasonText)}
          />
        </label>
        {policy !== data.policy.revision && (
          <strong role="alert">Settings changed. Cancel and select rooms again.</strong>
        )}
        {error && <strong role="alert">{error}</strong>}
        <button className="bf-main" type="submit" disabled={!valid || disabled}>
          <CheckCircle2 size={16} />
          {data.day > data.today ? 'Schedule breakfast' : 'Confirm breakfast served'} (
          {picks.length})
        </button>
      </fieldset>
    </form>
  );
}

export function entryGuests(room: Room, future: boolean, deliveryOnly = false) {
  return (room.people ?? []).flatMap((person, index) =>
    !person.pending &&
    !person.correction &&
    (!person.orderId || (!deliveryOnly && !future && person.scheduled)) &&
    (['waiting', 'requested', 'ready'].includes(person.status) ||
      (person.status === 'served' && person.mode === 'restaurant' && !future))
      ? [{ person, index }]
      : [],
  );
}
export function PastBreakfast({
  deliveryOnly = false,
  data,
  room,
  day,
  readOnly,
  save,
}: {
  deliveryOnly?: boolean;
  data: Board;
  room: Room;
  day: string;
  readOnly: boolean;
  save: (command: Command) => void;
}) {
  const future = day > data.today;
  const billing = useBilling();
  const eligible = entryGuests(room, future, deliveryOnly);
  const [choice, change] = useState<DeliveryChoice>(
    deliveryOnly && data.policy.delivery ? { mode: 'delivery' } : {},
  );
  const needsGuest = !room.people?.length;
  const [guest, setGuest] = useState('Room ' + room.number);
  const [meal, setMeal] = useState('');
  const [reason, setReason] = useState('');
  const [slots, setSlots] = useState(() => (eligible.length === 1 ? [eligible[0]!.index] : []));
  if (!needsGuest && !eligible.length)
    return <p>No eligible guests. Check existing bills or correct the register first.</p>;
  const required = slots.some(
    (i) => room.people?.[i]?.mode === 'delivery' || room.people?.[i]?.status === 'served',
  );
  const billed = slots.some((i) => !!room.people?.[i]?.orderId);
  const units = Math.max(1, slots.length);
  const service: DeliveryChoice = billed
    ? { mode: room.people?.[slots[0]!]?.mode }
    : required || choice.mode === 'delivery'
      ? {
          mode: 'delivery',
          extraBreakfast: choice.extraBreakfast,
          extraProtein: choice.extraProtein,
          method: choice.method ?? data.methods[0],
          quantity: Math.min(units, choice.quantity ?? 1),
        }
      : {
          ...choice,
          mode: 'restaurant',
          quantity: undefined,
          method:
            choice.extraBreakfast || choice.extraProtein
              ? (choice.method ?? data.methods[0])
              : undefined,
        };
  const valid =
    (!deliveryOnly || !!serviceTotal(data, service)) &&
    (billed || service.mode !== 'delivery' || (data.policy.delivery && !!service.method)) &&
    reason.trim().length >= 3 &&
    (needsGuest ? !!guest.trim() : slots.length > 0);
  return (
    <form
      className="bf-past-entry"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !readOnly) {
          save({
            action: 'recordPastService',
            ...service,
            settlement:
              !billed && !future ? settlement(billing, serviceTotal(data, service)) : undefined,
            ...(needsGuest ? { guests: [guest.trim()] } : { slots }),
            meal: meal.trim() || undefined,
            reason: reason.trim(),
          });
        }
      }}
    >
      <fieldset disabled={readOnly}>
        <legend>{future ? 'Schedule breakfast' : 'Record breakfast served'}</legend>
        <p>
          Room {room.number} · {day}
        </p>
        {needsGuest ? (
          <label>
            Guest or booking reference
            <input
              value={guest}
              onChange={(event) => setGuest(event.target.value)}
              maxLength={48}
              required
            />
          </label>
        ) : (
          <div className="bf-past-guests" role="group" aria-label="Guests served">
            {eligible.map(({ person, index }) => (
              <label key={index}>
                <input
                  type="checkbox"
                  checked={slots.includes(index)}
                  onChange={(event) =>
                    setSlots(
                      event.target.checked
                        ? [...slots, index]
                        : slots.filter((slot) => slot !== index),
                    )
                  }
                />
                {person.guest}
              </label>
            ))}
          </div>
        )}
        <ServiceType
          data={data}
          choice={service}
          change={change}
          units={units}
          count={1}
          required={required}
          billed={billed}
          deliveryOnly={deliveryOnly}
        />
        {!billed && (
          <BillingChoice
            b={billing}
            data={data}
            due={serviceTotal(data, service)}
            method={service.method}
          />
        )}
        <label>
          Meal (optional)
          <input value={meal} onChange={(event) => setMeal(event.target.value)} maxLength={120} />
        </label>
        <label>
          Reason for recording
          <ReasonField
            category="breakfast"
            suggestions={serviceReasons([service])}
            value={reason}
            onValueChange={(reasonText) => setReason(reasonText)}
            minLength={3}
            maxLength={160}
            required
          />
        </label>
        <button type="submit" className="bf-main" disabled={!valid || readOnly}>
          <CheckCircle2 size={16} aria-hidden />{' '}
          {deliveryOnly
            ? future
              ? 'Schedule and create bill'
              : 'Create breakfast bill'
            : future
              ? 'Schedule breakfast'
              : 'Confirm breakfast served'}
        </button>
      </fieldset>
    </form>
  );
}

function RoomEditor({
  room,
  data,
  save,
  readOnly,
  historyMode,
}: {
  room: Room;
  data: Board;
  save: (v: Command) => void;
  readOnly: boolean;
  historyMode: boolean;
}) {
  const { rights, methods } = data;
  const people = room.people ?? [];
  const [updatedGuest, setUpdatedGuest] = useState('');
  const [guest, name] = useState(room.people?.length ? '' : room.number),
    [extra, setExtra] = useState(''),
    [reason, explain] = useState(''),
    [instructions, instruct] = useState(''),
    [meal, choose] = useState(''),
    [mode, setMode] = useState<Mode>('restaurant'),
    [method, setMethod] = useState('');
  const [extras, addExtras] = useState<Pick<Command, 'extraBreakfast' | 'extraProtein'>>({});
  const [slots, pick] = useState<number[]>(people.length === 1 ? [0] : []);
  const [quantity, setQuantity] = useState(1);
  const first = people[slots[0] ?? -1];
  const status = first?.status;
  const same = slots.every((i) => people[i]?.status === status && people[i]?.mode === first?.mode);
  const correcting = !!room.people;
  const delivery = first?.mode === 'delivery';
  const reasonInput = (
    <ReasonField
      category="correction"
      placeholder="Reason (required)"
      aria-label="Reason"
      value={reason}
      onValueChange={(reasonText) => explain(reasonText)}
      maxLength={160}
    />
  );
  const guestInput = (
    <input
      placeholder="Guest initials or booking reference"
      aria-label="Guest reference"
      maxLength={48}
      value={guest}
      onChange={(e) => name(e.target.value)}
    />
  );
  const approval = reason.trim().length >= 3;
  const editable = historyMode || (data.day === data.today && !data.closedAt);
  const policy = data.policy;
  const outside = !historyMode && !policy.inHours && rights.afterHours;
  const takingOrders = historyMode || policy.inHours || outside;
  const [overrideReason, justify] = useState('');
  const missingReason = outside && overrideReason.trim().length < 3;
  const exception = historyMode ? reason.trim() : outside ? overrideReason.trim() : undefined;
  const correctable = slots.every(
    (i) =>
      people[i]?.status !== 'served' ||
      (historyMode && people[i].mode === 'restaurant' && !people[i].orderId),
  );

  const automatic =
    policy.extras === 'automatic' &&
    people.filter((p) => p.decision === 'automatic').length < policy.freeExtras;
  const own = slots.some((i) => people[i]?.own);
  const correct = slots.some((i) => people[i]?.correction);
  const assigned = slots.every((i) => people[i]?.assigned);
  const claimed = slots.some((i) => people[i]?.stage === 'claimed');
  const canDeliver =
    assigned ||
    (!policy.requireClaim && !claimed && !slots.some((i) => people[i]?.stage === 'failed'));
  return (
    <>
      {room.changed && <p role="alert">Stay changed. Check with reception before service.</p>}
      <fieldset className="bf-editor" disabled={readOnly}>
        {historyMode && <label className="bf-reason">Correction reason{reasonInput}</label>}
        {outside && editable && (rights.occupancy || rights.requests || rights.guests) && (
          <label>
            Outside breakfast hours · Reason required to register or request a meal
            <ReasonField
              category="afterHours"
              aria-label="After-hours reason"
              value={overrideReason}
              onValueChange={(reasonText) => justify(reasonText)}
              maxLength={160}
              placeholder="Why is service needed now?"
            />
          </label>
        )}
        {people.length > 1 && <small>Select guests together for a single delivery.</small>}
        {people.map((p, i) => (
          <label className="bf-person" data-selected={slots.includes(i)} key={i}>
            <input
              type="checkbox"
              checked={slots.includes(i)}
              onChange={() => {
                setQuantity(1);
                setUpdatedGuest('');
                choose('');
                setMethod('');
                addExtras({});
                pick(slots.includes(i) ? slots.filter((x) => x !== i) : [...slots, i]);
              }}
            />
            <span>
              <b>{p.guest}</b> ·{' '}
              {i === 0
                ? 'Included'
                : p.decision === 'rejected'
                  ? 'Extra rejected'
                  : p.decision === 'automatic'
                    ? 'Automatic extra'
                    : p.pending
                      ? 'Extra requested'
                      : 'Approved extra'}{' '}
              {p.correction && <small>Correction pending · {p.correction.reason}</small>}
              {p.instructions && <small>Kitchen · {p.instructions}</small>}
              {p.meal && (
                <small>
                  {p.meal} · {p.mode === 'delivery' ? 'Room delivery' : 'Restaurant'}
                </small>
              )}
            </span>
            <strong
              className="bf-chip"
              data-tone={
                p.status === 'served' || p.status === 'ready'
                  ? 'good'
                  : p.status === 'pending'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {p.decision === 'rejected'
                ? 'Rejected'
                : p.assigned
                  ? 'My trip'
                  : (p.stage ??
                    (p.scheduled && p.status === 'requested' ? 'Scheduled' : labels[p.status]))}
            </strong>
          </label>
        ))}
        {!people.length && (!editable || !rights.occupancy) && (
          <p>
            {room.people
              ? 'Vacant'
              : data.day === data.today
                ? 'Occupancy unconfirmed. Verify the guest before taking orders.'
                : 'No occupancy was recorded for this service day.'}
          </p>
        )}
        {editable && !!people.length && !room.changed && (
          <>
            {historyMode &&
              data.day !== data.today &&
              rights.identity &&
              data.canCorrect &&
              first &&
              slots.length === 1 && (
                <details key={slots[0]} className="bf-direct">
                  <summary>Correct guest or meal</summary>
                  <label>
                    Guest or booking reference
                    <input
                      maxLength={48}
                      placeholder={first.guest}
                      value={updatedGuest}
                      onChange={(e) => setUpdatedGuest(e.target.value)}
                    />
                  </label>
                  <label>
                    Meal
                    <input
                      maxLength={120}
                      placeholder={first.meal || 'Keep current meal'}
                      value={meal}
                      onChange={(e) => choose(e.target.value)}
                    />
                  </label>
                  {first.orderId && (
                    <small>The original delivery bill and payment will stay linked.</small>
                  )}
                  <button
                    type="button"
                    disabled={!approval || (!updatedGuest.trim() && !meal.trim())}
                    onClick={() =>
                      save({
                        action: 'amendGuest',
                        slots,
                        reason,
                        guests: [updatedGuest.trim() || first.guest],
                        meal: meal.trim() || undefined,
                      })
                    }
                  >
                    Save guest correction
                  </button>
                </details>
              )}
            {!same && <p>Select guests at the same stage with the same service method.</p>}
            {correct && (
              <div>
                <p>Correction awaiting another reviewer.</p>
                {rights.correct &&
                  slots.every((i) => people[i]?.correction && !people[i]?.correction?.own) && (
                    <>
                      {!historyMode && reasonInput}
                      <div className="bf-row">
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'confirmReset', slots, reason })}
                        >
                          Approve correction
                        </button>
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'denyReset', slots, reason })}
                        >
                          Reject correction
                        </button>
                      </div>
                    </>
                  )}
              </div>
            )}
            {same && !correct && first && correctable && (
              <>
                {!historyMode && status === 'waiting' && takingOrders && rights.requests && (
                  <>
                    <div className="bf-row">
                      <button
                        aria-pressed={mode === 'restaurant'}
                        onClick={() => setMode('restaurant')}
                      >
                        Restaurant · Free
                      </button>
                      <button
                        disabled={!policy.delivery}
                        aria-pressed={mode === 'delivery'}
                        onClick={() => setMode('delivery')}
                      >
                        Delivery · {money(data.deliveryMinor)}
                      </button>
                    </div>
                    <label>
                      Breakfast selection
                      <input
                        placeholder="E.g. Omelette and toast"
                        maxLength={120}
                        value={meal}
                        onChange={(e) => choose(e.target.value)}
                      />
                    </label>
                    <label>
                      Kitchen instructions (optional)
                      <input
                        placeholder="Allergies or changes"
                        maxLength={160}
                        value={instructions}
                        onChange={(e) => instruct(e.target.value)}
                      />
                    </label>
                    <button
                      className="bf-main"
                      disabled={!meal.trim() || missingReason}
                      onClick={() =>
                        save({
                          action: 'request',
                          reason: exception,
                          mode,
                          meal,
                          slots,
                          instructions: instructions.trim() || undefined,
                        })
                      }
                    >
                      Request breakfast
                    </button>
                  </>
                )}
                {(status === 'waiting' || status === 'pending') && rights.requests && (
                  <div className="bf-row">
                    <button
                      disabled={historyMode && !approval}
                      onClick={() => save({ action: 'decline', slots, reason: exception })}
                    >
                      Mark declined
                    </button>
                    <button
                      disabled={historyMode && !approval}
                      onClick={() => save({ action: 'missed', slots, reason: exception })}
                    >
                      Mark no-show
                    </button>
                  </div>
                )}
                {!historyMode &&
                  status === 'requested' &&
                  rights.prepare &&
                  slots.every((i) => !people[i]?.stage) && (
                    <button onClick={() => save({ action: 'accept', slots })}>
                      Accept in kitchen
                    </button>
                  )}
                {!historyMode &&
                  status === 'requested' &&
                  rights.prepare &&
                  slots.every((i) => people[i]?.stage === 'accepted') && (
                    <button onClick={() => save({ action: 'prepare', slots })}>
                      Start preparing
                    </button>
                  )}
                {!historyMode &&
                  status === 'requested' &&
                  rights.prepare &&
                  (!policy.requirePreparation ||
                    slots.every((i) => people[i]?.stage === 'preparing')) && (
                    <button className="bf-main" onClick={() => save({ action: 'ready', slots })}>
                      Mark ready
                    </button>
                  )}
                {!historyMode &&
                  status === 'ready' &&
                  delivery &&
                  rights.delivery &&
                  (!claimed ? (
                    <button onClick={() => save({ action: 'claim', slots })}>Claim delivery</button>
                  ) : assigned ? (
                    <details>
                      <summary>Delivery failed</summary>
                      {!historyMode && reasonInput}
                      <button
                        disabled={!approval}
                        onClick={() => save({ action: 'fail', slots, reason })}
                      >
                        Release trip without charge
                      </button>
                    </details>
                  ) : (
                    <p>Check the assigned runner for each meal.</p>
                  ))}
                {!historyMode &&
                  status === 'ready' &&
                  (delivery ? rights.delivery && canDeliver : rights.requests) && (
                    <>
                      {!first.orderId && (rights.payment || rights.delivery) && (
                        <ExtraFields
                          data={data}
                          value={extras}
                          change={(e) => addExtras({ ...extras, ...e })}
                        />
                      )}
                      {!delivery && !first.orderId && !!serviceTotal(data, extras) && (
                        <select
                          aria-label="Payment method"
                          value={method}
                          onChange={(e) => setMethod(e.target.value)}
                        >
                          <option value="">Choose payment method</option>
                          {methods.map((m) => (
                            <option key={m} value={m}>
                              {methodName(m)}
                            </option>
                          ))}
                        </select>
                      )}
                      {delivery &&
                        !first.orderId &&
                        (methods.length ? (
                          <>
                            <small>
                              Confirm only after delivery. One unpaid bill for {slots.length}{' '}
                              guest(s). Verify payment separately.
                            </small>
                            <div className="bf-row bf-quantity">
                              <strong>Delivery charge</strong>
                              <button
                                aria-label="Decrease delivery quantity"
                                disabled={quantity <= 1}
                                onClick={() => setQuantity(quantity - 1)}
                              >
                                −
                              </button>
                              <output aria-label="Delivery quantity">{quantity}</output>
                              <button
                                aria-label="Increase delivery quantity"
                                disabled={!policy.multiUnit || quantity >= slots.length}
                                onClick={() => setQuantity(quantity + 1)}
                              >
                                +
                              </button>
                              <b>× {money(data.deliveryMinor)}</b>
                            </div>
                            <select
                              aria-label="Payment method"
                              value={method}
                              onChange={(e) => setMethod(e.target.value)}
                            >
                              <option value="">Choose payment method</option>
                              {methods.map((m) => (
                                <option value={m} key={m}>
                                  {methodName(m)}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : (
                          <p>
                            Ask staff with Rooms access to confirm delivery. An enabled POS or
                            transfer method is required.
                          </p>
                        ))}
                      <button
                        className="bf-main"
                        disabled={
                          (delivery || !!serviceTotal(data, extras)) &&
                          !first.orderId &&
                          !methods.includes(method)
                        }
                        onClick={() =>
                          save({
                            action: 'serve',
                            slots,
                            quantity: delivery && !first.orderId ? quantity : undefined,
                            ...(!first.orderId && extras),
                            method:
                              (delivery || serviceTotal(data, extras)) && !first.orderId
                                ? method
                                : undefined,
                          })
                        }
                      >
                        {delivery
                          ? first.orderId
                            ? 'Confirm delivery · already billed'
                            : 'Confirm delivery · bill ' +
                              money(data.deliveryMinor * quantity + serviceTotal(data, extras))
                          : first.orderId
                            ? 'Confirm served · already billed'
                            : serviceTotal(data, extras)
                              ? 'Confirm served · bill ' + money(serviceTotal(data, extras))
                              : 'Confirm served · Free'}
                      </button>
                    </>
                  )}
                {status === 'pending' && own && (
                  <p>Waiting for another authorised employee to review.</p>
                )}
                {(status === 'pending' ? rights.approve && !own : rights.correct) &&
                  status !== 'waiting' && (
                    <details>
                      <summary>
                        {status === 'pending'
                          ? 'Approve extra'
                          : policy.corrections === 'approval'
                            ? 'Request correction'
                            : 'Reopen selection'}
                      </summary>
                      {!historyMode && reasonInput}
                      <button
                        disabled={!approval}
                        onClick={() =>
                          save({
                            action: status === 'pending' ? 'approve' : 'reset',
                            slots,
                            reason,
                          })
                        }
                      >
                        {status === 'pending'
                          ? 'Approve complimentary extra'
                          : policy.corrections === 'approval'
                            ? 'Submit for review'
                            : 'Return to register'}
                      </button>
                      {status === 'pending' && (
                        <button
                          disabled={!approval}
                          onClick={() => save({ action: 'reject', slots, reason })}
                        >
                          Reject extra
                        </button>
                      )}
                    </details>
                  )}
              </>
            )}
            {rights.guests && takingOrders && people.length < 12 && (
              <details>
                <summary>Add guest</summary>
                <input
                  placeholder="Guest initials or booking reference"
                  aria-label="Additional guest reference"
                  maxLength={48}
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                />
                <button
                  disabled={!extra.trim() || missingReason || (historyMode && !approval)}
                  onClick={() => save({ action: 'add', guests: [extra], reason: exception })}
                >
                  {automatic ? 'Add complimentary guest' : 'Add for supervisor approval'}
                </button>
              </details>
            )}
          </>
        )}
        {editable &&
          rights.occupancy &&
          takingOrders &&
          (!people.length || people.every((p) => p.status === 'waiting')) && (
            <details open={!people.length}>
              <summary>{people.length ? 'Correct occupancy' : 'Confirm occupancy'}</summary>
              {guestInput}
              {correcting && !historyMode && reasonInput}
              <div className="bf-row">
                <button
                  className="bf-main"
                  disabled={
                    !guest.trim() || missingReason || ((correcting || historyMode) && !approval)
                  }
                  onClick={() =>
                    save({
                      action: 'register',
                      guests: [guest],
                      reason: correcting ? reason : exception,
                    })
                  }
                >
                  Confirm occupied
                </button>
                {!room.activeStay && (
                  <button
                    disabled={correcting && !approval}
                    onClick={() =>
                      save({
                        action: 'vacant',
                        reason: correcting || historyMode ? reason : undefined,
                      })
                    }
                  >
                    Mark vacant
                  </button>
                )}
              </div>
              {people.length > 1 && <small>Replacing occupants clears unserved approvals.</small>}
            </details>
          )}
      </fieldset>
    </>
  );
}

export function BreakfastSettlement({
  expanded = false,
  bill,
  outlet,
  refresh,
  disabled,
  busy,
}: {
  expanded?: boolean;
  bill: Board['bills'][number];
  outlet: string;
  refresh: () => Promise<unknown>;
  disabled: boolean;
  busy: (v: boolean) => void;
}) {
  const [message, notice] = useState('');
  return (
    <details className="bf-payment" open={expanded || undefined}>
      <summary hidden={expanded}>Record delivery payment</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (disabled) return;
          const fields = new FormData(e.currentTarget);
          const amount = Number(fields.get('amount'));
          if (!Number.isFinite(amount) || amount !== bill.due / 100)
            return notice('The amount must match this bill.');
          busy(true);
          notice('');
          try {
            await api(
              '/api/v1/staff/outlets/' +
                outlet +
                '/manual-payments/' +
                bill.id +
                '/breakfast-confirm',
              {
                method: 'POST',
                body: JSON.stringify({
                  expectedMethod: bill.method,
                  amountMinor: bill.due,
                  reference: fields.get('reference'),
                }),
              },
            );
            notice('Payment recorded. Refresh the register to check the bill.');
          } catch (e) {
            notice(e instanceof ApiError ? e.message : 'Check the bill before retrying.');
          } finally {
            await refresh();
            busy(false);
          }
        }}
      >
        <fieldset disabled={disabled}>
          <small>
            Verify the bank credit or terminal approval for {bill.number} before recording payment.
          </small>
          <label>
            Amount received (NGN)
            <input
              name="amount"
              required
              type="number"
              min="0.01"
              step="0.01"
              defaultValue={(bill.due / 100).toFixed(2)}
            />
          </label>
          <label>
            {bill.method === 'manual_pos' ? 'Terminal RRN' : 'Credited bank reference'}
            (optional) <input name="reference" minLength={4} maxLength={80} />
          </label>
          <button className="bf-main">Confirm verified payment</button>
        </fieldset>
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
}
