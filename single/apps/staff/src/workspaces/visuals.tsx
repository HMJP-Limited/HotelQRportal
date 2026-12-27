import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';
export type Point = { date: string; first: number; second: number };
export const num = (n: number) => n.toLocaleString('en-US');
export function Metric({
  name,
  value,
  detail,
  Icon,
  action,
  values,
  tone = '',
}: {
  name: string;
  value: string;
  detail: string;
  Icon: LucideIcon;
  action: () => void;
  values?: number[];
  tone?: string;
}) {
  const id = 'trend' + useId().replace(/:/g, '');
  const max = Math.max(...(values || []), 0),
    min = Math.min(...(values || []), 0);
  const path = values
    ?.map(
      (v, i) =>
        (i ? 'L' : 'M') +
        (100 * i) / Math.max(1, values.length - 1) +
        ' ' +
        (32 - (30 * (v - min)) / (max - min || 1)),
    )
    .join(' ');

  return (
    <button className={'metric ' + tone} onClick={action}>
      <span className="metric-top">
        <span className="label">{name}</span>
        <span className={'ico ' + tone}>
          <Icon />
        </span>
      </span>
      <span className="number">{value}</span>
      <span className="caption">{detail}</span>
      {values && values.length > 1 && (
        <svg aria-hidden className="spark" viewBox="0 0 100 34" preserveAspectRatio="none">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".22" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={path + ' L100 34 L0 34Z'} fill={'url(#' + id + ')'} />
          <path d={path} stroke="currentColor" strokeWidth="2.4" fill="none" />
          {values.map((v, i) => {
            const h = Math.max(0, (31 * v) / (max || 1));
            return (
              <rect
                key={i}
                width={70 / values.length}
                height={h}
                x={(100 * i) / values.length}
                y={33 - h}
                fill="currentColor"
                opacity={0.32 + (0.68 * (i + 1)) / values.length}
                rx="1"
              />
            );
          })}
        </svg>
      )}
    </button>
  );
}
export function Graph({
  operational = false,
  series,
  finance,
  setDays,
  currency,
}: {
  series: Point[];
  operational?: boolean;
  finance: boolean;
  setDays: (n: number) => void;
  currency: string;
}) {
  const gid = 'fill' + useId().replace(/:/g, '');
  const counts = series.flatMap((r) => [r.first, r.second]),
    max = Math.max(0, ...counts),
    min = Math.min(0, ...counts);
  const power = 10 ** Math.floor(Math.log10(Math.max(1, (max - min) / 4))),
    step = Math.ceil((max - min) / 4 / power) * power || 1;
  const base = Math.floor(min / step) * step,
    scale = Math.ceil((max - base) / step) || 4;
  const dx = 560 / Math.max(1, series.length - (finance ? 1 : 0)),
    x = (i: number) => 85 + dx * (i + (finance ? 0 : 0.5)),
    y = (v: number) => 171 - ((v - base) / step / scale) * 150;
  const names = finance
    ? operational
      ? ['Orders taken', 'Receipts']
      : ['Delivered sales', 'Matched receipts']
    : ['Inbound lines', 'Outbound lines'];
  const fmt = (n: number) =>
    finance
      ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(
          n / 100,
        )
      : num(n);
  return (
    <section className="box">
      <div className="head">
        <h2>
          {finance
            ? (operational ? 'Orders & receipts · ' : 'Revenue & matched receipts · ') + currency
            : 'Stock movement'}
        </h2>
        <select
          aria-label="Chart period"
          className="filter"
          value={series.length}
          onChange={(e) => setDays(+e.target.value)}
        >
          {[7, 14, 30].map((n) => (
            <option value={n} key={n}>
              {n} days
            </option>
          ))}
        </select>
      </div>
      <div className="legend">
        {names.map((n, i) => (
          <span key={n}>
            <i className="dot" style={{ background: i ? 'var(--other)' : 'var(--paint)' }} />
            {n}
          </span>
        ))}
      </div>
      {max === 0 && min === 0 ? (
        <p className="empty">No activity recorded for these dates.</p>
      ) : (
        <svg viewBox="0 0 670 205" className="chart" role="img" aria-label={names.join(' and ')}>
          {Array.from({ length: scale + 1 }, (_, j) => base + step * j).map((n) => (
            <g key={n}>
              <text className="axis" x={72} y={y(n) + 4} textAnchor="end">
                {fmt(n)}
              </text>
              <line
                x1={82}
                x2={655}
                y1={y(n)}
                y2={y(n)}
                stroke="var(--line)"
                strokeDasharray="4 4"
              />
            </g>
          ))}
          {series.map(
            (p, i) =>
              (series.length - 1 - i) % Math.ceil(series.length / 7) === 0 && (
                <text key={i} x={x(i)} y="191" textAnchor="middle" className="axis">
                  {p.date.slice(5)}
                </text>
              ),
          )}
          {(['first', 'second'] as const).map((key, j) => {
            const color = j ? 'var(--other)' : 'var(--paint)',
              w = Math.min(25, dx * 0.32);
            const path = series
              .map((p, i) => {
                if (!i) return 'M' + x(0) + ' ' + y(p[key]);
                const mid = (x(i - 1) + x(i)) / 2;
                return (
                  'C' +
                  mid +
                  ' ' +
                  y(series[i - 1]![key]) +
                  ' ' +
                  mid +
                  ' ' +
                  y(p[key]) +
                  ' ' +
                  x(i) +
                  ' ' +
                  y(p[key])
                );
              })
              .join(' ');
            return (
              <g key={key} fill={color}>
                {finance && series.length > 0 && (
                  <>
                    <defs>
                      <linearGradient id={gid + key} x1="0" y1="0" x2="0" y2="1">
                        <stop stopColor={color} stopOpacity=".2" />
                        <stop offset="1" stopColor={color} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path
                      d={
                        path +
                        ' L' +
                        x(series.length - 1) +
                        ' ' +
                        y(0) +
                        ' L' +
                        x(0) +
                        ' ' +
                        y(0) +
                        'Z'
                      }
                      fill={'url(#' + gid + key + ')'}
                    />
                    <path d={path} stroke={color} strokeWidth="3" fill="none" />
                  </>
                )}
                {series.map((p, i) => {
                  const title = (
                    <title>
                      {p.date} · {names[j]} · {finance ? num(p[key] / 100) : num(p[key])}
                    </title>
                  );
                  return finance ? (
                    <circle key={i} cx={x(i)} cy={y(p[key])} r="4" stroke="white">
                      {title}
                    </circle>
                  ) : (
                    <rect
                      key={i}
                      x={x(i) + (j ? 1 : -w - 1)}
                      y={y(p[key])}
                      rx="3"
                      width={w}
                      height={171 - y(p[key])}
                    >
                      {title}
                    </rect>
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
      <details>
        <summary>View daily figures</summary>
        {series.map((r) => (
          <p key={r.date} className="mono">
            {r.date} · {num(r.first / (finance ? 100 : 1))} / {num(r.second / (finance ? 100 : 1))}
          </p>
        ))}
      </details>
    </section>
  );
}
export function Health({ amounts, view }: { amounts: number[]; view: (i: number) => void }) {
  const total = amounts.reduce((s, n) => s + n, 0),
    names = ['Healthy', 'Low stock', 'Stockout'],
    colors = ['#009879', '#f4ae48', '#ea6266'];
  return (
    <section className="box">
      <div className="head">
        <h2>Stock health</h2>
        <button className="link" onClick={() => view(-1)}>
          Inventory ↗
        </button>
      </div>
      <div className="gauge">
        <svg viewBox="0 0 224 115">
          {(total ? amounts : [1]).map((n, i) => (
            <path
              key={i}
              d="M12 112 A100 100 0 0 1 212 112"
              pathLength="100"
              fill="none"
              strokeWidth="22"
              stroke={total ? colors[i] : 'var(--line)'}
              strokeDasharray={(100 * n) / (total || 1) + ' 101'}
              strokeDashoffset={
                (-100 * amounts.slice(0, i).reduce((s, v) => s + v, 0)) / (total || 1)
              }
            />
          ))}
        </svg>
        <div>
          <b className="number">{total ? ((100 * amounts[0]!) / total).toFixed(1) + '%' : '—'}</b>
          <small>{total ? 'Healthy balances' : 'Awaiting opening'}</small>
        </div>
      </div>
      <div className="health">
        {names.map((n, i) => (
          <button key={n} onClick={() => view(i)}>
            <span className="dotpair">
              <i className="dot" style={{ background: colors[i] }} />
              {n}
            </span>
            <b>{amounts[i]}</b>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Rack({ done, total }: { done: number; total: number }) {
  const slots = Math.min(24, total);
  return (
    <>
      <div className="count">
        <b>
          {done} / {total}
        </b>{' '}
        bins checked<span className="mono">{Math.round((done / total) * 100)}%</span>
      </div>
      <svg className="isomap" viewBox="0 -4 290 154" aria-hidden>
        {Array.from({ length: slots }, (_, j) => {
          const z = Math.floor(j / 6),
            k = j % 6,
            progress = Math.floor((done * slots) / total),
            c =
              j < progress
                ? ['#4bdeb6', '#239880', '#166753']
                : j === progress
                  ? ['#ffc36f', '#c68d41', '#8c5d2c']
                  : ['#455660', '#364751', '#26353e'];
          return (
            <g
              key={j}
              transform={`translate(${120 + (k - z) * 25},${10 + (k + z) * 12})`}
              stroke="#14212a"
              strokeLinejoin="round"
            >
              <path d="M-23 0 0 11 0 32 -23 21Z" fill={c[1]} />
              <path d="M23 0 0 11 0 32 23 21Z" fill={c[2]} />
              <path d="M-23 0 0 -11 23 0 0 11Z" fill={c[0]} />
              <path d="M-11 -5.5 12 5.5v6" fill="none" stroke="#13232b40" strokeWidth="3" />
            </g>
          );
        })}
      </svg>
      <div className="legend">
        {['Counted', 'Current', 'Pending'].map((v, i) => (
          <span key={i}>
            <i className="dot" style={{ background: ['#4bdeb6', '#ffc36f', '#657982'][i] }} />
            {v}
          </span>
        ))}
      </div>
    </>
  );
}
