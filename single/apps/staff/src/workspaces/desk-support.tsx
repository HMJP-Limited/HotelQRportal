import { OrderTimes } from '../features/order-times';
import { ReasonField } from '@hotelqr/report-ui';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { OwnerOrders } from '@hotelqr/report-ui';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import { saveOwnerStatement } from '../desktop/owner-statement.js';
import { TransactionPanel } from '../features/transactions.js';
import { useSupportInbox } from '../features/staff-support.js';

type Props = {
  p: string;
  user: string;
  outlet: string;
  balances: boolean;
  config: { voidRequests: boolean; executiveRequests: boolean };
};
export function DeskSupport({ p, user, outlet, balances, config }: Props) {
  const inbox = useSupportInbox(p, user, true);
  const [text, find] = useState(''),
    [review, setReview] = useState(''),
    [decision, setDecision] = useState('');
  const [status, set] = useState('open');
  const send = useMutation({
    mutationFn: ({ id, body }: { id?: string; body: object }) =>
      api('/api/v1/staff/support/' + p + '/requests' + (id ? '/' + id : ''), {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      setDecision('');
      await inbox.refetch();
    },
  });
  if (inbox.isError)
    return (
      <p role="alert">
        Could not load the inbox. <button onClick={() => inbox.refetch()}>Retry</button>
      </p>
    );
  if (!inbox.data) return <p>Checking outstanding work…</p>;
  const match = (r: { outletId?: string; number: string; outlet: string }) =>
    (!outlet || outlet === r.outletId) &&
    (r.number + ' ' + r.outlet).toLowerCase().includes(text.trim().toLowerCase());
  const reminders = inbox.data.reminders.filter(match),
    requests = inbox.data.requests.filter(match);
  const selected = requests.find(
    (r) => r.id === review && r.canAct && r.state === 'open' && r.kind !== 'executive',
  );
  const visible = requests.filter(
    (r) =>
      status === 'all' ||
      (status === 'mine'
        ? r.mine
        : status === 'review'
          ? r.review && r.state === 'open'
          : r.state === status),
  );
  return (
    <>
      <div className="rk-tools">
        <label>
          Order or outlet
          <input type="search" value={text} onChange={(e) => find(e.target.value)} />
        </label>
        {!balances && (
          <label>
            Queue
            <select value={status} onChange={(e) => set(e.target.value)}>
              <option value="open">Open</option>
              <option value="review">For my review</option>
              <option value="mine">My requests</option>
              <option value="all">All requests</option>
            </select>
          </label>
        )}
      </div>
      {balances ? (
        <>
          {!reminders.length && <p>No outstanding reminders.</p>}
          {reminders.map((r) => (
            <article className="rk-card" key={r.id}>
              <small>
                {r.outlet}
                <OrderTimes order={r} />
              </small>
              <h2>{r.number}</h2>
              <strong>
                {new Intl.NumberFormat('en-NG', { style: 'currency', currency: r.currency }).format(
                  r.amountMinor / 100,
                )}{' '}
                due
              </strong>
            </article>
          ))}
        </>
      ) : (
        <>
          <form
            className="rk-tools"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                fields = new FormData(form);
              send.mutate({ body: Object.fromEntries(fields) }, { onSuccess: () => form.reset() });
            }}
          >
            <label>
              Request
              <select name="kind">
                {config.voidRequests && <option value="void">Full void</option>}
                {config.executiveRequests && <option value="executive">Executive order</option>}
              </select>
            </label>
            <label>
              Order number
              <input name="orderNumber" required minLength={6} maxLength={80} />
            </label>
            <label>
              Reason
              <ReasonField category="order" name="reason" required minLength={6} maxLength={500} />
            </label>
            <button disabled={send.isPending}>Request review</button>
          </form>
          {send.isError && <p role="alert">{send.error.message}</p>}
          {send.isSuccess && <p role="status">Request saved.</p>}
          {requests.some((r) => r.kind === 'executive' && r.canAct) && (
            <OwnerOrders
              request={api}
              operator={user}
              propertyId={p}
              save={pos ? (lines) => saveOwnerStatement(lines, user) : undefined}
            />
          )}
          {!visible.length && <p>No requests in this queue.</p>}
          {visible.map((r) => (
            <article className="rk-card" key={r.id}>
              <small>
                {r.outlet} · {r.state} · {new Date(r.createdAt).toLocaleString('en-GB')}
              </small>
              <h2>
                {r.kind === 'cancel'
                  ? 'Cancellation'
                  : r.kind === 'void'
                    ? 'Full void'
                    : 'Executive order'}{' '}
                · {r.number}
              </h2>
              <p>{r.reason}</p>
              <p>{r.decision}</p>
              {r.state === 'open' && (
                <div className="rk-tools">
                  {r.canAct && r.kind !== 'executive' && r.outletId && (
                    <button onClick={() => setReview(r.id)}>
                      {r.kind === 'cancel' ? 'Review cancellation' : 'Review void'}
                    </button>
                  )}
                  {r.canAct && r.kind === 'executive' && (
                    <button
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('executive-order:review', {
                            detail: { property: p, number: r.number },
                          }),
                        )
                      }
                    >
                      Review conversion
                    </button>
                  )}
                  {r.review && (
                    <button
                      onClick={() => setDecision(r.id + (r.canComplete ? 'completed' : 'declined'))}
                    >
                      {r.canComplete ? 'Mark completed' : 'Decline'}
                    </button>
                  )}
                  {r.mine && (
                    <button onClick={() => setDecision(r.id + 'withdrawn')}>Withdraw</button>
                  )}
                  {decision.startsWith(r.id) && (
                    <form
                      className="rk-tools"
                      onSubmit={(e) => {
                        e.preventDefault();
                        send.mutate({
                          id: r.id,
                          body: {
                            state: decision.slice(r.id.length),
                            note: new FormData(e.currentTarget).get('note'),
                          },
                        });
                      }}
                    >
                      <label>
                        Decision note
                        <ReasonField
                          category="review"
                          name="note"
                          maxLength={500}
                          minLength={6}
                          required={decision.endsWith('declined')}
                        />
                      </label>
                      <button disabled={send.isPending}>
                        Confirm · {decision.slice(r.id.length)}
                      </button>
                      <button type="button" onClick={() => setDecision('')}>
                        Cancel
                      </button>
                    </form>
                  )}
                </div>
              )}
            </article>
          ))}
          {selected?.outletId && (
            <TransactionPanel
              property={p}
              operator={user}
              sites={[{ id: selected.outletId, name: selected.outlet }]}
              initialNumber={selected.number}
              initialAction={selected.kind === 'cancel' ? 'cancel' : 'void'}
              close={() => {
                setReview('');
                void inbox.refetch();
              }}
            />
          )}
        </>
      )}
    </>
  );
}
