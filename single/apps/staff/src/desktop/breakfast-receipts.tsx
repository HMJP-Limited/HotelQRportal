import { OrderTimes } from '../features/order-times';
import { resultText, ServiceButtons, BillLines, serviceTotal } from './breakfast-services.js';
import { matchesOrderLabel } from '../features/assisted-orders/order-label-search.js';
import { BulkPayments } from '../features/till/bulk-payments.js';
import { BreakfastBatch } from '../desktop/breakfast-batch.js';
import { BulkMove, AssignmentRow } from '../features/assisted-orders/reassign.js';
import { useNavigate, Link } from '@tanstack/react-router';
import { Fragment, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  ReceiptText,
  Printer,
  Plus,
  CheckCircle2,
  Clock3,
  Archive,
  RefreshCw,
  Search,
} from 'lucide-react';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import {
  type Board,
  type Command,
  PastBreakfast,
  BreakfastSettlement,
} from '../desktop/breakfast.js';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import {
  printPosOrder,
  orderDocument,
  browserDocument,
} from '../features/assisted-orders/order-document.js';
import '../desktop/breakfast.css';
import '../desktop/breakfast-receipts.css';

const statusViews = [
  { id: 'all', name: 'All documents' },
  { id: 'paid', name: 'Paid' },
  { id: 'due', name: 'Balance due' },
  { id: 'executive', name: 'Executive orders' },
  { id: 'inactive', name: 'Inactive' },
] as const;
const money = (minor: number) =>
  Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(minor / 100);

