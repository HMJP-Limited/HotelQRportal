import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown, Users, Coffee, Wallet, Clock } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { PeriodPicker, bounds, type Selection } from './report-period.js';
import type { Board } from './breakfast.js';
import type { BreakfastPeriod } from './breakfast-document.js';
import type { Section } from '../features/a4-report.js';

const money = (n = 0) =>
  new Intl.NumberFormat('en-NG', { currency: 'NGN', style: 'currency' }).format(n / 100);
export function BreakfastAnalytics({ board, propertyId }: { board: Board; propertyId: string }) {
  const [selection, change] = useState<Selection>({ kind: 'day', anchor: board.day });
  const [message, warn] = useState('');
  const [saving, save] = useState(false);
  const { start, end, error } = bounds(selection, board.today);
  const q = useQuery({
    queryKey: ['breakfast-analytics', currentUser()?.id, propertyId, start, end],
    queryFn: () =>
      api<BreakfastPeriod>(
        '/api/v1/staff/breakfast/' +
          propertyId +
          '/report?' +
          new URLSearchParams({ from: start, through: end }),
      ),
    enabled: !error,
    refetchInterval: 30000,
    gcTime: 0,
  });
  const data = q.data,
    t = data?.totals;
  const sections: Section[] =
    data && t
      ? [
          {
            title: 'Guest service',
            headers: [
              'Occupied rooms¹',
              'Guests',
              'Served',
              'Restaurant',
              'Delivered',
              'No-show',
              'Declined',
            ],
            widths: [17, 12, 12, 15, 14, 14, 12],
            rows: [[t.occupied, t.guests, t.served, t.dineIn, t.delivered, t.missed, t.declined]],
          },
          {
            title: 'Service queue',
            headers: [
              'Waiting',
              'Requested',
              'Ready',
              'Pending',
              'Approved',
              'Rejected',
              'Automatic',
            ],
            widths: [1, 1, 1, 1, 1, 1, 1],
            rows: [
              [t.waiting, t.requested, t.ready, t.pending, t.approved, t.rejected, t.automatic],
            ],
          },
          ...(data.financial
            ? [
                {
                  title: 'Service quantities and guest charges before credits',
                  headers: ['Service', 'Units incl. executive', 'Guest charges'],
                  widths: [45, 25, 30],
                  rows: [
                    ['Room delivery', t.units, money(t.deliveryMinor)],
                    ['Extra Complimentary Breakfast', t.extraBreakfast, money(t.breakfastMinor)],
                    ['Extra Breakfast Protein', t.extraProtein, money(t.proteinMinor)],
                  ],
                },
                {
                  title: 'Settlement by bill method',
                  headers: ['Method', 'Net billed', 'Balance due'],
                  widths: [40, 30, 30],
                  rows: data.methods.map((m) => [
                    (
                      {
                        manual_pos: 'POS terminal',
                        manual_transfer: 'Bank transfer',
                        cash_on_delivery: 'Cash',
                      } as Record<string, string>
                    )[m.method] ?? m.method.replaceAll('_', ' '),
                    money(m.billed),
                    money(m.due),
                  ]),
                },
                {
                  title: 'Financial summary',
                  headers: [
                    'Credits',
                    'Net billed',
                    'Collected',
                    'Balance due',
                    'Executive orders',
                    'Executive value',
                  ],
                  widths: [15, 16, 17, 17, 17, 18],
                  rows: [
                    [
                      money(t.credits),
                      money(t.billed),
                      money(t.collected),
                      money(t.due),
                      t.executiveOrders,
                      money(t.executiveMinor),
                    ],
                  ],
                },
              ]
            : []),
          {
            title: 'Meal choices',
            headers: ['Meal', 'Count'],
            widths: [75, 25],
            rows: data.meals.map((m) => [m.name, m.count]),
          },
          {
            title: 'Daily activity',
            headers: [
              'Date',
              'Served',
              'Delivery',
              'Extras',
              'Protein',
              ...(data.financial ? ['Net billed', 'Collected', 'Due'] : []),
            ],
            widths: [15, 8, 9, 8, 8, ...(data.financial ? [17, 17, 15] : [])],
            rows: data.days.map((d) => [
              d.day,
              d.served,
              d.delivered,
              d.extraBreakfast,
              d.extraProtein,
              ...(data.financial ? [money(d.billed), money(d.collected), money(d.due)] : []),
            ]),
          },
        ]
      : [];
  const description =
    start +
    ' – ' +
    end +
    ' · ' +
    board.zone +
    ' · ¹ Occupied rooms count once per service day. Executive value is separate from guest charges.';
  async function download() {
    warn('');
    save(true);
    try {
      const { saveA4 } = await import('../features/a4-report.js');
      await saveA4({
        title: 'Breakfast analytics',
        hotel: board.propertyName,
        zone: board.zone,
        description,
        name: 'Breakfast-analytics-' + start + '-' + end,
        sections,
      });
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not save report.');
    } finally {
      save(false);
    }
  }
  return (
    <section className="bf-analysis">
      <header>
        <PeriodPicker
          label="Breakfast analysis"
          options={['day', 'week', 'month', 'quarter', 'year', 'range']}
          value={selection}
          change={change}
          today={board.today}
        />
        <button onClick={() => void q.refetch()} disabled={!!error || q.isFetching}>
          Refresh analysis
        </button>
        <button onClick={() => void download()} disabled={!!error || !data || q.isError || saving}>
          <FileDown size={16} />
          Analytics PDF
        </button>
      </header>
      {message && <p role="alert">{message}</p>}
      {error || q.isError ? (
        <p role="alert">{error || q.error?.message}</p>
      ) : !t || !data ? (
        <p>Loading analysis…</p>
      ) : (
        <>
          <div className="bfa-cards">
            <article>
              <Users />
              Guests served
              <strong>
                {t.served} / {t.guests}
              </strong>
              <progress value={t.served} max={t.guests || 1} aria-label="Served" />
            </article>
            <article>
              <Coffee />
              Room deliveries<strong>{t.delivered}</strong>
              {t.dineIn} in restaurant
            </article>
            {data.financial && (
              <>
                <article>
                  <Wallet />
                  Net collected<strong>{money(t.collected)}</strong>
                  {money(t.billed)} billed
                </article>
                <article>
                  <Clock />
                  Balance due<strong>{money(t.due)}</strong>
                  {money(t.credits)} credited
                </article>
              </>
            )}
          </div>
          <p>{description}</p>
          {sections.map((s) => (
            <article key={s.title}>
              <h2>{s.title}</h2>
              {s.rows.length ? (
                <div>
                  <table>
                    <thead>
                      <tr>
                        {s.headers.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {s.rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((v, j) => (
                            <td key={j}>{v ?? '—'}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No records in this period.</p>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
