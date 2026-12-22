import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { ChefHat } from 'lucide-react';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import './preparation.css';
type Ticket = {
  delta?: string[];
  late?: boolean;
  id: string;
  destination: string;
  origin: string;
  receiving: string;
  number: string;
  section: 'food' | 'drinks';
  stage: string;
  incoming?: boolean;
  work: boolean;
  auto: boolean;
  manage: boolean;
  issue: string | null;
  change: string;
  print_state: string;
  revision: number;
  location: string;
  placedAt: string;
  lines: { qty: number; options: string[]; notes: string; name: string; allergens: string[] }[];
};
const next: Record<string, string> = { waiting: 'accept', accepted: 'prepare', preparing: 'ready' };
async function printTicket(t: Ticket, operator: string, repeat: boolean) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.HelveticaBold);
  const rows: string[] = [];
  function add(text: string) {
    let line = '';
    for (const ch of text.normalize('NFKD').replace(/[^ -~]/g, ' ')) {
      if (font.widthOfTextAtSize(line + ch, 10) > 124) {
        const split = line.lastIndexOf(' ');
        const n = split > 6 ? split : line.length;
        rows.push(line.slice(0, n));
        line = line.slice(n).trimStart();
      }
      line += ch;
    }
    if (line.trim()) rows.push(line);
  }
  if (repeat) add('*** REPRINT ***');
  add(t.section === 'food' ? 'KITCHEN TICKET' : 'BAR TICKET');
  add(t.change + ' / v' + t.revision);
  add(t.receiving);
  add('From ' + t.origin);
  add(t.location);
  add(t.number);
  add(new Date(t.placedAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' }));
  if (t.delta?.length) {
    add('CHANGES');
    t.delta.forEach(add);
    if (t.lines.length) add('CURRENT TOTAL ITEMS');
  }
  for (const l of t.lines) {
    add('------------------------------');
    add(l.qty + ' x ' + l.name);
    l.options.forEach(add);
    if (l.notes) add('Note: ' + l.notes);
    if (l.allergens.length) add('Allergens: ' + l.allergens.join(', '));
  }
  for (let start = 0; start < rows.length; start += 50) {
    const part = rows.slice(start, start + 50),
      height = part.length * 13 + 28,
      page = doc.addPage([144, height]);
    part.forEach((text, i) =>
      page.drawText(text, { x: 9, y: height - 17 - i * 13, font, size: 10 }),
    );
  }
  const bytes = (await doc.save()).slice().buffer as ArrayBuffer;
  if (!pos) throw Error('Open this queue on the receiving desktop to print.');
  const ref = t.number + '-' + (t.section === 'food' ? 'KOT' : 'BOT') + '-v' + t.revision;
  const result = await pos.print(
    bytes,
    ref,
    t.destination,
    operator,
    repeat ? undefined : 'ticket:' + t.id + ':' + t.revision,
    'Africa/Lagos',
  );
  if (!result || /cancel|already sent|failed/i.test(result))
    throw Error('Print unconfirmed. Check the printer before reprinting.');
}
export function Preparation({
  property,
  user,
  playOnce,
}: {
  playOnce: (key: string) => void;
  property: string;
  user: string;
}) {
  const path = '/api/v1/staff/pos-operations/' + property + '/tickets';
  const board = useQuery({
    queryKey: ['preparation', property, user],
    refetchIntervalInBackground: true,
    queryFn: () => api<{ enabled: boolean; tickets: Ticket[] }>(path),
    refetchInterval: (q) => (q.state.data?.enabled ? 5000 : 45000),
    retry: false,
  });
  const [open, show] = useState(false),
    dialog = useRef<HTMLDialogElement>(null);
  const [message, tell] = useState(''),
    [busy, lock] = useState(false),
    working = useRef(false);
  const [reasons, write] = useState<Record<string, string>>({});
  const [receiver, setReceiver] = useState('');
  const tickets = board.data?.tickets ?? [];
  const [dismissed, dismiss] = useState('');
  const arrivals = tickets.filter(
    (t) => t.incoming && (t.stage === 'waiting' || t.stage === 'cancelled'),
  );
  const identity = arrivals
    .map((t) => t.id + ':' + t.revision + ':' + t.stage)
    .sort()
    .join('|');
  const latest = arrivals.at(-1);
  useEffect(() => {
    if (!board.error && board.isFetchedAfterMount)
      for (const t of arrivals) playOnce('prep:' + t.id + ':' + t.revision + ':' + t.stage);
  }, [identity, board.error, board.isFetchedAfterMount, playOnce]);
  const active = tickets.filter(
    (t) =>
      t.late ||
      t.stage === 'issue' ||
      ((t.work || t.incoming) && t.stage === 'waiting') ||
      t.print_state === 'failed',
  );
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  async function act(t: Ticket, action: string, reason?: string) {
    if (working.current) return;
    if (['reprint', 'reset', 'issue'].includes(action)) {
      reason = reasons[t.id]?.trim();
      if (!reason || reason.length < 5) {
        tell('Enter a reason of at least 5 characters first.');
        return;
      }
    }
    working.current = true;
    lock(true);
    tell('');
    const send = (type: string) =>
      api(path + '/' + t.id, {
        method: 'POST',
        body: JSON.stringify({ action: type, revision: t.revision, reason }),
      });
    try {
      await send(action);
      if (reason) write((prev) => ({ ...prev, [t.id]: '' }));
      if (action === 'claim' || action === 'reprint') {
        try {
          await printTicket(t, user, action === 'reprint');
        } catch (e) {
          await send('failed');
          throw e;
        }
        await send('sent');
        tell('Submitted to Windows. Check printed output.');
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Refresh before retrying.');
    } finally {
      await board.refetch();
      working.current = false;
      lock(false);
    }
  }
  useEffect(() => {
    if (!pos || !receiver || busy || board.isError || (message && !message.startsWith('Submitted')))
      return;
    const t = tickets.find(
      (t) => t.work && t.auto && t.destination === receiver && t.print_state === 'pending',
    );
    if (t) void act(t, 'claim');
  }, [receiver, board.dataUpdatedAt, busy]);
  const available = new Map(
    tickets.filter((t) => t.auto && t.work).map((t) => [t.destination, t.receiving]),
  );
  if (!board.data?.enabled && !open && !receiver) return null;
  return (
    <>
      {!open &&
        latest &&
        identity !== dismissed &&
        !board.error &&
        createPortal(
          <aside className="prep-arrival" role="status">
            <button
              onClick={() => {
                dismiss(identity);
                show(true);
              }}
            >
              <b>
                {latest.stage === 'cancelled' ? 'Split ticket cancelled' : 'Incoming split order'} ·{' '}
                {latest.receiving}
              </b>
              <span>
                #{latest.number} · {latest.origin} · {latest.location}
              </span>
              <strong>View tickets ({arrivals.length}) →</strong>
            </button>
            <button aria-label="Dismiss ticket alert" onClick={() => dismiss(identity)}>
              ×
            </button>
          </aside>,
          document.body,
        )}
      <button
        type="button"
        className="staff-shell-icon prep-trigger"
        aria-label={'Preparation tickets · ' + active.length + ' alerts'}
        title="Preparation tickets"
        onClick={() => {
          dismiss(identity);
          show(true);
        }}
      >
        <ChefHat size={20} />
        {!!active.length && <b>{active.length}</b>}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="prep-board"
            aria-label="Preparation tickets"
            onClose={() => show(false)}
          >
            <header>
              <h2>Preparation tickets</h2>
              <button onClick={() => void board.refetch()}>Refresh</button>
              <button onClick={() => dialog.current?.close()}>Close</button>
            </header>
            {pos && (available.size > 0 || receiver) && (
              <label>
                Automatic printing on this POS for this session{' '}
                <select
                  value={receiver}
                  onChange={(e) => {
                    tell('');
                    setReceiver(e.target.value);
                  }}
                >
                  <option value="">Off</option>
                  {[...available].map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {board.isError ? (
              <p role="alert">Queue unavailable. Refresh before preparing food or drinks.</p>
            ) : (
              message && <p role="status">{message}</p>
            )}
            {!tickets.length && <p>No active routed orders.</p>}
            {tickets.map((t) => (
              <article key={t.id}>
                <strong>
                  {t.location} · {t.origin} → {t.receiving} /{' '}
                  {t.section === 'food' ? 'Kitchen' : 'Bar'}
                </strong>
                <div>
                  #{t.number} ·{' '}
                  {new Date(t.placedAt).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos' })} ·{' '}
                  {t.change} · v{t.revision}
                </div>
                <b>
                  {t.stage.toUpperCase()} {t.issue} · Print {t.print_state}
                </b>
                {t.late && <strong role="alert"> · Awaiting acceptance for over 5 minutes</strong>}
                {t.delta?.map((item, i) => (
                  <div key={i}>
                    <b>{item}</b>
                  </div>
                ))}
                {t.lines.map((l, i) => (
                  <div key={i}>
                    {l.qty} × {l.name} {l.options.join(', ')} {l.notes}{' '}
                    {l.allergens.length ? ' · Allergens ' + l.allergens.join(', ') : ''}
                  </div>
                ))}
                {t.work && (
                  <fieldset disabled={busy || board.isError}>
                    {next[t.stage] && (
                      <>
                        <button onClick={() => void act(t, next[t.stage])}>
                          {next[t.stage] === 'ready' ? 'Mark ready' : next[t.stage]}
                        </button>
                        <button onClick={() => void act(t, 'issue')}>Report issue</button>
                      </>
                    )}
                    {t.manage && t.stage === 'issue' && (
                      <button onClick={() => void act(t, 'reset')}>Resolve &amp; reopen</button>
                    )}
                    {pos && (
                      <button
                        onClick={() => {
                          if (t.print_state === 'pending') void act(t, 'claim');
                          else void act(t, 'reprint');
                        }}
                      >
                        {t.print_state === 'pending' ? 'Print ticket' : 'Reprint'}
                      </button>
                    )}
                    {(next[t.stage] ||
                      t.stage === 'issue' ||
                      (pos && t.print_state !== 'pending')) && (
                      <input
                        maxLength={200}
                        aria-label="Reason"
                        placeholder="Reason for issue, resolution or reprint"
                        value={reasons[t.id] ?? ''}
                        onChange={(e) => write({ ...reasons, [t.id]: e.target.value })}
                      />
                    )}
                  </fieldset>
                )}
              </article>
            ))}
          </dialog>,
          document.body,
        )}
    </>
  );
}
