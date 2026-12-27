import { useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Printer } from 'lucide-react';
import { api } from '../../lib/api.js';
import { pos } from '../../desktop/bridge.js';
import { currentUser } from '../../lib/auth.js';

type Order = {
  id: string;
  item: string;
  quantity: number;
  amount: number;
  created: string;
  expires: string;
  paid?: string;
  reference?: string;
  number?: string;
  state: string;
  result?: string;
};
type Lab = { enabled: boolean; orders?: Order[]; message?: string };
const amount = (n: number) => 'NGN ' + (n / 100).toFixed(2);
const label = (o: Order) => 'TEST-' + o.id.slice(0, 8).toUpperCase();

export function remaining(end: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
  return seconds
    ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    : 'Expired';
}
export async function labDocument(o: Order) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const lines = [
    '*** TEST ONLY ***',
    o.paid ? 'TEST RECEIPT' : 'TEST GUEST CHECK',
    label(o),
    new Date(o.paid || o.created).toISOString().slice(0, 19).replace('T', ' ') + ' UTC',
    '-----------------------',
    o.item,
    o.quantity + ' x ' + amount(o.amount / o.quantity),
    'TOTAL ' + amount(o.amount),
    '-----------------------',
    ...(o.paid
      ? ['TEST PAID', o.reference!]
      : [
          o.number ? 'Test Bank ' + o.number : 'Simulator only',
          'Expires ' + new Date(o.expires).toISOString().slice(11, 19) + ' UTC',
        ]),
    'DO NOT TRANSFER FUNDS',
    'NO SALE / NO TAX',
    '*** TEST ONLY ***',
  ].flatMap((line) => line.match(/.{1,22}/g) ?? []);
  const page = pdf.addPage([164, lines.length * 15 + 20]);
  lines.forEach((line, i) =>
    page.drawText(line, {
      x: 6,
      y: page.getHeight() - 16 - i * 15,
      font,
      size: Math.min(11, 150 / font.widthOfTextAtSize(line, 1)),
    }),
  );
  return new Uint8Array(await pdf.save()).buffer;
}

export function PaymentLab({ outlet }: { outlet: string }) {
  const user = currentUser()?.id;
  const path = '/api/v1/staff/outlets/' + outlet + '/collections/lab';
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [note, say] = useState(''),
    [now, tick] = useState(Date.now);
  const [source, choose] = useState('simulation'),
    [item, name] = useState('Sample lunch'),
    [qty, count] = useState('1'),
    [price, charge] = useState('15000');
  const request = useRef('');
  const q = useQuery({
    queryKey: ['desktop-lab', outlet, user],
    queryFn: () => api<Lab>(path),
    enabled: !!pos && !!user,
    retry: false,
    refetchInterval: open ? 2500 : 60000,
  });
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);
  const previous = useRef<Map<string, string> | undefined>(undefined);
  const orders = q.data?.orders;
  useEffect(() => {
    if (!orders) return;
    const confirmed = orders.find((o) => o.paid && previous.current?.get(o.id) === 'open');
    if (confirmed) say(label(confirmed) + ' · Test payment confirmed');
    previous.current = new Map(orders.map((o) => [o.id, o.state]));
  }, [orders]);
  if (!pos || !user || !q.data?.enabled || (!open && q.isError)) return null;
  const total = Math.round(Number(price) * 100) * Number(qty);
  async function run(action: () => Promise<string>) {
    if (busy) return;
    wait(true);
    say('');
    try {
      say(await action());
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not complete test. Refresh to check the result.');
    } finally {
      await q.refetch();
      wait(false);
    }
  }
  const send = async (body: object) =>
    (await api<Lab>(path, { method: 'POST', body: JSON.stringify(body) })).message;
  return (
    <>
      <button
        className="ops-button"
        type="button"
        onClick={() => {
          tick(Date.now());
          show(true);
          dialog.current?.showModal();
        }}
      >
        <FlaskConical size={16} />
        Payment sandbox
      </button>
      <dialog
        className="pay-monitor test-pay"
        aria-label="Payment sandbox"
        ref={dialog}
        onClose={() => show(false)}
      >
        <header>
          <strong>TEST MODE · Payment sandbox</strong>
          <button className="ops-button" type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <p>
          Training only. Never send money. Test orders stay outside sales, stock and tax reports.
        </p>
        {q.isError ? (
          <p role="alert">Testing unavailable. Refresh the Till.</p>
        ) : (
          <>
            <form
              onChange={() => {
                request.current = '';
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  request.current ||= crypto.randomUUID();
                  await send({
                    type: 'create',
                    id: request.current,
                    source,
                    item,
                    quantity: Number(qty),
                    unit: Math.round(Number(price) * 100),
                  });
                  request.current = '';
                  return 'Test order created.';
                });
              }}
            >
              <label>
                Test route
                <select value={source} onChange={(e) => choose(e.target.value)}>
                  <option value="simulation">Simulator</option>
                  <option value="sandbox">Paystack Test Bank</option>
                </select>
              </label>
              <label>
                Sample item
                <input
                  value={item}
                  maxLength={36}
                  required
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label>
                Qty
                <input
                  type="number"
                  required
                  min={1}
                  max={99}
                  value={qty}
                  onChange={(e) => count(e.target.value)}
                />
              </label>
              <label>
                Unit price (NGN)
                <input
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  max={10000000}
                  value={price}
                  onChange={(e) => charge(e.target.value)}
                />
              </label>
              <button className="ops-button" disabled={busy}>
                Create test order · {amount(total)}
              </button>
            </form>
            {source === 'sandbox' && (
              <p>
                Requires an unused Test Bank account created in QR Admin for this total within the
                last 29 minutes.
              </p>
            )}
            <div role="status">{note}</div>
            <small>Your latest 30 tests on this terminal and outlet</small>
            {orders?.map((o) => {
              const active = o.state === 'open' && Date.parse(o.expires) > now;
              return (
                <article key={o.id}>
                  <strong>
                    {label(o)} · {o.quantity} × {o.item} · {amount(o.amount)}
                  </strong>
                  <b>
                    {o.paid
                      ? 'TEST PAID'
                      : active
                        ? remaining(o.expires, now)
                        : o.state === 'inactive'
                          ? 'Key changed'
                          : 'Expired'}
                  </b>
                  <small>
                    {o.number ? 'Test Bank · ' + o.number : 'Simulator'} ·{' '}
                    {o.reference || o.result || 'Awaiting test transfer'}
                  </small>
                  {(active || o.paid) && (
                    <button
                      className="ops-button"
                      disabled={busy}
                      type="button"
                      onClick={() =>
                        void run(async () => {
                          const bytes = await labDocument(o);
                          if (!user || user !== currentUser()?.id) throw Error('Sign in again.');
                          return (
                            (await pos!.print(
                              bytes,
                              'TEST-' + o.id + (o.paid ? '-receipt' : '-check'),
                              outlet,
                              user,
                            )) ?? 'Check test print.'
                          );
                        })
                      }
                    >
                      <Printer size={15} />
                      {o.paid ? 'Test receipt' : 'Test guest check'}
                    </button>
                  )}
                  {!o.number && active && (
                    <div className="pay-counters">
                      {['exact', 'short', 'excess', 'duplicate', 'late'].map((scenario) => (
                        <button
                          key={scenario}
                          disabled={busy}
                          className="ops-button"
                          type="button"
                          onClick={() =>
                            void run(
                              async () =>
                                (await send({ type: 'simulate', id: o.id, scenario })) ||
                                'Test submitted',
                            )
                          }
                        >
                          {scenario}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </>
        )}
      </dialog>
    </>
  );
}
