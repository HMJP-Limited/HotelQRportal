import { Labels } from './labels.js';
import { advanceTicket } from './types.js';
import { PrintMenu } from './print-review';
import type { PrintBatch } from './print-batch';
import { BulkReview, eligible, steps, version, type Batch } from './bulk';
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
  online,
  submitBatch,
  submitPrint,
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
  online: boolean;
  submitPrint: (batch: PrintBatch) => void;
  submitBatch: (batch: Batch) => void;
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
  const [picked, pick] = useState<string[]>([]);
  const [review, setReview] = useState<Batch | null>(null);
  const visible = rows.slice(start, start + size);
  const selectable = visible.map((r) => r.ticket);
  const selected = visible.filter((r) => picked.includes(version(r.ticket)));
  const chosen = selected
    .filter(
      ({ ticket, items }) =>
        items.length === ticket.items.length && eligible(ticket) && !ticket.mixedStation,
    )
    .map((r) => r.ticket);
  const all = selected.length > 0 && selected.length === selectable.length;
  const locked = busy || !online;
  useEffect(() => {
    pick([]);
  }, [page, size]);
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
      <div className="kds-bulk">
        <strong aria-live="polite">
          {selected.length} selected
          {advance && chosen.length < selected.length
            ? ' · ' + (selected.length - chosen.length) + ' print only'
            : ''}
        </strong>
        <PrintMenu
          rows={rows}
          selected={selected}
          busy={locked}
          submit={(batch) => {
            pick([]);
            submitPrint(batch);
          }}
        />
        {advance &&
          steps.map((step) => {
            const tickets = chosen.filter((t) => t.status === step.from);
            return (
              tickets.length > 0 && (
                <button
                  key={step.to}
                  disabled={locked}
                  className="kitchen-button is-primary"
                  onClick={() => setReview({ step, tickets })}
                >
                  {step.label} ({tickets.length})
                </button>
              )
            );
          })}
        {selected.length > 0 && (
          <button className="kitchen-button" onClick={() => pick([])}>
            Clear selection
          </button>
        )}
      </div>
      {advance && review && (
        <BulkReview
          busy={locked}
          batch={review}
          cancel={() => setReview(null)}
          submit={() => {
            submitBatch(review);
            pick([]);
            setReview(null);
          }}
        />
      )}
      <div className="kds-scroll" role="region" tabIndex={0} aria-label="Ticket list">
        <table aria-label="Preparation queue">
          <thead>
            <tr>
              <th scope="col" className="kds-check">
                <input
                  type="checkbox"
                  aria-label="Select tickets on this page"
                  title={
                    online ? 'Select tickets on this page' : 'Bulk actions require a connection'
                  }
                  disabled={locked || !selectable.length}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && !all;
                  }}
                  checked={all}
                  onChange={() => pick(all ? [] : selectable.map(version))}
                />
              </th>
              {heading('Ticket', 'number')}
              {heading('Order time', 'time')}
              <th scope="col">Items &amp; routing</th>
              {heading('Units', 'units')}
              <th scope="col">Stage</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((entry) => {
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
                <tr key={t.id} data-selected={id === t.id || selected.includes(entry)}>
                  <td className="kds-check">
                    <input
                      type="checkbox"
                      aria-label={'Select ticket ' + t.number}
                      title={
                        advance && eligible(t) && t.items.length === items.length && !t.mixedStation
                          ? 'Select ticket'
                          : 'Print only. Review preparation individually.'
                      }
                      checked={selected.includes(entry)}
                      disabled={locked}
                      onChange={() =>
                        pick(
                          selected.includes(entry)
                            ? picked.filter((k) => k !== version(t))
                            : [...picked, version(t)],
                        )
                      }
                    />
                  </td>
                  <th scope="row">
                    <button className="kds-link" onClick={open}>
                      #{t.number}
                    </button>
                    {t.route && (
                      <small>
                        {t.route.origin} · {t.notes}
                      </small>
                    )}
                    {t.dailyNumber && <small>Record {t.dailyNumber}</small>}
                    <small data-warn={age !== null && age >= 30}>{duration(age)} elapsed</small>
                  </th>
                  <td>
                    <Labels row={t} />
                    <OrderTimes order={t} />
                  </td>
                  <td className="kds-items">
                    <TicketItems entry={entry} kitchenFor={kitchenFor} />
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
                        disabled={busy}
                        title="Print ticket"
                        aria-label={'Print ticket ' + t.number}
                        onClick={() => print(entry)}
                      >
                        <Printer />
                      </button>
                      {(advance || t.route) && (
                        <button
                          disabled={busy}
                          className="kitchen-button is-primary"
                          title={alert ? 'Review allergy before proceeding' : action}
                          aria-label={(alert ? 'Review allergy' : action) + ' ' + t.number}
                          onClick={() => {
                            if (
                              prep ||
                              alert ||
                              t.mixedStation ||
                              items.length !== t.items.length
                            ) {
                              open();
                              return;
                            }
                            run(advanceTicket(t, fresh ? 'accepted' : 'preparing'));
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

function TicketItems({
  entry: { ticket, items },
  kitchenFor,
}: {
  entry: Entry;
  kitchenFor: (i: TicketItem) => string;
}) {
  const [hover, show] = useState(false);
  const [pinned, pin] = useState(false);
  const open = hover || pinned;
  const line = (i: TicketItem) => i.quantity + ' × ' + (i.menuItemSnapshot.name || 'Item');
  const route = (i: TicketItem) => kitchenFor(i) || stationName(i.outletMenuItem.kitchenStation);
  const preview = (
    <>
      <strong>{items.slice(0, 3).map(line).join(', ')}</strong>
      <small>{[...new Set(items.map(route))].join(' · ')}</small>
    </>
  );
  if (items.length <= 3) return preview;
  return (
    <div
      onMouseEnter={() => show(true)}
      onMouseLeave={() => show(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          pin(false);
          show(false);
        }
      }}
    >
      <button
        className="kds-preview"
        aria-expanded={open}
        aria-label={'Show all items ' + ticket.number}
        onClick={() => {
          show(false);
          pin(!pinned);
        }}
      >
        {preview}
        <span>{pinned ? 'Hide items' : 'View all ' + items.length + ' items'}</span>
      </button>
      {open && (
        <div
          className="kds-item-box"
          role="region"
          aria-label={'All items ' + ticket.number}
          tabIndex={0}
        >
          {items.map((i) => (
            <div key={i.id}>
              <strong>{line(i)}</strong>
              <small>{route(i)}</small>
              {i.menuItemSnapshot.notes && <div>{i.menuItemSnapshot.notes}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