export function BreakfastReceipts({
  propertyId,
  day,
  changeDay,
  register,
}: {
  propertyId: string;
  day?: string;
  changeDay?: (day: string) => void;
  register?: (day: string) => void;
}) {
  const nav = useNavigate();
  const navigate = ({ search }: { search: { propertyId: string; day?: string } }) =>
    changeDay ? changeDay(search.day ?? '') : nav({ to: '/breakfast-receipts', search });
  const [creating, create] = useState(false);
  const [target, selectRoom] = useState('');
  const [paying, pay] = useState('');
  const [created, showCreated] = useState('');
  const user = currentUser()!;
  const [term, search] = useState(''),
    [status, filter] = useState<(typeof statusViews)[number]['id']>('all'),
    [notice, say] = useState<{ message: string; error?: boolean }>(),
    [busy, lock] = useState(false);
  const q = useQuery({
    queryKey: ['breakfast-documents', propertyId, user.id, day],
    queryFn: ({ signal }) =>
      api<Board>(
        '/api/v1/staff/breakfast/' +
          propertyId +
          '?propertyId=' +
          propertyId +
          (day ? '&day=' + day : ''),
        { signal },
      ),
    retry: false,
    gcTime: 0,
    refetchInterval: busy ? false : 15000,
  });
  const client = useQueryClient();
  const data = q.data?.rights.financial || q.data?.rights.payment ? q.data : undefined;
  const room = data?.rooms.find((r) => r.id === target);
  async function makeOrder(command: Command) {
    if (!room || !data?.canRecord || busy || !serviceTotal(data, command)) return;
    lock(true);
    say(undefined);
    try {
      const result = await api<{ orderId: string }>(
        '/api/v1/staff/breakfast/' + propertyId + '?propertyId=' + propertyId,
        {
          method: 'POST',
          body: JSON.stringify({
            ...command,
            amendHistory: true,
            requestId: crypto.randomUUID(),
            roomId: room.id,
            day: data.day,
            revision: room.revision,
            policyRevision: data.policy.revision,
          }),
        },
      );
      showCreated(result.orderId);
      create(false);
      selectRoom('');
      filter('all');
      search('');
      say({
        message:
          'Room ' +
          room.number +
          ' · ' +
          resultText(command.settlement, data.executiveDirect) +
          ' · ' +
          data.day +
          '.',
      });
    } catch (error) {
      say({
        error: true,
        message: error instanceof Error ? error.message : 'Check the bill before retrying.',
      });
    } finally {
      await q.refetch();
      lock(false);
    }
  }
  const canPrint = (outlet: string | null | undefined) =>
    !!outlet &&
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === outlet) &&
        (ASSISTED_ORDER_ROLES.some((a) => a === r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    );
  const documents = (data?.bills ?? []).map((b) => ({
    ...b,
    outlet: b.outletId ?? data?.reportOutlet ?? data?.outlet,
    room: data?.rooms.find((r) =>
      r.people?.some((g) => g.orderId === b.id || g.extraOrderIds?.includes(b.id)),
    )?.number,
    group: ['cancelled', 'expired', 'voided', 'refunded'].includes(b.status)
      ? ('inactive' as const)
      : b.method === 'owner_internal'
        ? ('executive' as const)
        : b.due
          ? ('due' as const)
          : ('paid' as const),
  }));
  documents.sort((a, b) => Number(b.id === created) - Number(a.id === created));
  async function download(rows: typeof documents) {
    if (!data || busy || q.isError) return;
    lock(true);
    try {
      const { saveA4 } = await import('../features/a4-report.js');
      const message = await saveA4({
        hotel: data.propertyName,
        title: rows.length === 1 ? 'Breakfast document' : 'Breakfast receipts',
        description: data.day + '   /   ' + rows.length + ' document(s)   /   ' + data.zone,
        zone: data.zone,
        name: 'Breakfast-receipts-' + data.day,
        sections: rows.flatMap((b) => [
          {
            title: 'Room ' + (b.room || '—') + '   /   ' + b.number,
            headers: ['Service', 'Qty', 'Rate', 'Amount'],
            widths: [46, 10, 22, 22],
            rows: [
              ...(b.lines || []).map((l) => [
                l.name,
                l.quantity,
                money(l.unitMinor),
                money(l.total),
              ]),
              ...((b.gross ?? b.total) > b.total
                ? [['Credits', '', '', money(b.total - b.gross!)]]
                : []),
              ['Total', '', '', money(b.total)],
            ],
          },
          {
            title: b.group === 'inactive' ? b.status.toUpperCase() : b.group.toUpperCase(),
            headers: ['Record', 'Staff', 'Method', 'Balance due'],
            widths: [18, 34, 26, 22],
            rows: [
              [
                b.dailyNumber,
                b.staffName,
                b.method.replaceAll('_', ' '),
                b.group === 'inactive' ? '—' : money(b.due),
              ],
            ],
          },
        ]),
      });
      say({ message });
    } catch (e) {
      say({
        message: e instanceof Error ? e.message : 'Unable to export breakfast receipts.',
        error: true,
      });
    } finally {
      lock(false);
    }
  }
  const counts = { all: documents.length, paid: 0, due: 0, executive: 0, inactive: 0 };
  let dueTotal = 0;
  let paidTotal = 0;
  for (const document of documents) {
    counts[document.group]++;
    if (document.group === 'paid') paidTotal += document.total;
    if (document.group === 'due') dueTotal += document.due;
  }
  const query = term
    .trim()
    .toLowerCase()
    .replace(/^#/, '')
    .replace(/^record id[:\s]+/, '');
  const bills = documents.filter(
    (b) =>
      (status === 'all' || b.group === status) &&
      (matchesOrderLabel(query, {
        paymentState:
          b.group === 'inactive'
            ? null
            : b.group === 'executive'
              ? 'owner'
              : (b.paymentState ?? (b.group === 'paid' ? 'paid' : 'pending')),
        breakfast: true,
        status: b.status,
      }) ??
        [
          'Room ' + (b.room ?? ''),
          b.number,
          b.dailyNumber ?? '',
          b.method.replaceAll('_', ' '),
        ].some((value) => value.toLowerCase().includes(query))),
  );
  const paid = bills.filter((b) => b.group === 'paid' && canPrint(b.outlet));
  const printDisabled = busy || q.isFetching || q.isError;
  async function print(rows: typeof bills) {
    if (
      printDisabled ||
      !rows.length ||
      rows.some((row) => !canPrint(row.outlet) || row.group === 'inactive')
    )
      return;
    lock(true);
    say(undefined);
    let submitted = 0;
    try {
      if (!pos && rows.length > 1) {
        const { PDFDocument } = await import('pdf-lib');
        const batch = await PDFDocument.create();
        for (const b of rows) {
          if (currentUser()?.id !== user.id) throw Error();
          const { blob } = await orderDocument(b.outlet!, b.id, 'document=sales&print=1');
          const doc = await PDFDocument.load(await blob.arrayBuffer());
          for (const page of await batch.copyPages(doc, doc.getPageIndices())) batch.addPage(page);
        }
        if (currentUser()?.id !== user.id) throw Error();
        browserDocument(
          new Blob([new Uint8Array(await batch.save())], { type: 'application/pdf' }),
          'breakfast-' + data?.day + '.pdf',
          true,
        );
        say({ message: 'Opened ' + rows.length + ' receipts in print preview.' });
      } else {
        for (const b of rows) {
          if (currentUser()?.id !== user.id) throw Error();
          const result = await printPosOrder(
            b.outlet!,
            b.id,
            'document=' + (b.due ? 'check' : 'sales'),
          );
          if (pos && !result?.startsWith('Submitted')) throw Error();
          submitted++;
          say({
            message: pos
              ? submitted + ' of ' + rows.length + ' submitted to Windows. Check print output.'
              : 'Document opened in print preview.',
          });
        }
      }
    } catch {
      say({
        error: true,
        message: pos
          ? 'Printing stopped after ' +
            submitted +
            ' of ' +
            rows.length +
            ' jobs. Check print history before retrying.'
          : 'Could not open print preview. Try again.',
      });
    } finally {
      lock(false);
    }
  }
  return (
    <main className="bf-receipts">
      <header className="bf-heading">
        <div className="bf-title">
          <span className="bf-mark">
            <ReceiptText size={23} aria-hidden />
          </span>
          <div>
            <h1>Breakfast receipts</h1>
            <p>Review breakfast charges, executive orders and receipts.</p>
          </div>
        </div>
        <div className="bf-heading-actions">
          {data && !data.analytics && (
            <BreakfastBatch
              key={data.day}
              receipts
              data={data}
              propertyId={propertyId}
              disabled={busy || q.isError || creating}
              done={(message) => {
                say({ message });
                search('');
                filter('all');
                showCreated('');
              }}
            />
          )}
          {data?.canRecord && (
            <button
              className="ops-button bf-main"
              disabled={busy || q.isError}
              aria-expanded={creating}
              onClick={() => {
                create(!creating);
                say(undefined);
                selectRoom(data.rooms.find((r) => r.number === term.trim())?.id ?? '');
              }}
            >
              <Plus size={16} />
              {creating ? 'Cancel order' : 'New breakfast order'}
            </button>
          )}
          {register ? (
            <button className="ops-button" onClick={() => register(day || data?.day || '')}>
              {data?.analytics ? 'Breakfast analytics' : 'Breakfast register'}
            </button>
          ) : (
            <Link
              className="ops-button"
              to="/breakfast"
              search={{ propertyId, day: day || data?.day }}
            >
              <ArrowLeft size={16} aria-hidden />{' '}
              {data?.analytics ? 'Breakfast analytics' : 'Breakfast register'}
            </Link>
          )}
        </div>
      </header>
      {data && (
        <ServiceButtons
          key={data.day}
          data={data}
          propertyId={propertyId}
          selected={
            client.getQueryData<string[]>(['bf-selection', propertyId, user.id, data.day]) ?? []
          }
          disabled={busy || q.isError || creating}
          done={(message, _, bill) => {
            say({ message });
            showCreated(bill ?? '');
            search('');
            filter('all');
          }}
        />
      )}
      <fieldset className="bf-receipt-controls" disabled={busy}>
        <label>
          Service date
          <span className="bf-receipt-field">
            <CalendarDays size={17} aria-hidden />
            <input
              type="date"
              value={day || data?.day || ''}
              max={data?.canRecord ? undefined : data?.today}
              onChange={(e) => {
                selectRoom('');
                showCreated('');
                void navigate({ search: { propertyId, day: e.target.value || undefined } });
                say(undefined);
              }}
            />
          </span>
        </label>
        <button
          className="ops-button"
          disabled={!day || day === data?.today}
          onClick={() => {
            selectRoom('');
            showCreated('');
            void navigate({ search: { propertyId } });
            say(undefined);
          }}
        >
          Today
        </button>
        <label>
          Find a receipt
          <span className="bf-receipt-field">
            <Search size={17} aria-hidden />
            <input
              type="search"
              placeholder="Room, order, Record ID or label"
              value={term}
              onChange={(e) => {
                search(e.target.value);
                say(undefined);
              }}
            />
          </span>
        </label>
        <button className="ops-button" disabled={q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw size={16} aria-hidden /> Refresh
        </button>
      </fieldset>
      {creating && data?.canRecord && (
        <section className="bf-quick bf" aria-label="New breakfast order">
          <div>
            <h2>Breakfast services</h2>
            <small>Service date · {data.day}</small>
            <label>
              Room
              <select
                aria-label="Delivery room"
                value={target}
                disabled={busy}
                onChange={(e) => selectRoom(e.target.value)}
              >
                <option value="">Choose a room</option>
                {data.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.number}
                    {r.people?.some((g) => g.orderId) ? ' · Existing bill' : ''}
                  </option>
                ))}
              </select>
            </label>
            <small>
              Each delivery unit costs {money(data.deliveryMinor)}. Use the register for
              complimentary dine-in service.
            </small>
          </div>
          {room && (
            <PastBreakfast
              key={data.day + room.id + room.revision}
              deliveryOnly
              room={room}
              data={data}
              day={data.day}
              readOnly={busy || q.isError}
              save={makeOrder}
            />
          )}
        </section>
      )}
      {q.isError && (
        <p role="alert" className="bf-receipt-notice" data-error="true">
          Breakfast receipts could not load. Check your connection or refresh the page.
        </p>
      )}
      {q.isPending && (
        <p role="status" className="bf-receipt-notice">
          Loading breakfast receipts…
        </p>
      )}
      {!q.isPending && !q.isError && !data && (
        <p role="alert" className="bf-receipt-notice" data-error="true">
          Breakfast finance access is required to view these documents.
        </p>
      )}
      {notice && (
        <p
          role={notice.error ? 'alert' : 'status'}
          className="bf-receipt-notice"
          data-error={notice.error}
        >
          {notice.message}
        </p>
      )}
      {data && !q.isError && (
        <>
          <nav className="bf-receipt-views" aria-label="Filter by payment status">
            {statusViews.map((view) => (
              <button
                key={view.id}
                data-view={view.id}
                type="button"
                aria-pressed={view.id === status}
                onClick={() => {
                  filter(view.id);
                  say(undefined);
                }}
              >
                {view.id === 'paid' ? (
                  <CheckCircle2 />
                ) : view.id === 'due' ? (
                  <Clock3 />
                ) : view.id === 'all' ? (
                  <ReceiptText />
                ) : (
                  <Archive />
                )}
                <span>{view.name}</span>
                <strong>{counts[view.id]}</strong>
                {view.id === 'paid' && <small>{money(paidTotal)} in paid receipts</small>}
                {view.id === 'due' && <small>{money(dueTotal)} outstanding</small>}
              </button>
            ))}
          </nav>
          <section className="bf-receipt-list" aria-labelledby="breakfast-document-list">
            <header className="bf-receipt-list-heading">
              <div>
                <h2 id="breakfast-document-list">Breakfast documents</h2>
                <small role="status">
                  {bills.length} {bills.length === 1 ? 'document' : 'documents'} · {data.zone}
                </small>
              </div>
              {data.rights.payment && data.paymentOutlet && (
                <BulkPayments
                  breakfast
                  outletId={data.paymentOutlet}
                  disabled={printDisabled}
                  bills={bills
                    .filter(
                      (b) =>
                        b.group === 'due' &&
                        !b.executivePending &&
                        b.outlet === data.paymentOutlet &&
                        !(data.policy.independentPayment && b.ownDelivery),
                    )
                    .map((b) => ({
                      ...b,
                      revision: b.financialRevision,
                      dueMinor: b.due,
                      destination: 'Room ' + b.room,
                    }))}
                />
              )}
              {!data.analytics && (
                <BulkMove
                  key={day}
                  propertyId={propertyId}
                  disabled={printDisabled}
                  onSuccess={(message) => say({ message })}
                  orders={bills.map((order) => ({
                    order,
                    amount: money(order.total),
                    location: 'Room ' + (order.room ?? '—'),
                  }))}
                />
              )}
              {data.analytics ? (
                <button
                  className="ops-button is-primary"
                  disabled={!bills.length || printDisabled}
                  onClick={() => void download(bills)}
                >
                  Download PDF ({bills.length})
                </button>
              ) : (
                <button
                  className="ops-button is-primary"
                  disabled={!paid.length || printDisabled}
                  onClick={() => void print(paid)}
                >
                  <Printer size={16} aria-hidden /> Print paid ({paid.length})
                </button>
              )}
            </header>
            {!bills.length && (
              <div className="bf-receipt-empty">
                <ReceiptText size={26} aria-hidden />
                <h3>
                  {term || status !== 'all'
                    ? 'No matching documents'
                    : 'No breakfast deliveries recorded'}
                </h3>
                <p>
                  {term || status !== 'all'
                    ? 'Clear the search and payment filter to see all documents.'
                    : 'Choose another service date to view its breakfast documents.'}
                </p>
                {(term || status !== 'all') && (
                  <button
                    className="ops-button"
                    onClick={() => {
                      search('');
                      filter('all');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
            {!!bills.length && (
              <div
                className="receipt-scroll"
                tabIndex={0}
                role="region"
                aria-label="Breakfast documents"
              >
                <table className="receipt-grid" aria-labelledby="breakfast-document-list">
                  <thead>
                    <tr>
                      {[
                        'Room',
                        'Order ID',
                        'Record ID',
                        'Order taker',
                        'Service breakdown',
                        'Amount',
                        'Status',
                        'Actions',
                      ].map((label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {bills.map((b) => {
                      const canRecord =
                        b.group === 'due' &&
                        !b.executivePending &&
                        data.rights.payment &&
                        !!b.outlet &&
                        data.paymentOutlet === b.outlet;
                      const independent = data.policy.independentPayment && b.ownDelivery;
                      return (
                        <Fragment key={b.id}>
                          <tr data-created={created === b.id}>
                            <th scope="row">{b.room ?? '—'}</th>
                            <td>
                              {b.number}
                              <OrderTimes order={b} />
                            </td>
                            <td>{b.dailyNumber ?? '—'}</td>
                            <td>
                              {data.analytics ? (
                                b.staffName || '—'
                              ) : (
                                <AssignmentRow
                                  compact
                                  order={b}
                                  propertyId={propertyId}
                                  location={'Breakfast · Room ' + (b.room ?? '—')}
                                  amount={money(b.total)}
                                  disabled={busy || q.isError}
                                  onSuccess={(message) => say({ message })}
                                />
                              )}
                            </td>
                            <td>
                              <BillLines bill={b} />
                            </td>
                            <td>
                              <strong>{money(b.total)}</strong>
                            </td>
                            <td>
                              <span
                                className="bf-chip"
                                data-tone={
                                  b.group === 'inactive' ? 'neutral' : b.due ? 'warning' : 'good'
                                }
                              >
                                {b.group === 'executive'
                                  ? 'Executive order'
                                  : b.executivePending
                                    ? 'Executive review'
                                    : b.group === 'inactive'
                                      ? b.status
                                      : b.method === 'owner_internal'
                                        ? ('executive' as const)
                                        : b.due
                                          ? b.due < b.total
                                            ? 'Partially paid'
                                            : 'Not Paid'
                                          : 'Paid'}
                              </span>
                              {b.group === 'due' && b.due < b.total && (
                                <small> {money(b.due)} due</small>
                              )}
                            </td>
                            <td>
                              <div className="receipt-actions">
                                {canRecord &&
                                  (independent ? (
                                    <small>Second verifier required</small>
                                  ) : (
                                    <button
                                      type="button"
                                      className="ops-button"
                                      aria-expanded={paying === b.id}
                                      aria-label={'Record breakfast payment for ' + b.number}
                                      disabled={busy || q.isError}
                                      onClick={() => pay(paying === b.id ? '' : b.id)}
                                    >
                                      Pay
                                    </button>
                                  ))}
                                {data.analytics ? (
                                  <button
                                    type="button"
                                    className="ops-button"
                                    disabled={printDisabled}
                                    aria-label={'Download PDF for ' + b.number}
                                    onClick={() => void download([b])}
                                  >
                                    PDF
                                  </button>
                                ) : (
                                  <button
                                    className="ops-button"
                                    aria-label={
                                      (b.due ? 'Print guest check' : 'Print receipt') +
                                      ' for ' +
                                      b.number
                                    }
                                    disabled={
                                      printDisabled || !canPrint(b.outlet) || b.group === 'inactive'
                                    }
                                    title={
                                      canPrint(b.outlet)
                                        ? b.due
                                          ? 'Print guest check'
                                          : 'Print receipt'
                                        : 'Order access at this outlet is required'
                                    }
                                    onClick={() => void print([b])}
                                  >
                                    <Printer size={16} aria-hidden />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {canRecord && !independent && b.outlet && paying === b.id && (
                            <tr>
                              <td colSpan={8}>
                                <div className="bf-quick-pay bf">
                                  <BreakfastSettlement
                                    expanded
                                    bill={b}
                                    outlet={b.outlet}
                                    disabled={busy || q.isError}
                                    busy={lock}
                                    refresh={async () => {
                                      const result = await q.refetch();
                                      if (result.data?.bills.some((x) => x.id === b.id && !x.due)) {
                                        showCreated(b.id);
                                        filter('all');
                                        say({
                                          message:
                                            'Payment confirmed for ' +
                                            b.number +
                                            '. Select Print receipt.',
                                        });
                                      }
                                    }}
                                  />
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
