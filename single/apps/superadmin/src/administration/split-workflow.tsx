import { useState } from 'react';
import './split-workflow.css';
type OutletRule = {
  outlet: string;
  strategy: string;
  designated?: string;
  food: string[];
  drinks: string[];
  terminal?: string;
};
export type Workflow = {
  outlets: OutletRule[];
  thresholds: number[];
  reminders: boolean;
  service: string;
};
export type RoutingOptions = {
  workflow: Workflow;
  stations: { id: string; name: string; printer: string; outlet: string | null }[];
  teams: Record<string, { id: string; name: string }[]>;
  outlets: { id: string; name: string; open: boolean }[];
};
const modes = [
  [
    'hybrid',
    'Hybrid',
    'Designated staff first, then the sole active salesperson, then eligible ticket acceptance.',
  ],
  ['accept', 'First acceptance', 'An eligible staff member takes credit on acceptance.'],
  [
    'designated',
    'Designated staff',
    'Assign when the selected person is on shift. Otherwise leave unassigned.',
  ],
  ['rotation', 'Round robin', 'Rotate through eligible staff on active work shifts.'],
  [
    'workload',
    'Least workload',
    'Choose the person with the fewest outstanding preparation tickets.',
  ],
  ['manual', 'Manual', 'Leave incoming portions for supervisor assignment.'],
] as const;
export function WorkflowEditor({
  data,
  change,
}: {
  data: RoutingOptions;
  change: (w: Workflow) => void;
}) {
  const { workflow: w, teams, stations, outlets } = data;
  const [selected, select] = useState('');
  const id = selected || outlets[0]?.id || '';
  const team = teams[id] ?? [];
  const r = w.outlets.find((v) => v.outlet === id) ?? {
    outlet: id,
    strategy: 'hybrid',
    food: [],
    drinks: [],
  };
  function update(p: Partial<OutletRule>) {
    change({ ...w, outlets: [...w.outlets.filter((v) => v.outlet !== id), { ...r, ...p }] });
  }
  return (
    <article className="split-config">
      <h2>Receiving outlets</h2>
      <p>
        Choose how each outlet assigns incoming sales. Staff work shifts determine who is available.
        A cashier till can stay closed.
      </p>
      <div className="sc-grid">
        <label>
          Receiving outlet
          <select value={id} onChange={(e) => select(e.target.value)}>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assignment strategy
          <select value={r.strategy} onChange={(e) => update({ strategy: e.target.value })}>
            {modes.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </label>
        {['hybrid', 'designated'].includes(r.strategy) && (
          <label>
            Designated staff
            <select
              value={r.designated ?? ''}
              required={r.strategy === 'designated'}
              onChange={(e) => update({ designated: e.target.value || undefined })}
            >
              <option value="">No preference</option>
              {team.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Automatic ticket terminal
          <select
            value={r.terminal ?? ''}
            onChange={(e) => update({ terminal: e.target.value || undefined })}
          >
            <option value="">Choose per session</option>
            {stations.map((s) => (
              <option
                key={s.id}
                value={s.id}
                disabled={
                  !!(s.outlet && s.outlet !== id) ||
                  s.printer.toLowerCase() !== 'xprinter xp-80' ||
                  w.outlets.some((o) => o.terminal === s.id && o.outlet !== id)
                }
              >
                {s.name} · {s.printer}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="sc-callout">
        {modes.find(([v]) => v === r.strategy)?.[2]} The route and kitchen or bar printing switches
        must also be on. Printer changes are managed under POS Terminals.
      </p>
      <details>
        <summary>
          Additional preparation access · {new Set([...r.food, ...r.drinks]).size} selected
        </summary>
        <p>
          Grant active sales staff permission to accept, prepare, mark ready and print at this
          outlet. Existing role permissions still apply. Payment privileges are unchanged.
        </p>
        {team.map((u) => (
          <div key={u.id} className="sc-person">
            <strong>{u.name}</strong>
            {(['food', 'drinks'] as const).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  aria-label={u.name + ' · ' + k}
                  checked={r[k].includes(u.id)}
                  onChange={(e) =>
                    update({
                      [k]: e.target.checked ? [...r[k], u.id] : r[k].filter((v) => v !== u.id),
                    })
                  }
                />
                {k === 'food' ? 'Food' : 'Drinks'}
              </label>
            ))}
          </div>
        ))}
        {!team.length && <p>No eligible sales staff at this outlet.</p>}
      </details>
      <h2>Hotel-wide rules</h2>
      <label>
        Service charge on new splits
        <select value={w.service} onChange={(e) => change({ ...w, service: e.target.value })}>
          <option value="first">Food first, otherwise drinks</option>
          <option value="proportional">Proportional to item value</option>
          <option value="source">Ordering outlet</option>
        </select>
      </label>
      <label className="sc-toggle">
        <input
          type="checkbox"
          checked={w.reminders}
          onChange={(e) => change({ ...w, reminders: e.target.checked })}
        />{' '}
        Escalate waiting tickets in the staff workspace
      </label>
      {w.reminders && (
        <>
          <p>
            Minutes since arrival, in increasing order. The receiving outlet gets the first alert
            immediately.
          </p>
          <div className="sc-grid">
            {['Repeat alert', 'Supervisor', 'Manager', 'Management dashboard'].map((name, i) => (
              <label key={name}>
                {name}
                <input
                  required
                  type="number"
                  min={(w.thresholds[i - 1] ?? 0) + 1}
                  max="1440"
                  value={w.thresholds[i] || ''}
                  onChange={(e) =>
                    change({
                      ...w,
                      thresholds: w.thresholds.map((m, j) =>
                        j === i ? Number(e.target.value) : m,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
    </article>
  );
}
