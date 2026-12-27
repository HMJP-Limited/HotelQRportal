import { useStockCheck, stockError } from './stock-check.js';
import { SquarePen } from 'lucide-react';
import { ChangeReason } from '../change-reason.js';
import { useCharge, menuLines } from './charge-control.js';
import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Minus, Trash2, Undo2, X, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { ItemEditor, type Context, type Item, type Line } from './page.js';
import './edit-unpaid.css';

type Original = {
  menuSection?: string;
  categoryId?: string;
  id: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
  options?: string[];
  notes?: string;
  canReduce: boolean;
};
type Bill = {
  canAdd: boolean;
  room: boolean;
  service?: { units?: number; waived: boolean };
  id: string;
  number: string;
  revision: number;
  currency: string;
  totalMinor: number;
  items: Original[];
};
type Quote = {
  subtotalMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  totalMinor: number;
};
type Props = { outletId: string; reference: string; onSaved?: () => void; disabled?: boolean };
export function EditUnpaid(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button
        className="ops-button order-action action-edit"
        type="button"
        disabled={props.disabled || !props.reference.trim() || !props.outletId}
        onClick={() => toggle(true)}
      >
        <SquarePen size={17} aria-hidden /> Edit
      </button>
      {open &&
        createPortal(
          <EditDialog
            key={props.outletId + props.reference}
            {...props}
            close={() => toggle(false)}
          />,
          document.body,
        )}
    </>
  );
}
function EditDialog({ outletId, reference, close, onSaved }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [context, loadContext] = useState<Context>();
  const [bill, setBill] = useState<Bill>();
  const [menu, setMenu] = useState<Item[]>([]);
  const [query, search] = useState('');
  const [choice, choose] = useState<Item>();
  const [extra, add] = useState<Line[]>([]);
  const [quantities, adjust] = useState<Record<string, number>>({});
  const [reason, explain] = useState('');
  const [quote, review] = useState<Quote>();
  const [busy, working] = useState(false);
  const [saved, done] = useState(false);
  const [error, warn] = useState('');
  const checkStock = useStockCheck(outletId, extra, warn);
  const root = '/api/v1/staff/assisted-orders/outlets/' + outletId;
  const path = root + '/unpaid/' + encodeURIComponent(reference.trim());
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let active = true;
    void Promise.all([api<Bill>(path), api<Context>(root + '?posMenus=1&showStock=1')])
      .then(([order, context]) => {
        if (!active) return;
        loadContext(context);
        setBill(order);
        charge.setCount(String(order.service?.units ?? 1));
        if (order.service?.waived) charge.waive('');
        setMenu(context.paused ? [] : context.items.filter((item) => !item.serviceType));
      })
      .catch((e) => {
        if (active) warn(e.message);
      });
    return () => {
      active = false;
      el.close();
    };
  }, [root, path]);
  const money = (amount: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: bill?.currency ?? 'NGN' }).format(
      amount / 100,
    );
  const reductions =
    bill?.items.flatMap((i) =>
      quantities[i.id] !== undefined && quantities[i.id] !== i.quantity
        ? [{ id: i.id, remaining: quantities[i.id] }]
        : [],
    ) ?? [];
  const charge = useCharge(
    bill?.room ? context?.roomPricing : context?.pricing,
    [...(bill?.items.filter((i) => quantities[i.id] !== 0) ?? []), ...menuLines(context, extra)],
    bill?.currency ?? '',
    !!context?.canWaive,
    !!quote || busy,
  );
  const results = menu.filter((item) =>
    (item.name + ' ' + (item.sku ?? '')).toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function submit() {
    if (!bill || busy) return;
    working(true);
    warn('');
    try {
      const revised = await api<Quote>(root + '/unpaid/' + bill.id, {
        method: 'POST',
        body: JSON.stringify({
          revision: bill.revision,
          ...charge.input,
          reason,
          reductions,
          expectedTotalMinor: quote?.totalMinor,
          additions: extra.map(
            ({ quantity, unitPriceMinor, selectedModifiers, outletMenuItemId, notes }) => ({
              quantity,
              unitPriceMinor,
              selectedModifiers,
              outletMenuItemId,
              notes,
            }),
          ),
        }),
      });
      review(revised);
      if (quote) {
        done(true);
        void client.invalidateQueries();
      }
    } catch (e) {
      warn(
        e instanceof Error ? e.message : 'Unable to change order. Check the order before retrying.',
      );
      review(undefined);
    } finally {
      working(false);
    }
  }
  function dismiss() {
    if (!busy) {
      if (saved) onSaved?.();
      close();
    }
  }
  return (
    <dialog
      className="unpaid-edit"
      aria-label="Edit unpaid order"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <div>
          <small>{bill?.number ?? 'Order lookup'}</small>
          <h2>{saved ? 'Order updated' : quote ? 'Review changes' : 'Edit unpaid order'}</h2>
        </div>
        <button type="button" aria-label="Close order editor" disabled={busy} onClick={dismiss}>
          <X size={18} />
        </button>
      </header>
      {bill ? (
        <>
          <div className="edit-panes">
            <section>
              <h3>Order items</h3>
              {bill.items.map((i) => {
                const count = quantities[i.id] ?? i.quantity;
                const set = (n: number) => adjust({ ...quantities, [i.id]: n });
                return (
                  <div key={i.id} className="edit-line">
                    <div>
                      <strong>
                        {count > 0 ? (
                          count + ' × ' + i.name
                        ) : (
                          <del>
                            {i.quantity} × {i.name}
                          </del>
                        )}
                      </strong>
                      <small>{[...(i.options ?? []), i.notes].filter(Boolean).join(' · ')}</small>
                      <small>
                        {count ? money(count * i.unitPriceMinor) : 'Removed'}
                        {!i.canReduce
                          ? ' · Locked'
                          : count !== i.quantity
                            ? ' · Was ' + i.quantity
                            : ''}
                      </small>
                    </div>
                    {!quote && !busy && i.canReduce && (
                      <>
                        {count > 1 && (
                          <button aria-label={'Reduce ' + i.name} onClick={() => set(count - 1)}>
                            <Minus size={15} />
                          </button>
                        )}
                        {count < i.quantity && (
                          <button aria-label={'Restore ' + i.name} onClick={() => set(i.quantity)}>
                            <Undo2 size={15} />
                          </button>
                        )}
                        {count > 0 && (
                          <button aria-label={'Remove ' + i.name} onClick={() => set(0)}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {extra.map((line) => (
                <div key={line.key} className="edit-line">
                  <div>
                    <strong>
                      + {line.quantity} × {line.name}
                    </strong>
                    <small>{[line.options, line.notes].filter(Boolean).join(' · ')}</small>
                    <small>{money(line.unitPriceMinor * line.quantity)} · Added</small>
                  </div>
                  {!quote && !busy && (
                    <button
                      aria-label={'Remove addition ' + line.name}
                      onClick={() => add(extra.filter((i) => i.key !== line.key))}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </section>
            <section>
              {quote ? (
                <>
                  <h3>{saved ? 'Updated total' : 'Check the new total'}</h3>
                  {(
                    [
                      ['Previous total', bill.totalMinor],
                      ['New subtotal', quote.subtotalMinor],
                      ['VAT included', quote.taxMinor],
                      ['Service charge', quote.serviceChargeMinor],
                      ['New total', quote.totalMinor],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label} className="edit-line">
                      <span>{label}</span>
                      <strong>{money(n)}</strong>
                    </div>
                  ))}
                  {charge.description && <p>{charge.description}</p>}
                  <p>{reason}</p>
                  <p>
                    {saved
                      ? 'Tell the service unit about the changes and reprint the corrected check if needed.'
                      : 'Saving updates this order and its stock reservations. Confirm changes with the service unit.'}
                  </p>
                </>
              ) : choice ? (
                <>
                  <button type="button" onClick={() => choose(undefined)}>
                    Back to menu
                  </button>
                  <ItemEditor
                    outletId={outletId}
                    existing={extra}
                    item={choice}
                    currency={bill.currency}
                    onClose={() => choose(undefined)}
                    onAdd={(line) => {
                      add([...extra, line]);
                      choose(undefined);
                      search('');
                    }}
                  />
                </>
              ) : (
                <>
                  {bill.service?.waived && (
                    <p>A manager must confirm or remove the existing exemption.</p>
                  )}
                  {charge.form}
                  {bill.canAdd && (
                    <>
                      <h3>Add items</h3>
                      <label className="edit-search">
                        <Search size={17} />
                        <input
                          type="search"
                          placeholder="Find a menu item"
                          value={query}
                          onChange={(e) => search(e.target.value)}
                        />
                      </label>
                      {results.map((i) => (
                        <button
                          type="button"
                          className="edit-product"
                          key={i.id}
                          disabled={busy}
                          onClick={async () => {
                            if (await checkStock(i, 1)) {
                              warn('');
                              choose(i);
                            }
                          }}
                        >
                          <span>
                            {i.name}
                            <small>{stockError(i, extra, 1) || money(Number(i.priceMinor))}</small>
                          </span>
                          <Plus size={17} />
                        </button>
                      ))}
                      {!results.length && <p>No matching items available.</p>}
                    </>
                  )}
                </>
              )}
            </section>
          </div>
          <footer>
            {error && <p role="alert">{error}</p>}
            {!quote ? (
              <ChangeReason kind="order" disabled={busy} initial={reason} onChange={explain} />
            ) : (
              !saved && (
                <button disabled={busy} onClick={() => review(undefined)}>
                  Back to editing
                </button>
              )
            )}
            {saved ? (
              <button className="edit-primary" onClick={dismiss}>
                Done
              </button>
            ) : (
              <button
                className="edit-primary"
                disabled={
                  busy ||
                  !!choice ||
                  reason.trim().length < 3 ||
                  !charge.valid ||
                  !(
                    reductions.length + extra.length ||
                    charge.input.waiverReason ||
                    bill?.service?.waived ||
                    charge.input.serviceUnits !== bill?.service?.units
                  )
                }
                onClick={() => void submit()}
              >
                {busy ? 'Please wait…' : quote ? 'Save changes' : 'Review changes'}
              </button>
            )}
          </footer>
        </>
      ) : (
        <section>{error ? <p role="alert">{error}</p> : 'Checking order…'}</section>
      )}
    </dialog>
  );
}
