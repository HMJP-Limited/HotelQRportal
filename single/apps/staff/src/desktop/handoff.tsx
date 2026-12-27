import { useState, useRef } from 'react';
import { api } from '../lib/api.js';
import type { Line, Context } from '../features/assisted-orders/page.js';

type Transfer = Pick<
  Line,
  'outletMenuItemId' | 'quantity' | 'unitPriceMinor' | 'selectedModifiers'
>;
type Offer = { id: string; at: string; lines: Transfer[] };
export function recover(menu: Context, lines: Transfer[]): Line[] {
  if (menu.paused || !lines.length) throw Error('Menu unavailable');
  return lines.map((line) => {
    const product = menu.items.find((item) => item.id === line.outletMenuItemId);
    if (!product || product.allergenTags.length || Number(product.priceMinor) <= 0)
      throw Error('Check availability and allergens with the guest');
    let price = Number(product.priceMinor),
      matched = 0;
    const names: string[] = [];
    for (const group of product.modifierGroups) {
      let count = 0;
      for (const opt of group.options) {
        const entry = line.selectedModifiers.find(
          (x) => x.groupId === group.id && x.optionId === opt.id,
        );
        if (!entry) continue;
        if (opt.allergenTags?.length) throw Error('Review allergens locally');
        matched++;
        count += entry.qty;
        price += entry.qty * Number(opt.priceDeltaMinor);
        names.push(entry.qty + ' × ' + opt.name);
      }
      if (
        count < group.min ||
        count > (group.max ?? Infinity) ||
        (group.type === 'single' && count > 1)
      )
        throw Error('Selections changed');
    }
    if (price !== line.unitPriceMinor || matched !== line.selectedModifiers.length)
      throw Error('Prices or options changed');
    return {
      ...line,
      key: crypto.randomUUID(),
      notes: null,
      name: product.name,
      options: names.join(', '),
    };
  });
}
export function Handoff({
  outlet,
  lines,
  receive,
  user,
}: {
  user: string;
  outlet: string;
  lines: Line[];
  receive: (lines: Line[]) => void;
}) {
  const base = '/api/v1/staff/mobile/printing/' + outlet + '/basket';
  const [list, set] = useState<Offer[]>([]),
    [qr, show] = useState(''),
    [busy, wait] = useState(false),
    [error, report] = useState('');
  const current = useRef(lines);
  current.current = lines;
  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    wait(true);
    report('');
    try {
      await task();
    } catch (e) {
      report(e instanceof Error ? e.message : 'Check connection');
    } finally {
      wait(false);
    }
  };
  const fresh = () =>
    api<Context>('/api/v1/staff/assisted-orders/outlets/' + outlet + '?posMenus=1');
  const pending = 'hotelqr.handoff.' + user + '.' + outlet;
  const [recovering, retry] = useState<Offer | null>(() =>
    JSON.parse(sessionStorage.getItem(pending) ?? 'null'),
  );
  function claim(offer: Offer) {
    return run(async () => {
      const next = recover(await fresh(), offer.lines);
      if (current.current.length) throw Error('Hold this order first');
      sessionStorage.setItem(pending, JSON.stringify(offer));
      retry(offer);
      await api(base + '/' + offer.id, { method: 'POST', body: '{}' });
      if (current.current.length) throw Error('Hold this order before recovering the claim');
      receive(next);
      sessionStorage.removeItem(pending);
      retry(null);
      set([]);
    });
  }
  return (
    <details className="pos-handoff">
      <summary>Share or claim basket</summary>
      <p>
        Items only · One claim within eight hours at this outlet. Confirm the destination and
        payment again.
      </p>
      <fieldset disabled={busy}>
        {lines.length ? (
          <button
            type="button"
            disabled={lines.some((l) => !!l.notes)}
            onClick={() =>
              void run(async () => {
                const items = lines.map(
                  ({ outletMenuItemId, quantity, unitPriceMinor, selectedModifiers }) => ({
                    outletMenuItemId,
                    quantity,
                    unitPriceMinor,
                    selectedModifiers,
                  }),
                );
                recover(await fresh(), items);
                const key = pending + '.share';
                const signature = JSON.stringify(items);
                const prior = JSON.parse(sessionStorage.getItem(key) ?? 'null');
                const id = prior?.signature === signature ? prior.id : crypto.randomUUID();
                sessionStorage.setItem(key, JSON.stringify({ id, signature }));
                const result = await api<{ qr: string }>(base, {
                  method: 'POST',
                  body: JSON.stringify({ id, lines: items }),
                });
                sessionStorage.removeItem(key);
                if (lines === current.current) receive([]);
                show(result.qr);
              })
            }
          >
            Share with outlet
          </button>
        ) : (
          <>
            {qr && <img width={180} height={180} alt="Scan in Staff using Scan SKU" src={qr} />}
            {recovering ? (
              <>
                <button type="button" onClick={() => void claim(recovering)}>
                  Recover interrupted claim
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.removeItem(pending);
                    retry(null);
                  }}
                >
                  Dismiss recovery
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void run(async () => set(await api<Offer[]>(base)))}
                >
                  Refresh shared baskets
                </button>
                {list.map((o) => (
                  <button type="button" key={o.id} onClick={() => void claim(o)}>
                    Claim {o.id.slice(0, 6)} · {o.lines.reduce((n, l) => n + l.quantity, 0)} items ·{' '}
                    {new Date(o.at).toLocaleTimeString()}
                  </button>
                ))}
              </>
            )}
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
