import { useState } from 'react';
export type DistributionRow = {
  day: string;
  recipient: string;
  outlet: string;
  state: string;
  net: number;
  gross: number;
  fee: number;
  volume: number;
  issue: boolean;
  route: string;
  transfer: number;
};
const currency = (n: number) =>
  '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const colors = ['#18866a', '#4484bd', '#b37622', '#8166c2', '#b05268', '#617787'];
export function DistributionReport({
  rows,
  download = false,
}: {
  rows: DistributionRow[];
  download?: boolean;
}) {
  const [filter, set] = useState('');
  const list = rows.filter((r) => !filter || r.recipient === filter);
  const sum = (key: 'net' | 'gross' | 'fee' | 'transfer', items = list) =>
    items.reduce((s, r) => s + r[key], 0);
  const total = sum('net');
  const group = (key: 'day' | 'outlet' | 'recipient') => {
    const groups = new Map<string, number>();
    for (const r of list) groups.set(r[key], (groups.get(r[key]) ?? 0) + r.net);
    return Array.from(groups).sort(([a, x], [b, y]) =>
      key === 'day' ? a.localeCompare(b) : y - x,
    );
  };
  const shares = group('recipient');
  let cursor = 0;
  const gradient = shares
    .map(([, n], i) => {
      const start = cursor;
      cursor += (100 * n) / (total || 1);
      return colors[i % colors.length] + ' ' + start + '% ' + cursor + '%';
    })
    .join(',');
  const series = group('day');
  const max = Math.max(...series.map(([, n]) => n), 1);
  if (!rows.length)
    return (
      <p>
        No recorded distributions in this period. Only captured payments with a distribution profile
        appear here.
      </p>
    );
  return (
    <section
      style={{ display: 'grid', gap: 16, minWidth: 0, gridTemplateColumns: 'minmax(0,1fr)' }}
    >
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <label>
          Beneficiary{' '}
          <select value={filter} onChange={(e) => set(e.target.value)}>
            <option value="">All beneficiaries</option>
            {[...new Set(rows.map((r) => r.recipient))].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {download && (
          <button
            onClick={() => {
              const csv = [Object.keys(rows[0]!), ...list.map((r) => Object.values(r))]
                .map((a) =>
                  a
                    .map(
                      (v) =>
                        '"' +
                        String(v)
                          .replace(/^[\s=+@-]/, "'﻿$&")
                          .replaceAll('"', '""') +
                        '"',
                    )
                    .join(','),
                )
                .join('\r\n');
              const link = document.createElement('a');
              link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
              link.download = 'settlements-kobo.csv';
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            }}
          >
            Export statement · kobo
          </button>
        )}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(155px,1fr))',
          gap: 10,
        }}
      >
        {Object.entries({
          'Gross allocation': sum('gross'),
          'Processing fees': sum('fee'),
          'Net allocation': total,
          'Paid or settled': sum(
            'net',
            list.filter((r) => ['settled', 'paid'].includes(r.state)),
          ),
          Outstanding: sum(
            'net',
            list.filter((r) => !['internal', 'settled', 'paid', 'reviewed'].includes(r.state)),
          ),
          'Transfer fees': sum('transfer'),
          'Needs review': sum(
            'net',
            list.filter((r) => r.issue || ['variance', 'failed'].includes(r.state)),
          ),
        }).map(([k, v]) => (
          <div
            key={k}
            style={{
              background: '#27866310',
              border: '1px solid #6a96894d',
              borderRadius: 12,
              padding: 14,
            }}
          >
            <small>{k}</small>
            <strong style={{ display: 'block', fontSize: 18, marginTop: 6 }}>{currency(v)}</strong>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
        {total > 0 && (
          <div
            role="img"
            aria-label="Distribution by beneficiary"
            style={{
              width: 125,
              height: 125,
              borderRadius: '50%',
              background: 'conic-gradient(' + gradient + ')',
              maskImage: 'radial-gradient(transparent 44%, black 45%)',
            }}
          />
        )}
        <div style={{ flex: '1 1 220px' }}>
          <h3>Net by beneficiary</h3>
          {shares.map(([name, v], i) => (
            <p key={name}>
              <span style={{ color: colors[i % colors.length] }}>● </span>
              {name} · {currency(v)}
            </p>
          ))}
        </div>
        <div style={{ flex: '1 1 230px' }}>
          <h3>Outlet comparison</h3>
          {group('outlet').map(([name, v]) => (
            <div key={name}>
              {name} · {currency(v)}
              <div
                style={{
                  margin: '5px 0 10px',
                  background: '#288972',
                  borderRadius: 3,
                  height: 7,
                  width: (100 * v) / (total || 1) + '%',
                }}
              />
            </div>
          ))}
        </div>
      </div>
      <h3>Net allocation by trading date</h3>
      <div style={{ display: 'flex', gap: 3, alignItems: 'end', height: 96 }}>
        {series.map(([date, n]) => (
          <div
            key={date}
            title={date + ' · ' + currency(n)}
            style={{
              flex: 1,
              height: Math.max(2, (96 * n) / max),
              background: '#338977',
              borderRadius: 3,
            }}
          />
        ))}
      </div>
      <small>
        {series[0]?.[0]} — {series.at(-1)?.[0]} · Activity days only. Internal allocations do not
        represent a bank payout.
      </small>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', textAlign: 'left', whiteSpace: 'nowrap' }}>
          <thead>
            <tr>
              {[
                'Date',
                'Beneficiary',
                'Outlet',
                'Route',
                'Lines',
                'Gross',
                'Fee',
                'Net',
                'Status',
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={i}>
                {[
                  r.day,
                  r.recipient,
                  r.outlet,
                  r.route,
                  r.volume,
                  currency(r.gross),
                  currency(r.fee),
                  currency(r.net),
                  r.issue ? 'Review' : r.state,
                ].map((v, j) => (
                  <td style={{ padding: '9px 8px 9px 0' }} key={j}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
