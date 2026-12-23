import { useEffect, useState } from 'react';
import './store-board.css';
type Invitation = {
  hotel: string;
  supplier: string;
  ref: string;
  summary: string;
  today: string;
  currency: string;
  channel: 'quote' | 'order';
};
async function request(token: string, action: string, values: Record<string, string> = {}) {
  const r = await fetch('/api/v1/staff/sku/vendor/reply', {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, action, ...values }),
  });
  if (!r.ok) throw Error();
  return r.json() as Promise<Invitation>;
}
export function SupplierReply({ token }: { token: string }) {
  const [invite, load] = useState<Invitation>(),
    [done, finish] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState('');
  useEffect(() => {
    void request(token, 'read')
      .then(load)
      .catch(() =>
        warn('This link is unavailable. Check your connection or ask purchasing for a new link.'),
      );
  }, [token]);
  const quote = invite?.channel === 'quote';
  return (
    <main className="stock-board supplier-reply">
      <section className="stock-panel">
        <small>{invite?.hotel || 'Purchasing'}</small>
        {done ? (
          <h1 role="status">Thank you. Your response was recorded.</h1>
        ) : invite ? (
          <>
            <h1>{quote ? 'Submit quotation' : 'Confirm delivery date'}</h1>
            <p>
              {invite.supplier} · {invite.ref}
            </p>
            {!quote && <small>Product code, quantity and unit price in {invite.currency}</small>}
            <pre>{invite.summary}</pre>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = new FormData(e.currentTarget);
                wait(true);
                warn('');
                try {
                  await request(
                    token,
                    'submit',
                    Object.fromEntries(Array.from(form, ([key, value]) => [key, String(value)])),
                  );
                  finish(true);
                } catch {
                  warn(
                    'Unable to confirm. Check the details or contact purchasing to verify whether a response was received.',
                  );
                } finally {
                  wait(false);
                }
              }}
            >
              <label>
                Your reference
                <input required name="reference" maxLength={80} />
              </label>
              {quote && (
                <label>
                  Unit price in {invite.currency}
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="9999999.99"
                    name="cost"
                  />
                </label>
              )}
              <label>
                {quote ? 'Quotation valid through' : 'Expected delivery'}
                <input required name="date" type="date" min={invite.today} />
              </label>
              <small>Check the details before submitting. This link accepts one response.</small>
              <button type="submit" disabled={busy}>
                {busy ? 'Sending…' : quote ? 'Submit quotation' : 'Confirm date'}
              </button>
            </form>
          </>
        ) : (
          !error && <p role="status">Checking invitation…</p>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}
