import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
type Team = {
  team: string;
  members: string[];
  paper: string;
  copies: number;
  minutes: number;
  automatic: boolean;
  revision: number;
  gateway: boolean;
};
type Data = { teams: Team[]; crew: { id: string; name: string }[] };
export function ServiceTeams({ outlet }: { outlet: string }) {
  const path = '/api/v1/staff/outlets/' + outlet + '/departments';
  const [open, show] = useState(false);
  const q = useQuery({ queryKey: [path], queryFn: () => ownerApi<Data>(path), enabled: open });
  const [message, tell] = useState(''),
    [busy, wait] = useState(false);
  async function save(section: string, body: object) {
    wait(true);
    tell('');
    try {
      await ownerApi(path + '/' + section, { method: 'POST', body: JSON.stringify(body) });
      tell(
        section === 'settings'
          ? 'Department updated.'
          : 'Service added. Manage outlet prices in Product Catalogue.',
      );
      await q.refetch();
      return true;
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Could not save. Refresh and retry.');
      return false;
    } finally {
      wait(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.target === e.currentTarget) show(e.currentTarget.open);
      }}
    >
      <summary>Department printers and staff</summary>
      <p>
        Choose who handles each queue, the time before supervisor alerts and the paper for service
        tickets. Your settings apply to this outlet.
      </p>
      {q.isError && (
        <button className="policy-secondary" onClick={() => void q.refetch()}>
          Retry loading teams
        </button>
      )}
      {open && q.isPending && <p role="status">Loading team settings…</p>}
      {q.data?.teams.map((t) => (
        <details key={t.team}>
          <summary style={{ textTransform: 'capitalize' }}>
            {t.team} · {t.paper} · {t.minutes} min · {t.members.length || 'All eligible'} staff
          </summary>
          <form
            key={t.revision}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void save('settings', {
                revision: t.revision,
                team: t.team,
                paper: f.get('paper'),
                minutes: Number(f.get('minutes')),
                copies: Number(f.get('copies')),
                automatic: f.has('automatic'),
                members: f.getAll('member'),
              });
            }}
          >
            <div className="equipment-fields">
              <label>
                Ticket paper
                <select name="paper" defaultValue={t.paper}>
                  {['58mm', '76mm', '80mm', 'a4', 'a5', 'letter'].map((x) => (
                    <option key={x} value={x}>
                      {x.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Direct print copies
                <input
                  type="number"
                  name="copies"
                  min={1}
                  max={3}
                  required
                  defaultValue={t.copies}
                />
              </label>
              <label>
                Alert after (minutes)
                <input
                  type="number"
                  name="minutes"
                  required
                  min={1}
                  max={1440}
                  defaultValue={t.minutes}
                />
              </label>
            </div>
            <label>
              <input type="checkbox" name="automatic" defaultChecked={t.automatic} /> Allow
              automatic tickets on managed Android tills
            </label>
            <p>
              In Runner → Requests, select this department, calibrate the printer and enable silent
              printing. {t.gateway ? 'The gateway handles billable services.' : ''}
            </p>
            <fieldset>
              <legend>Assigned team</legend>
              <p>
                Leave all unchecked to allow every eligible operator. Supervisors keep oversight.
              </p>
              <div className="equipment-fields">
                {q.data?.crew.map((m) => (
                  <label key={m.id}>
                    <input
                      name="member"
                      type="checkbox"
                      value={m.id}
                      defaultChecked={t.members.includes(m.id)}
                    />{' '}
                    {m.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="policy-secondary" disabled={busy}>
              Save {t.team}
            </button>
          </form>
        </details>
      ))}
      {q.data && (
        <details>
          <summary>Add laundry or maintenance service</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const d = new FormData(form);
              if (
                await save('catalogue', {
                  name: d.get('name'),
                  sku: d.get('sku'),
                  price: Math.round(Number(d.get('price')) * 100),
                  type: d.get('type'),
                })
              )
                form.reset();
            }}
          >
            <div className="equipment-fields">
              <label>
                Department
                <select name="type">
                  <option value="laundry">Laundry</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </label>
              <label>
                Service name
                <input name="name" minLength={2} maxLength={70} required />
              </label>
              <label>
                Product code
                <input name="sku" required pattern="[-A-Z0-9]{3,45}" placeholder="LAUNDRY-01" />
              </label>
              <label>
                Unit price (0 for free)
                <input name="price" type="number" required min={0} max={1000000} step="0.01" />
              </label>
            </div>
            <button className="policy-secondary" disabled={busy}>
              Add to this outlet
            </button>
          </form>
        </details>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
