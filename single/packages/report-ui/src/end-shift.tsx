import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';

type Preview = {
  review: string;
  orders: number;
  payments: number;
  net: number;
  currency: string;
  outstanding: number;
  unpaid: { number: string; due: number }[];
};
export function EndShift({
  path,
  row,
  send,
  close,
  saved,
}: {
  path: string;
  row: { id: string; staff: string; updatedAt: string };
  send: <T>(path: string, init: RequestInit) => Promise<T>;
  close: () => void;
  saved: () => void;
}) {
  const url = path + '/' + row.id + '/end';
  const [reason, set] = useState('');
  const [acknowledge, check] = useState(false);
  const post = <T,>(confirm?: object) =>
    send<T>(url, { method: 'POST', body: JSON.stringify({ updatedAt: row.updatedAt, confirm }) });
  const { data: d, error } = useQuery({
    queryKey: ['end-preview', url, row.updatedAt],
    queryFn: () => post<Preview>(),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: (review: string) => post({ reason, review, acknowledge }),
    onSuccess: saved,
  });
  const amount = (n: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: d!.currency }).format(n / 100);
  return (
    <form
      style={{ display: 'grid', gap: 14, padding: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (d && acknowledge && !save.isPending) save.mutate(d.review);
      }}
    >
      <strong>End {row.staff}’s shift now?</strong>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !d ? (
        <p>Checking orders and payments…</p>
      ) : (
        <>
          <div>
            {d.orders} orders · {d.payments} payments · Net {amount(d.net)}
          </div>
          <strong>Outstanding {amount(d.outstanding)}</strong>
          {d.unpaid.length > 0 && (
            <ul style={{ maxHeight: 140, overflow: 'auto' }}>
              {d.unpaid.map((b, i) => (
                <li key={i}>
                  #{b.number} · {amount(b.due)}
                </li>
              ))}
            </ul>
          )}
          <label>
            Reason for ending early
            <input
              style={{ display: 'block', width: '100%', padding: 10 }}
              required
              minLength={3}
              maxLength={240}
              value={reason}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <label>
            <input
              style={{ width: 'auto' }}
              type="checkbox"
              required
              checked={acknowledge}
              onChange={(e) => check(e.target.checked)}
            />{' '}
            I reviewed the balances. This ends access for this shift and closes pending extension
            requests. Unpaid orders remain outstanding.
          </label>
        </>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button type="button" className="ops-button" disabled={save.isPending} onClick={close}>
          Cancel
        </button>
        <button
          className="ops-button"
          style={{ background: '#922d27', color: 'white' }}
          disabled={!d || save.isPending || reason.trim().length < 3 || !acknowledge}
        >
          End Shift Now
        </button>
      </div>
    </form>
  );
}
