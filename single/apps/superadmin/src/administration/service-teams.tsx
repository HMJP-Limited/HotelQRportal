import { PrintRegister } from '../../../staff/src/features/runner/print-register.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
type Team = {
  team: string;
  approval: boolean;
  exclusive: string[];
  members: string[];
  paper: string;
  copies: number;
  minutes: number;
  retentionDays?: number;
  repeatMinutes?: number;
  automatic: boolean;
  revision: number;
  gateway: boolean;
};
type Data = {
  teams: Team[];
  crew: { id: string; name: string; roleAssignments: { role: string }[] }[];
};
export function ServiceTeams({ outlet }: { outlet: string }) {
  const path = '/api/v1/staff/outlets/' + outlet + '/departments';
  const [open, show] = useState(false);
  const q = useQuery({ queryKey: [path], queryFn: () => ownerApi<Data>(path), enabled: open });
  type Board = {
    fleet: { team: string; station: string; checked: string; state: string }[];
    revenue: {
      team: string;
      ordered: string;
      covered: string;
      currency: string;
      unresolved: number;
    }[];
  };
  const board = useQuery({
    queryKey: [path, 'dashboard'],
    queryFn: () => ownerApi<Board>(path + '/dashboard?days=7'),
    enabled: open && !!q.data,
    refetchInterval: 60000,
  });
  const crew = (team: string) =>
    q.data?.crew.filter(
      (m) => team === 'cashier' || m.roleAssignments.some((x) => x.role !== 'cashier'),
    );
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
      {board.isError && <p role="alert">Could not load service totals or printer health.</p>}
      {open && q.data && <PrintRegister key={path} api={ownerApi} path={path} lead />}
      {board.data && (
        <details>
          <summary>Printer health and paid services · 7 days</summary>
          <p>
            Active Android stations report every minute. Check stale stations after three minutes
            without contact.
          </p>
          {board.data.fleet.map((f) => (
            <p key={f.team + ':' + f.station}>
              <strong>
                {f.team} · {f.station}
              </strong>{' '}
              · {f.state} · {new Date(f.checked).toLocaleString()}
            </p>
          ))}
          {!board.data.fleet.length && <p>No stations reported.</p>}
          <p>
            Ordered and covered service lines exclude taxes and charges. Only fully settled orders
            count as covered.
          </p>
          {board.data.revenue.map((r) => (
            <p key={r.team + r.currency}>
              <strong>
                {r.team} · {r.currency}
              </strong>{' '}
              · Ordered {(Number(r.ordered) / 100).toFixed(2)} · Covered{' '}
              {(Number(r.covered) / 100).toFixed(2)} · {r.unresolved} unresolved lines
            </p>
          ))}
          {!board.data.revenue.length && <p>No paid service lines.</p>}
        </details>
      )}
      {q.data && (
        <details>
          <summary>Add a service department</summary>
          <p>
            Select at least one operator. Supervisors can route open, unprinted complimentary
            requests here.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                d = new FormData(form);
              if (
                await save('settings', {
                  team: 'custom-' + String(d.get('slug')),
                  minutes: 15,
                  copies: 1,
                  paper: '80mm',
                  automatic: false,
                  revision: 0,
                  members: [d.get('operator')],
                })
              )
                form.reset();
            }}
          >
            <div className="equipment-fields">
              <label>
                Department code
                <input
                  required
                  name="slug"
                  pattern="[a-z][a-z0-9\-]{1,28}"
                  placeholder="pool-service"
                  title="2 to 29 lowercase letters, digits or hyphens, starting with a letter"
                />
              </label>
              <label>
                First operator
                <select name="operator" required>
                  <option value="">Select staff</option>
                  {crew('custom')?.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button className="policy-secondary" disabled={busy}>
              Create department
            </button>
          </form>
        </details>
      )}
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
                approval: f.has('approval'),
                retentionDays: Number(f.get('retentionDays')),
                repeatMinutes: Number(f.get('repeatMinutes')),
                exclusive: f.getAll('exclusive'),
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
            <label>
              Repeat overdue alerts (minutes)
              <input
                name="repeatMinutes"
                type="number"
                min="2"
                max="120"
                required
                defaultValue={t.repeatMinutes ?? 15}
              />
            </label>
            <label>
              Keep evidence photos (days)
              <input
                name="retentionDays"
                type="number"
                min="1"
                max="30"
                required
                defaultValue={t.retentionDays ?? 7}
              />
              Shortening this period permanently removes older photos during cleanup.
            </label>
            <label>
              <input type="checkbox" name="approval" defaultChecked={t.approval} /> Require another
              supervisor to approve completion
            </label>
            <fieldset>
              <legend>Assigned team</legend>
              <p>
                Standard departments with no members allow all eligible operators. Custom
                departments require a member. Select both boxes to restrict an operator to their
                marked service queues. Supervisors keep oversight. Other permissions stay unchanged.
              </p>
              <div className="equipment-fields">
                {crew(t.team)?.map((m) => (
                  <div key={m.id}>
                    <label>
                      <input
                        name="member"
                        type="checkbox"
                        value={m.id}
                        defaultChecked={t.members.includes(m.id)}
                      />{' '}
                      {m.name}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        name="exclusive"
                        value={m.id}
                        defaultChecked={t.exclusive.includes(m.id)}
                      />{' '}
                      Limit {m.name} to marked queues
                    </label>
                  </div>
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
