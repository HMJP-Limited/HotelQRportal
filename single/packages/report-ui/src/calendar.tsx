import { useState } from 'react';
type Row = Record<string, string>;
export function Calendar({ rows, today }: { rows: Row[]; today: string }) {
  const [period, set] = useState(today.slice(0, 7));
  const [outlet, select] = useState('');
  if (!rows.length) return null;
  const month = rows.filter((x) => x.day?.startsWith(period) && (!outlet || x.outlet === outlet));
  const first = new Date(period + '-01T00:00:00Z');
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <section className="pp-calendar">
      <div className="pp-actions">
        <input
          aria-label="Roster month"
          type="month"
          value={period}
          onChange={(e) => set(e.target.value || today.slice(0, 7))}
        />
        <select aria-label="Roster outlet" value={outlet} onChange={(e) => select(e.target.value)}>
          <option value="">All permitted outlets</option>
          {[...new Set(rows.map((r) => r.outlet))].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <button type="button" onClick={() => window.print()}>
          Print calendar
        </button>
      </div>
      <div className="pp-scroll">
        <div className="pp-month">
          {'Mon Tue Wed Thu Fri Sat Sun'.split(' ').map((s) => (
            <strong key={s}>{s}</strong>
          ))}
          {Array.from({ length: days }, (_, i) => (
            <div
              key={i}
              style={i === 0 ? { gridColumnStart: ((first.getUTCDay() + 6) % 7) + 1 } : {}}
            >
              <b>{i + 1}</b>
              {month
                .filter((d) => Number(d.day?.slice(-2)) === i + 1)
                .map((r, j) => (
                  <p key={j}>
                    {r.staff} · {r.outlet}
                    <br />
                    {r.start} – {r.end}
                  </p>
                ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
