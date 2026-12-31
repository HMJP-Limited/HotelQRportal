import { api } from '../lib/api.js';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Table, type Data } from './oversight.js';
type Pulse = {
  grants?: string[];
  snapshots: { by: string; to: string; sales: number; orders: number; net: number; due: number }[];
  current: boolean;
  context: boolean;
  previous: Data['totals'];
  previousStart: string;
  previousEnd: string;
  cutoff: string;
  expenses: number | null;
  rooms: number | null;
  occupied: number | null;
  duty: { user: { name: string }; role: string; startsAt: string; endsAt: string }[];
  kitchen: { stage: string; count: number }[];
  breakfast: { day: string; rooms: number }[];
  stock: {
    location: string;
    available: number;
    minimum?: number;
    alerts?: boolean;
    name: string;
  }[];
  terminals: { name: string; version: string; status: string; seenAt?: string }[];
};
export function PulsePanel({
  base,
  r,
  x,
  cash,
  stamp,
  readOnly,
}: {
  readOnly?: boolean;
  base: string;
  r: Data;
  x: Pulse;
  cash: (v: number | null) => string;
  stamp: (v: string) => string;
}) {
  const client = useQueryClient();
  const [note, say] = useState('');
  const [tab, set] = useState('Compare'),
    [minutes, wait] = useState(30),
    [minimum, threshold] = useState('');
  const due = r.bills.filter(
    (b) => b.due && +new Date(x.cutoff) - +new Date(b.at) >= minutes * 60000,
  );
  const low = x.stock.filter(
    (s) =>
      s.alerts !== false && s.available <= (minimum === '' ? (s.minimum ?? 5) : Number(minimum)),
  );
  const disconnected = (v?: string) => !v || +new Date(r.issued) - +new Date(v) > 300000;
  const alerts = due.length + low.length + x.terminals.filter((t) => disconnected(t.seenAt)).length;
  const totals = new Map<string, number>();
  for (const b of r.bills) {
    if (b.status.startsWith('Internal') || b.method === 'owner_internal') continue;
    for (const part of b.parts?.length ? b.parts : [{ outlet: b.outlet, net: b.amount }]) {
      const key = part.outlet ?? 'Unassigned';
      totals.set(key, (totals.get(key) ?? 0) + part.net);
    }
  }
  return (
    <section className="ov-box">
      <b>Operations at {stamp(x.cutoff)}</b> · Refresh every 30 seconds · {alerts} alerts
      <div className="ov-row">
        {[
          'Compare',
          'Outlets',
          'Alerts',
          'On duty',
          'Kitchen',
          ...(x.context
            ? [
                ...(!x.grants || x.grants.includes('rooms') ? ['Rooms & breakfast'] : []),
                'Snapshots',
              ]
            : []),
          ...(x.current
            ? [...(!x.grants || x.grants.includes('inventory') ? ['Stock'] : []), 'Terminals']
            : []),
        ].map((k) => (
          <button aria-pressed={k === tab} key={k} onClick={() => set(k)}>
            {k}
          </button>
        ))}
      </div>
      {tab === 'Snapshots' && (
        <>
          <p>
            Last 100 saved hotel totals within the period. Each covers midnight to capture time. No
            historical values are inferred.
          </p>
          {x.current && !readOnly && (
            <button
              onClick={async () => {
                try {
                  await api(base + '/snapshot', { method: 'POST', body: '{}' });
                  say('Snapshot saved');
                  await client.invalidateQueries({
                    predicate: (q) => String(q.queryKey[1]).startsWith(base + '/report'),
                  });
                } catch (e) {
                  say(String(e));
                }
              }}
            >
              Save current totals
            </button>
          )}{' '}
          {note}
          <Table
            columns={['Captured', 'By', 'Orders', 'Sales', 'Collected', 'Due']}
            rows={x.snapshots.map((s) => [
              stamp(s.to),
              s.by,
              s.orders,
              cash(s.sales),
              cash(s.net),
              cash(s.due),
            ])}
          />
        </>
      )}
      {tab === 'Compare' && (
        <>
          <p>
            Against the preceding interval, same elapsed time · {stamp(x.previousStart)} –{' '}
            {stamp(x.previousEnd)}
          </p>
          <Table
            columns={['Measure', 'Selected', 'Previous', 'Change']}
            rows={(
              [
                'orders',
                'sales',
                'net',
                'outstanding',
                'credits',
                'cancelled',
                'refunded',
                'vat',
              ] as const
            ).map((k) => {
              const a = r.totals[k],
                b = x.previous[k];
              return [
                k,
                ...[a, b, a - b].map((v) => (['orders', 'cancelled'].includes(k) ? v : cash(v))),
              ];
            })}
          />
          <p>
            Approved expenses by calendar date · {cash(x.expenses)}. Profit requires complete costs.
            Historical balances and kitchen stages reflect subsequent updates.
          </p>
        </>
      )}
      {tab === 'Outlets' && (
        <Table
          columns={['Outlet', 'Sales after credits']}
          rows={Array.from(totals, ([k, v]) => [k, cash(v)])}
        />
      )}
      {tab === 'Alerts' && (
        <>
          <div className="ov-row">
            <label>
              Outstanding after minutes
              <input
                type="number"
                min="0"
                value={minutes}
                onChange={(e) => wait(Math.max(0, +e.target.value))}
              />
            </label>
            <label>
              Stock at or below
              <input
                type="number"
                placeholder="Item rules"
                value={minimum}
                onChange={(e) => threshold(e.target.value)}
              />
            </label>
          </div>
          <Table
            columns={['Issue', 'Reference', 'Value']}
            rows={[
              ...due.map((b) => ['Outstanding', b.number, cash(b.due!)]),
              ...low.map((s) => ['Low stock', s.location + ' · ' + s.name, s.available]),
              ...x.terminals
                .filter((t) => disconnected(t.seenAt))
                .map((t) => [
                  'No heartbeat for 5 minutes',
                  t.name,
                  t.seenAt ? stamp(t.seenAt) : 'Never',
                ]),
            ]}
          />
        </>
      )}
      {tab === 'On duty' && (
        <Table
          columns={['Staff', 'Duty role', 'Start', 'End']}
          rows={x.duty.map((d) => [d.user.name, d.role, stamp(d.startsAt), stamp(d.endsAt)])}
        />
      )}
      {tab === 'Kitchen' && (
        <Table
          columns={['Ticket stage', 'Count']}
          rows={x.kitchen.map((k) => [k.stage, k.count])}
        />
      )}
      {tab === 'Rooms & breakfast' && (
        <>
          <p>
            {x.occupied == null
              ? 'Occupancy unverified'
              : 'Occupied in stay ledger · ' +
                x.occupied +
                ' of ' +
                x.rooms +
                ' currently registered rooms'}
          </p>
          <Table
            columns={['Service day', 'Breakfast room records']}
            rows={x.breakfast.map((b) => [b.day, b.rooms])}
          />
        </>
      )}
      {tab === 'Stock' && (
        <Table
          columns={['Product', 'Location', 'Available']}
          rows={x.stock.map((s) => [s.name, s.location, s.available])}
        />
      )}
      {tab === 'Terminals' && (
        <Table
          columns={['Terminal', 'Installed', 'Update', 'Last heartbeat']}
          rows={x.terminals.map((t) => [
            t.name,
            t.version,
            t.status,
            t.seenAt ? stamp(t.seenAt) : 'Never',
          ])}
        />
      )}
      {!x.current && (
        <small>Live stock and terminal data require a current, hotel-wide view.</small>
      )}
    </section>
  );
}
