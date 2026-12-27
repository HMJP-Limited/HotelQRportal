import { ReasonField } from '@hotelqr/report-ui';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';

type Review = {
  pending?: { version: number; author: string; config: unknown };
  approver: boolean;
  operator: boolean;
  requests: {
    ref: string;
    amount: number;
    recipient: string;
    maker: string;
    name: string;
    last: string;
    number: string;
    state: string;
  }[];
};
export function DistributionReview({ property }: { property: string }) {
  const path = '/api/v1/admin/properties/' + property + '/distribution';
  const user = currentUser()?.id;
  const q = useQuery({
    queryKey: [user, path, 'review'],
    queryFn: () => api<Review>(path + '/review'),
    gcTime: 0,
    retry: false,
  });
  const [note, set] = useState(''),
    [message, tell] = useState(''),
    [busy, wait] = useState(false);
  const d = q.data;
  if (!d)
    return (
      <p>
        {q.isError
          ? 'An owner must assign Paystack review or operating access for this hotel.'
          : 'Loading distribution approvals…'}
      </p>
    );
  const disabled = busy || note.trim().length < 5;
  async function decide(type: string, row?: Review['requests'][number]) {
    if (
      disabled ||
      !window.confirm(
        type === 'release'
          ? 'Send ' +
              price(row!.amount) +
              ' to ' +
              row!.name +
              ' •••• ' +
              row!.last +
              ' through Paystack?'
          : 'Confirm ' + type + '?',
      )
    )
      return;
    wait(true);
    tell('');
    try {
      await api(path, {
        method: 'POST',
        body: JSON.stringify({
          type,
          version: d?.pending?.version,
          note,
          ref: row?.ref,
          to: row?.recipient,
        }),
      });
      set('');
      tell('Recorded. Check the updated status.');
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Check the status before retrying.');
    } finally {
      await q.refetch();
      wait(false);
    }
  }
  const price = (n: number) =>
    '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
  return (
    <section style={{ display: 'grid', gap: 12, minWidth: 0 }}>
      <h2>Paystack split approvals</h2>
      <p>
        Hotel-wide review. Changes require MFA. The person who submits a request cannot also approve
        it.
      </p>
      <label>
        Reason for decision{' '}
        <ReasonField
          category="finance"
          value={note}
          onValueChange={(reasonText) => set(reasonText)}
          placeholder="At least five characters"
        />
      </label>
      <div role="status">{message}</div>
      {d.pending ? (
        <article>
          <h3>Proposed configuration · V{d.pending.version}</h3>
          <p>
            Submitted by {d.pending.author}. Amounts are in kobo. Rates use basis points. 200 means
            2%.
          </p>
          <pre
            style={{
              overflow: 'auto',
              maxHeight: 400,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {JSON.stringify(d.pending.config, null, 2)}
          </pre>
          {d.approver && (
            <>
              <button
                disabled={disabled || d.pending.author === user}
                onClick={() => decide('approve')}
              >
                Approve configuration
              </button>{' '}
              <button disabled={disabled} onClick={() => decide('reject')}>
                Reject
              </button>
            </>
          )}
        </article>
      ) : (
        <p>No proposed configuration.</p>
      )}
      {d.requests.map((r) => (
        <article key={r.ref + r.recipient}>
          <strong>
            {r.number} · {r.name} •••• {r.last} · {price(r.amount)}
          </strong>
          <p>
            {r.ref} · {r.state}
          </p>
          {r.state === 'requested' && d.approver && (
            <button disabled={disabled || r.maker === user} onClick={() => decide('release', r)}>
              Approve and send
            </button>
          )}
          {r.state === 'due' && d.operator && (
            <button disabled={disabled} onClick={() => decide('request', r)}>
              Request payout
            </button>
          )}
        </article>
      ))}
      <button disabled={busy} onClick={() => q.refetch()}>
        Refresh
      </button>
    </section>
  );
}
