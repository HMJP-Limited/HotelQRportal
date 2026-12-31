import { RoomMigration } from './room-migration';
import { useEffect, useState } from 'react';
import { ownerApi } from '../api.js';
import './booking-inventory.css';

type Room = {
  id: string;
  number: string;
  floor: string | null;
  wing: string | null;
  section: string | null;
  legacy: string | null;
  category: string | null;
  capacity: number | null;
  version: number;
  verified: boolean;
  active: boolean;
  retired: boolean;
  occupied: boolean;
  departure: string | null;
  cleaning: string;
  maintenance: boolean;
  today: string;
  promised: boolean;
  restricted: boolean;
  rate: boolean;
  from: string | null;
  until: string | null;
  buffer: number;
  checkin: string;
  checkout: string;
  turnover: number;
  expected: string | null;
  overdue: boolean;
  horizon: number;
};
type Register = {
  access: { edit: boolean; verify: boolean; activate: boolean; block: boolean };
  rooms: Room[];
  categories: {
    code: string;
    label: string;
    capacity: number;
    adults: number;
    children: number;
    beds: number;
    amenities: string;
  }[];
  restrictions: { id: string; room: string; starts: string; ends: string | null; reason: string }[];
  history: {
    createdAt: string;
    actorId: string;
    targetId: string;
    action: string;
    reason: string;
  }[];
};
type Preview = {
  token: string;
  preview: {
    line: number;
    number: string;
    previous?: string;
    action: string;
    error: string | null;
  }[];
};
const header = 'legacy,number,floor,wing,section,category,capacity';
function parseRows(csv: string) {
  const [first, ...lines] = csv.trim().split(/\r?\n/);
  if (first !== header || !lines.length || lines.length > 200)
    throw Error('Use the template header and 1 to 200 rows.');
  return lines.map((line, i) => {
    const fields = (line + ',').match(/(?:"(?:[^"]|"")*"|[^",]*),/g);
    if (fields?.length !== 7 || fields.join('') !== line + ',')
      throw Error('Check columns and quotes on row ' + (i + 1));
    const [legacy, number, floor, wing, section, category, capacity] = fields.map((f) =>
      f.slice(0, -1).replace(/^"|"$/g, '').replace(/""/g, '"'),
    );
    return { legacy, number, floor, wing, section, category, capacity: Number(capacity) };
  });
}
function status(r: Room) {
  if (!r.legacy) return 'Unmapped';
  if (r.retired) return 'Retired';
  if (!r.verified) return 'Unverified';
  if (!r.rate) return 'Needs rate';
  if (!r.active) return 'Awaiting approval';
  if (r.maintenance || r.restricted) return 'Blocked';
  if (r.occupied && (!r.departure || r.overdue || r.departure < r.today)) return 'Quarantined';
  if (r.until && r.until <= r.today) return 'Sale ended';
  if (r.from && r.from > r.today) return 'Scheduled';
  return 'Active';
}
export function BookingInventory({ property, page }: { property: string; page: string }) {
  const path = '/api/v1/admin/booking-inventory/' + property;
  const [data, set] = useState<Register>(),
    [message, notify] = useState(''),
    [busy, wait] = useState(false);
  const [reason, note] = useState(''),
    [csv, write] = useState(header + '\n'),
    [preview, review] = useState<Preview>();
  const [floor, level] = useState(''),
    [category, filter] = useState(''),
    [ids, pick] = useState<string[]>([]);
  const [start, begin] = useState(''),
    [end, finish] = useState(''),
    [buffer, gap] = useState('0'),
    [horizon, range] = useState('365'),
    [checkin, arrivalTime] = useState(''),
    [checkout, departureTime] = useState(''),
    [turnover, turn] = useState('');
  useEffect(() => {
    let live = true;
    ownerApi<Register>(path)
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) notify(String(e));
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!data) return <p role="status">{message || 'Loading room register…'}</p>;
  const { access, rooms, categories, history, restrictions } = data;
  const visible = rooms.filter(
    (r) => (!floor || r.floor === floor) && (!category || category === r.category),
  );
  const readiness = visible
    .filter((r) => !r.retired)
    .map((r) => {
      const category = categories.find((g) => g.code === r.category);
      const gaps = [
        !r.legacy && 'Map room identity',
        !category && 'Choose category',
        category && (!r.capacity || r.capacity > category.capacity) && 'Check guest limit',
        category && !category.amenities?.trim() && 'Confirm amenities',
        !r.verified && 'Independent verification',
        !r.rate && 'Set rate',
        !r.active && 'Activation approval',
        (r.restricted || r.maintenance) && 'Review restrictions',
        r.overdue && 'Review departure',
      ].filter(Boolean);
      return {
        number: r.number,
        category: r.category || '—',
        state: status(r),
        gaps: gaps.join(' · '),
      };
    });
  const chosen = visible.filter((r) => ids.includes(r.id));
  const availability = page === 'availability',
    types = page === 'categories';
  const invalid = busy || reason.trim().length < 5;
  async function submit(action: string, fields: object = {}, targets = chosen) {
    wait(true);
    notify('');
    try {
      if (action === 'preview') {
        review(undefined);
        review(
          await ownerApi<Preview>(path, {
            method: 'POST',
            body: JSON.stringify({ action, rows: parseRows(csv) }),
          }),
        );
        return;
      }
      if (action !== 'refresh') {
        const selection = targets.map(({ id, version }) => ({ id, version }));
        const batch = !['category', 'import'].includes(action);
        if (
          batch &&
          !window.confirm(
            action.toUpperCase() + ' · ' + targets.map((r) => r.number).join(', ') + '\n' + reason,
          )
        )
          return;
        const result = await ownerApi<{ count: number }>(path, {
          method: 'POST',
          body: JSON.stringify({ action, reason, ...(batch ? { selection } : {}), ...fields }),
        });
        notify(result.count + ' record(s) updated.');
        note('');
      }
      pick([]);
      review(undefined);
      set(await ownerApi<Register>(path));
    } catch (e) {
      notify(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="booking-register">
      <header>
        <strong>
          {rooms.filter((r) => r.active).length} approved of {rooms.length} rooms
        </strong>
        <button disabled={busy} onClick={() => submit('refresh')}>
          Refresh
        </button>
      </header>
      <p role="status">{message}</p>
      <fieldset disabled={busy}>
        <label>
          Reason or evidence reference
          <input
            value={reason}
            onChange={(e) => note(e.target.value)}
            minLength={5}
            maxLength={300}
            placeholder="Required for changes · at least 5 characters"
          />
        </label>
        {types ? (
          <>
            {access.edit && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void submit('category', {
                    code: f.get('code'),
                    label: f.get('label'),
                    capacity: Number(f.get('capacity')),
                    adults: Number(f.get('adults')),
                    children: Number(f.get('children')),
                    beds: Number(f.get('beds')),
                    amenities: f.get('amenities'),
                  });
                }}
              >
                <h3>Define a category</h3>
                <p>
                  Use a new code to revise an assigned category. Extra beds stay within the total
                  guest limit.
                </p>
                <div>
                  <label>
                    Code
                    <input name="code" required />
                  </label>
                  <label>
                    Label
                    <input name="label" required />
                  </label>
                  {['capacity', 'adults', 'children', 'beds'].map((n, i) => (
                    <label key={n}>
                      {['Total guests', 'Adults', 'Children', 'Extra beds'][i]}
                      <input
                        type="number"
                        name={n}
                        min={i < 2 ? 1 : 0}
                        max={100}
                        defaultValue={i < 2 ? 2 : 0}
                        required
                      />
                    </label>
                  ))}
                  <label>
                    Amenities and accessibility
                    <input name="amenities" maxLength={300} />
                  </label>
                  <button disabled={invalid}>Save category</button>
                </div>
              </form>
            )}
            {categories.map((c) => (
              <p key={c.code}>
                <strong>
                  {c.code} · {c.label}
                </strong>{' '}
                · {c.capacity} total · {c.adults} adults · {c.children} children · {c.beds} extra
                beds · {c.amenities}
              </p>
            ))}
          </>
        ) : (
          <>
            <details>
              <summary>
                Inventory readiness · {readiness.filter((x) => !x.gaps).length} of{' '}
                {readiness.length} without setup flags
              </summary>
              <p>
                Uses the selected floor and category. Check the rate plan, signed corporate terms
                and booking dates before quoting. Setup checks do not reserve rooms.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Follow-up</th>
                  </tr>
                </thead>
                <tbody>
                  {readiness.map((r, i) => (
                    <tr key={i}>
                      <td>{r.number}</td>
                      <td>{r.category}</td>
                      <td>{r.state}</td>
                      <td>{r.gaps || 'Check dates'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            {!availability && access.edit && (
              <details>
                <summary>Enter rooms or import a CSV</summary>
                <RoomMigration
                  key={property}
                  rooms={rooms}
                  groups={categories}
                  stage={(lines) => {
                    review(undefined);
                    write(header + '\n' + lines);
                    notify('Review the proposed rows and run Preview before importing.');
                  }}
                />
                <p>
                  Keep numbers as text. Match an existing room by number on first import. Reuse the
                  legacy ID for changes. Changes reset verification and approval.
                </p>
                <a
                  download="rooms.csv"
                  href={'data:text/csv;charset=utf-8,' + encodeURIComponent(header + '\r\n')}
                >
                  Download template
                </a>
                <input
                  type="file"
                  accept=".csv"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      review(undefined);
                      write(await file.text());
                    }
                  }}
                />
                <textarea
                  aria-label="Room rows"
                  rows={5}
                  value={csv}
                  onChange={(e) => {
                    write(e.target.value);
                    review(undefined);
                  }}
                />
                <button onClick={() => submit('preview')}>Preview rows</button>
                {preview && (
                  <>
                    {preview.preview.map((r) => (
                      <p key={r.line}>
                        {r.line} · {r.previous && r.previous + ' → '}
                        {r.number} · {r.error || r.action}
                      </p>
                    ))}
                    <button
                      disabled={invalid || preview.preview.some((r) => r.error)}
                      onClick={() =>
                        submit('import', { token: preview.token, rows: parseRows(csv) })
                      }
                    >
                      Apply reviewed rows
                    </button>
                  </>
                )}
              </details>
            )}
            <div>
              <label>
                Floor
                <select
                  value={floor}
                  onChange={(e) => {
                    level(e.target.value);
                    pick([]);
                  }}
                >
                  <option value="">All floors</option>
                  {[...new Set(rooms.map((r) => r.floor))].map(
                    (f) => f && <option key={f}>{f}</option>,
                  )}
                </select>
              </label>
              <label>
                Category
                <select
                  value={category}
                  onChange={(e) => {
                    filter(e.target.value);
                    pick([]);
                  }}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.code}>{c.code}</option>
                  ))}
                </select>
              </label>
              <button
                disabled={visible.length > 200}
                onClick={() => pick(visible.map((r) => r.id))}
              >
                Select visible ({visible.length})
              </button>
              <button onClick={() => pick([])}>Clear selection</button>
            </div>
            <p>
              Approval enables date searches. Arrival still requires vacancy and an independent
              inspection. Unknown departures remain quarantined.
            </p>
            <div className="room-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      'Room',
                      'Classification',
                      'Sale',
                      'Occupancy',
                      'Cleaning',
                      'Maintenance',
                      'Sale dates · horizon · buffer · arrival → departure · turnover',
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            checked={ids.includes(r.id)}
                            onChange={(e) =>
                              pick(
                                e.target.checked ? [...ids, r.id] : ids.filter((id) => id !== r.id),
                              )
                            }
                          />
                          {r.number} · v{r.version}
                        </label>
                        {[r.legacy, r.floor, r.wing, r.section].filter(Boolean).join(' · ')}
                      </td>
                      <td>
                        {r.category} {r.capacity && '× ' + r.capacity}
                      </td>
                      <td>
                        {status(r)}
                        {r.promised && ' · Reserved'}
                      </td>
                      <td>
                        {r.occupied ? 'Due ' + (r.expected || r.departure || 'unknown') : 'Vacant'}
                      </td>
                      <td>{r.cleaning}</td>
                      <td>
                        {r.maintenance
                          ? 'Maintenance'
                          : r.restricted
                            ? 'Inspection required'
                            : restrictions.some((m) => m.room === r.id)
                              ? 'Scheduled'
                              : 'Clear'}
                      </td>
                      <td>
                        {r.legacy &&
                          [
                            r.from || 'Open',
                            r.until || 'Open',
                            r.horizon,
                            r.buffer,
                            r.checkin + ' → ' + r.checkout,
                            r.turnover + ' min',
                          ].join(' · ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>{chosen.length} selected</h3>
            <fieldset disabled={invalid || !chosen.length || chosen.length > 200}>
              {!availability ? (
                <div>
                  {access.verify && (
                    <button onClick={() => submit('verify')}>Verify physical records</button>
                  )}
                  {access.activate && (
                    <>
                      <button onClick={() => submit('activate')}>Approve activation</button>
                      <button onClick={() => submit('retire')}>Retire</button>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <p>
                    End dates are exclusive. A blank end leaves maintenance open until cleared.
                    Changing sale rules requires fresh approval.
                  </p>
                  <div>
                    <label>
                      Start
                      <input type="date" value={start} onChange={(e) => begin(e.target.value)} />
                    </label>
                    <label>
                      End
                      <input type="date" value={end} onChange={(e) => finish(e.target.value)} />
                    </label>
                    {access.block && (
                      <button
                        disabled={!start}
                        onClick={() => submit('block', { starts: start, ends: end || null })}
                      >
                        Block for maintenance
                      </button>
                    )}
                  </div>
                  {access.edit && (
                    <div>
                      <label>
                        Booking horizon in days
                        <input
                          type="number"
                          min={1}
                          max={36500}
                          value={horizon}
                          onChange={(e) => range(e.target.value)}
                        />
                      </label>
                      <label>
                        Turnaround nights
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={buffer}
                          onChange={(e) => gap(e.target.value)}
                        />
                      </label>
                      <label>
                        Local arrival time
                        <input
                          type="time"
                          value={checkin}
                          onChange={(e) => arrivalTime(e.target.value)}
                        />
                      </label>
                      <label>
                        Local departure time
                        <input
                          type="time"
                          value={checkout}
                          onChange={(e) => departureTime(e.target.value)}
                        />
                      </label>
                      <label>
                        Additional turnover minutes
                        <input
                          type="number"
                          min={0}
                          max={1440}
                          value={turnover}
                          onChange={(e) => turn(e.target.value)}
                        />
                      </label>
                      <p>
                        Leave time fields blank to preserve existing times. Turnover minutes are
                        added to turnaround nights. Changes require reactivation.
                      </p>
                      <button
                        onClick={() =>
                          submit('window', {
                            checkin: checkin || undefined,
                            checkout: checkout || undefined,
                            turnover: turnover === '' ? undefined : Number(turnover),
                            from: start || null,
                            until: end || null,
                            buffer: Number(buffer),
                            horizon: Number(horizon),
                          })
                        }
                      >
                        Apply sale rules
                      </button>
                    </div>
                  )}
                </>
              )}
            </fieldset>
            {availability &&
              restrictions.map((m) => {
                const r = rooms.find((r) => r.id === m.room);
                return (
                  r && (
                    <p key={m.id}>
                      Room {r.number} · {m.starts} – {m.ends || 'open'} · {m.reason}{' '}
                      {access.block && (
                        <button
                          disabled={invalid}
                          onClick={() => submit('clear', { restriction: m.id }, [r])}
                        >
                          Clear restriction
                        </button>
                      )}
                    </p>
                  )
                );
              })}
          </>
        )}
      </fieldset>
      <details>
        <summary>Recent changes</summary>
        {history.map((h, i) => (
          <p key={i}>
            {h.createdAt} · {h.action} ·{' '}
            {rooms.find((r) => r.id === h.targetId)?.number || h.targetId} · {h.reason} ·{' '}
            {h.actorId}
          </p>
        ))}
      </details>
    </section>
  );
}
