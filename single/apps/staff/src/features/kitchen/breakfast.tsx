import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { save, endpoint } from './centre.js';
type Food = { id: string; detail: { note: string; value: number }; name: string; created: string };
export function Breakfast({ site }: { site: string }) {
  const [day, setDay] = useState(''),
    [name, setName] = useState(''),
    [amount, setAmount] = useState(''),
    [editing, edit] = useState(''),
    [busy, setBusy] = useState(false),
    [message, say] = useState('');
  const q = useQuery({
    queryKey: ['kds-food', site, currentUser()?.id, day],
    queryFn: () =>
      api<{ today: string; zone: string; food: Food[]; rights: Record<string, boolean> }>(
        endpoint(site) + '?view=breakfast' + (day ? '&from=' + day : ''),
      ),
    refetchInterval: 20000,
    retry: false,
  });
  const d = q.data;
  if (!d) return <div className="ko">{q.error?.message || 'Loading breakfast…'}</div>;
  const date = day || d.today;
  const can = (d.rights.claim || d.rights.production || d.rights.manager) && date >= d.today;
  function reset() {
    edit('');
    setName('');
    setAmount('');
  }
  return (
    <section className="ko">
      <header className="ko-line">
        <h2>Breakfast availability</h2>
        <input
          aria-label="Breakfast service day"
          type="date"
          disabled={busy}
          value={date}
          onChange={(e) => {
            reset();
            say('');
            setDay(e.target.value);
          }}
        />
      </header>
      <p>
        Set the portions available for service. Updates replace the quantity. A zero marks a dish as
        sold out. This does not post stock movements or guest charges.
      </p>
      {can && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            say('');
            try {
              await save(site, {
                action: 'breakfast',
                subject: editing || 'new',
                scope: { view: 'breakfast', from: date },
                note: name,
                value: Number(amount),
              });
              reset();
              say('Availability saved.');
            } catch (err) {
              say(err instanceof Error ? err.message : 'Check availability before retrying.');
            } finally {
              await q.refetch();
              setBusy(false);
            }
          }}
        >
          <input
            required
            minLength={2}
            maxLength={100}
            disabled={busy || !!editing}
            placeholder="Breakfast dish"
            aria-label="Breakfast dish"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            required
            type="number"
            min={0}
            max={100000}
            disabled={busy}
            placeholder="Portions"
            aria-label="Portions available"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button disabled={busy}>{editing ? 'Update portions' : 'Add dish'}</button>
          {editing && (
            <button type="button" onClick={reset}>
              Cancel
            </button>
          )}
        </form>
      )}
      <p role="status">{message}</p>
      <h3>
        {d.food.length} dishes · {d.food.reduce((n, r) => n + r.detail.value, 0)} portions available
      </h3>
      <div className="ko-grid">
        <table>
          <thead>
            <tr>
              <th>Dish</th>
              <th>Available</th>
              <th>Updated by</th>
              <th>Time</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {d.food.map((row) => (
              <tr key={row.id}>
                <td>{row.detail.note}</td>
                <td>{row.detail.value || 'Sold out'}</td>
                <td>{row.name}</td>
                <td>{new Date(row.created).toLocaleString('en-GB', { timeZone: d.zone })}</td>
                <td>
                  {can && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        edit(row.id);
                        setName(row.detail.note);
                        setAmount(String(row.detail.value));
                        say('');
                      }}
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
