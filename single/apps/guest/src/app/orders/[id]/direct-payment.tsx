'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { guestClient } from '../../lib/guest-client';
type Status = {
  state: string;
  ref: string;
  amount: number;
  expires: string;
  details?: { accountName: string; accountNumber: string; bankName: string; ussd: string };
};
export function DirectPayment({ id, channel }: { id: string; channel: 'transfer' | 'ussd' }) {
  const path = 'payments/direct/' + id;
  const [data, set] = useState<Status>(),
    [message, tell] = useState(''),
    [busy, wait] = useState(false),
    [now, tick] = useState(Date.now);
  const router = useRouter();
  async function refresh() {
    try {
      const r = await guestClient<Status>(path);
      set(r);
      if (r.state === 'paid') router.refresh();
    } catch {
      tell('Unable to confirm the status. Check again before making a transfer.');
    }
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    const clock = setInterval(() => tick(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [id]);
  const seconds = data ? Math.floor((Date.parse(data.expires) - now) / 1000) : 0;
  const info = data?.details;
  return (
    <section className="order-card" aria-label="Payment instructions">
      <h2>{channel === 'transfer' ? 'Bank transfer' : 'GTBank USSD'}</h2>
      {!data && <p>Checking payment…</p>}
      {data?.state === 'paid' ? (
        <strong>Payment received</strong>
      ) : data?.state === 'active' && info && seconds > 0 ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <strong style={{ fontSize: 24 }}>
            ₦{(data.amount / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
          </strong>
          {info.ussd ? (
            <p>
              Authorise with your bank on your phone. <strong>{info.ussd}</strong>
            </p>
          ) : (
            <>
              <span>
                {info.bankName} · {info.accountName}
              </span>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(info.accountNumber).then(
                    () => tell('Copied account number'),
                    () => tell('Select the account number to copy it.'),
                  )
                }
              >
                <strong style={{ fontSize: 22 }}>{info.accountNumber}</strong> · Copy
              </button>
              <span>Transfer the exact amount once. Use this narration</span>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(data.ref).then(
                    () => tell('Reference copied'),
                    () => tell(data.ref),
                  )
                }
              >
                {data.ref} · Copy
              </button>
              <small>Use only for this order. Do not save this account.</small>
            </>
          )}
          <span>
            Expires in {Math.floor(seconds / 60)}m {seconds % 60}s · Waiting for payment
          </span>
        </div>
      ) : data && ['none', 'expired'].includes(data.state) ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const email = new FormData(e.currentTarget).get('email');
            wait(true);
            try {
              set(
                await guestClient<Status>(path, {
                  method: 'POST',
                  body: JSON.stringify({ channel, email: email || undefined }),
                }),
              );
              tell('');
            } catch (e) {
              tell(e instanceof Error ? e.message : 'Contact the cashier.');
            } finally {
              wait(false);
            }
          }}
        >
          <p>
            Do not use previous instructions. If you already paid, ask the cashier to check your
            transfer.
          </p>
          <label>
            Email for instant transfer or USSD
            <input type="email" name="email" required={channel === 'ussd'} />
          </label>
          <button disabled={busy}>Get payment instructions</button>
        </form>
      ) : data ? (
        <p>Awaiting confirmation. Please contact the cashier before paying again.</p>
      ) : null}
      <p role="status">{message}</p>
      {data?.state !== 'paid' && (
        <button type="button" onClick={() => void refresh()}>
          Check payment status
        </button>
      )}
    </section>
  );
}
