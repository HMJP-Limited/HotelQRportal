import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { printActions, documents, type Entry, type PrintBatch } from './print-batch.js';
import { hasAllergy } from './types.js';

export function PrintMenu({
  rows,
  selected,
  busy,
  submit,
}: {
  rows: Entry[];
  selected: Entry[];
  busy: boolean;
  submit: (b: PrintBatch) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="kitchen-button" disabled={busy} onClick={() => setOpen(true)}>
        <Printer aria-hidden />
        Bulk print
      </button>
      {open && (
        <Review
          rows={rows}
          selected={selected}
          busy={busy}
          submit={(batch) => {
            setOpen(false);
            submit(batch);
          }}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function Review({
  rows,
  selected,
  busy,
  submit,
  close,
}: {
  rows: Entry[];
  selected: Entry[];
  busy: boolean;
  submit: (b: PrintBatch) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // Freeze both scopes while reviewing, even if a new ticket arrives.
  const [snapshot] = useState({ rows, selected });
  const [mode, choose] = useState<PrintBatch['mode']>(selected.length ? 'selected' : 'filtered');
  const scope = (m: PrintBatch['mode']) =>
    m === 'filtered' || (m === 'list' && !snapshot.selected.length)
      ? snapshot.rows
      : snapshot.selected;
  const tickets = scope(mode);
  const list = mode === 'list';
  const count = tickets.reduce((n, r) => n + documents(r.items).length, 0);
  return (
    <dialog ref={ref} className="kitchen-dialog" aria-label="Bulk print tickets" onCancel={close}>
      <header>
        <h2>Bulk print</h2>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && tickets.length) submit({ mode, rows: tickets });
        }}
      >
        <div className="kds-print-modes">
          {(Object.keys(printActions) as PrintBatch['mode'][]).map((m) => (
            <button
              type="button"
              key={m}
              className="kitchen-button"
              aria-pressed={mode === m}
              disabled={!scope(m).length}
              onClick={() => choose(m)}
            >
              {printActions[m]} <b>{scope(m).length}</b>
            </button>
          ))}
        </div>
        <p>
          {list
            ? (snapshot.selected.length
                ? 'Selected tickets'
                : 'All filtered tickets across all pages') +
              ' · Unfinished quantities by product and station.'
            : (mode === 'filtered' ? 'All pages. ' : '') +
              'Full tickets for each matching kitchen or bar. ' +
              (mode === 'repeat'
                ? 'Every copy is marked REPRINT.'
                : 'Previously issued tickets are marked as reprints.')}
        </p>
        <div className="kds-review">
          {tickets.map(({ ticket, items }) => (
            <div key={ticket.id}>
              <strong>#{ticket.number}</strong> · {documents(items).join(' / ').toUpperCase()}{' '}
              {hasAllergy(ticket) && <b> · Allergy flagged</b>}
            </div>
          ))}
        </div>
        <footer>
          <button type="button" className="kitchen-button" onClick={close}>
            Cancel
          </button>
          <button className="kitchen-button is-primary" disabled={busy || !count}>
            {list
              ? 'Print preparation list'
              : (mode === 'repeat' ? 'Reprint ' : 'Print ') +
                count +
                (count === 1 ? ' document' : ' documents')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
