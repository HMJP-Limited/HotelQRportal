import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpDown,
  Check,
  ChefHat,
  Eye,
  Printer,
  X,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { OrderTimes } from '../order-times';
import {
  ageMinutes,
  duration,
  hasAllergy,
  hasPrintIssue,
  stationName,
  type Ticket,
  type TicketItem,
  type KitchenCommand,
} from './types';
import './register.css';

type Entry = { ticket: Ticket; items: TicketItem[] };
export const units = ({ items }: Entry) => items.reduce((n, i) => n + i.quantity, 0);
export function compareTickets(sort: string, a: Entry, b: Entry) {
  const direction = sort.endsWith('-desc') || sort === 'newest' ? -1 : 1;
  const diff = sort.startsWith('number')
    ? a.ticket.number.localeCompare(b.ticket.number, undefined, { numeric: true })
    : sort.startsWith('units')
      ? units(a) - units(b)
      : Date.parse(a.ticket.executiveRequestedAt ?? a.ticket.placedAt) -
        Date.parse(b.ticket.executiveRequestedAt ?? b.ticket.placedAt);
  return direction * (diff || a.ticket.id.localeCompare(b.ticket.id));
}
function Drawer({
  close,
  children,
  number,
}: {
  close: () => void;
  children: ReactNode;
  number: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={'Ticket details ' + number}
      className="kds-drawer"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <header>
          <strong>Ticket details</strong>
          <button
            type="button"
            className="kitchen-button"
            title="Close details"
            aria-label="Close details"
            onClick={close}
          >
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Register({
  rows,
  sort,
  setSort,
  now,
  busy,
  advance,
  run,
  print,
  details,
  kitchenFor,
}: {
  rows: Entry[];
  sort: string;
  setSort: (s: string) => void;
  now: number;
  busy: boolean;
  advance: boolean;
  run: (cmd: KitchenCommand) => void;
  print: (entry: Entry) => void;
  details: (entry: Entry) => ReactNode;
  kitchenFor: (item: TicketItem) => string;
}) {
  const [size, resize] = useState(10),
    [index, go] = useState(0),
    [id, select] = useState('');
  const pages = Math.max(1, Math.ceil(rows.length / size)),
    page = Math.min(index, pages - 1),
    start = page * size;
  const current = rows.find((r) => r.ticket.id === id);
  useEffect(() => {
    if (!current) select('');
  }, [current]);
  useEffect(() => {
    go(page);
  }, [page]);
  const heading = (text: string, field: string) => {
    const asc = field === 'time' ? 'oldest' : field,
      desc = field === 'time' ? 'newest' : field + '-desc';
    const Icon = sort === asc ? ArrowUp : sort === desc ? ArrowDown : ArrowUpDown;
    return (
      <th
        scope="col"
        aria-sort={sort === asc ? 'ascending' : sort === desc ? 'descending' : 'none'}
      >
        <button onClick={() => setSort(sort === asc ? desc : asc)}>
          {text}
          <Icon size={14} />
        </button>
      </th>
    );
  };
  return (
    <div className="kds-list">
      <div className="kds-scroll" role="region" tabIndex={0} aria-label="Ticket list">
        <table aria-label="Preparation queue">
          <thead>
            <tr>
              {heading('Ticket', 'number')}
              {heading('Order time', 'time')}
              <th scope="col">Items &amp; routing</th>
              {heading('Units', 'units')}
              <th scope="col">Stage</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + size).map((entry) => {
              const { ticket: t, items } = entry,
                open = () => select(t.id),
                fresh = t.status === 'placed',
                prep = t.status === 'preparing',
                age = ageMinutes(t, now);
              const action = fresh
                ? 'Accept ticket'
                : prep
                  ? 'Review before handoff'
                  : 'Start preparing';
              const alert = hasAllergy({ ...t, items });
              return (
                <tr key={t.id} data-selected={id === t.id}>
                  <th scope="row">
                    <button className="kds-link" onClick={open}>
                      #{t.number}
                    </button>
                    {t.dailyNumber && <small>Record {t.dailyNumber}</small>}
                    <small data-warn={age !== null && age >= 30}>{duration(age)} elapsed</small>
                  </th>
                  <td>
                    <OrderTimes order={t} />
                  </td>
                  <td>
                    <strong>
                      {items
                        .slice(0, 2)
                        .map((i) => i.quantity + ' × ' + (i.menuItemSnapshot.name || 'Item'))
                        .join(', ')}
                      {items.length > 2 ? ' +' + (items.length - 2) : ''}
                    </strong>
                    <small>
                      {[
                        ...new Set(
                          items.map(
                            (i) => kitchenFor(i) || stationName(i.outletMenuItem.kitchenStation),
                          ),
                        ),
                      ].join(' · ')}
                    </small>
                    {alert && <b>Allergy flagged</b>}
                    {hasPrintIssue(t) && <b>Print issue</b>}
                    {(t.notes || items.some((i) => i.menuItemSnapshot.notes)) && <b>Notes</b>}
                  </td>
                  <td>
                    {units(entry)}
                    <small>
                      {items.filter((i) => i.status === 'done').length}/{items.length} lines done
                    </small>
                  </td>
                  <td>
                    <span data-stage={t.status}>
                      {fresh ? 'New ticket' : prep ? 'Preparing' : 'Accepted'}
                    </span>
                  </td>
                  <td>
                    <div className="kds-actions">
                      <button
                        className="kitchen-button"
                        title="View details"
                        aria-label={'View details ' + t.number}
                        onClick={open}
                      >
                        <Eye />
                      </button>
                      <button
                        className="kitchen-button"
                        title="Print ticket"
                        aria-label={'Print ticket ' + t.number}
                        onClick={() => print(entry)}
                      >
                        <Printer />
                      </button>
                      {advance && (
                        <button
                          disabled={busy}
                          className="kitchen-button is-primary"
                          title={alert ? 'Review allergy before proceeding' : action}
                          aria-label={(alert ? 'Review allergy' : action) + ' ' + t.number}
                          onClick={() => {
                            if (prep || alert || items.length !== t.items.length) {
                              open();
                              return;
                            }
                            run(
                              fresh
                                ? { path: '/api/v1/staff/orders/' + t.id + '/accept' }
                                : {
                                    path: '/api/v1/staff/orders/' + t.id + '/status',
                                    method: 'PATCH',
                                    body: { status: 'preparing' },
                                  },
                            );
                          }}
                        >
                          {fresh || prep ? <Check /> : <ChefHat />}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <footer>
        <label>
          Rows per page{' '}
          <select
            value={size}
            onChange={(e) => {
              resize(Number(e.target.value));
              go(0);
            }}
          >
            {[10, 20, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <span aria-live="polite">
          {start + 1}–{Math.min(rows.length, start + size)} of {rows.length}
        </span>
        <button
          className="kitchen-button"
          title="Previous page"
          aria-label="Previous page"
          disabled={!page}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </button>
        Page {page + 1} of {pages}
        <button
          className="kitchen-button"
          title="Next page"
          aria-label="Next page"
          disabled={page + 1 >= pages}
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </button>
      </footer>
      {current && (
        <Drawer number={current.ticket.number} close={() => select('')}>
          {details(current)}
        </Drawer>
      )}
    </div>
  );
}
