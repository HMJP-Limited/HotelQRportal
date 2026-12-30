import { useState } from 'react';
type Row = Record<string, string>;
export function Calendar({
  rows,
  today,
  swap,
}: {
  swap?: (a: string, b: string, reference: string) => Promise<void>;
  rows: Row[];
  today: string;
}) {
  const [period, set] = useState(today.slice(0, 7));
  const [outlet, select] = useState('');
  const [source, selectSource] = useState<Row>(),
    [pair, selectPair] = useState<Row[]>(),
    [note, message] = useState(''),
    [waiting, wait] = useState(false);
  function pick(row: Row) {
    if (!source || source.reference === row.reference) {
      selectSource(row);
      return;
    }
    selectPair([source, row]);
    selectSource(undefined);
    message('');
  }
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
      {swap && (
        <>
          <p>
            Drag a future duty onto another duty or select two shifts to propose an exchange.{' '}
            {source && 'Selected ' + source.reference}
          </p>
          {pair && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                wait(true);
                try {
                  await swap(
                    pair[0]!.reference!,
                    pair[1]!.reference!,
                    String(new FormData(e.currentTarget).get('ref')),
                  );
                  message('Submitted for independent approval');
                  selectPair(undefined);
                } catch (err) {
                  message((err as Error).message);
                } finally {
                  wait(false);
                }
              }}
            >
              <strong>{pair.map((x) => x.day + ' ' + x.staff + ' ' + x.start).join(' ↔ ')}</strong>
              <input
                name="ref"
                required
                placeholder="Both employees’ consent reference"
                aria-label="Consent reference"
              />
              <button disabled={waiting}>Propose exchange</button>
              <button disabled={waiting} type="button" onClick={() => selectPair(undefined)}>
                Cancel
              </button>
            </form>
          )}
          <output>{note}</output>
        </>
      )}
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
                  <p
                    key={j}
                    draggable={!!swap}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', r.reference!);
                      selectSource(r);
                    }}
                    onDragOver={(e) => {
                      if (swap) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (swap && source) {
                        e.preventDefault();
                        pick(r);
                      }
                    }}
                  >
                    {swap && r.day! >= today && (
                      <button
                        type="button"
                        aria-pressed={source?.reference === r.reference}
                        onClick={() => pick(r)}
                      >
                        Swap
                      </button>
                    )}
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
