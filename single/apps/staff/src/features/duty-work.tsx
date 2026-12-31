import { useState } from 'react';
import { ArrowUpRight, ClipboardCheck, AlertTriangle } from 'lucide-react';
type Entry = {
  area: string;
  ref: string;
  site: string;
  detail: string;
  action: string;
  urgent?: boolean;
  at?: string;
  owner?: string;
};
export type Duty = {
  keeper: boolean;
  supervisor: boolean;
  blind: boolean;
  areas: string[];
  rows: Entry[];
  scores: { label: string; pass: number; total: number; goal: number }[];
};
export function DutyWork({
  data,
  search,
  property,
  time,
  assign,
  inspect,
  report,
}: {
  data: Duty;
  search: string;
  property: string;
  time: (x: string) => string;
  inspect?: (n: string) => void;
  report?: (n: string) => void;
  assign?: (r: Entry) => void;
}) {
  const [section, set] = useState('All'),
    [place, choose] = useState('');
  const { rows, areas, scores } = data;
  const locations = Array.from(new Set(rows.map((r) => r.site))).sort();
  const selected = rows.filter(
    (r) =>
      (!place || r.site === place) &&
      [r.ref, r.area, r.site, r.detail, r.action, r.owner]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const filters = ['All', 'Priority', ...areas];
  const subset = (key: string) =>
    selected.filter((r) => key === 'All' || (key === 'Priority' ? r.urgent : r.area === key));
  const list = subset(section).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
  const href = (path: string) => path + '?propertyId=' + property;
  return (
    <section className="duty">
      <div className="duty-top">
        <div>
          <small>{data.keeper ? 'INVENTORY' : 'SHIFT OPERATIONS'} · LIVE WORKLIST</small>
          <h2>{rows.filter((r) => r.urgent).length} priority items</h2>
          <span>
            Open work carries over. Scores cover the selected period across your authorised
            locations.
          </span>
        </div>
        <div className="ho-actions">
          {data.keeper && (
            <a href={href('/stores')}>
              Storekeeping <ArrowUpRight size={15} />
            </a>
          )}
          {data.supervisor && (
            <a href={href('/staff-shifts')}>
              Staff shifts <ArrowUpRight size={15} />
            </a>
          )}
          {(data.keeper || data.supervisor) && !data.blind && (
            <a href={href('/duty-stock')}>
              Shift stock <ArrowUpRight size={15} />
            </a>
          )}
          <a href={href('/shift-handover')}>
            Handover <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
      {data.blind && <p>Blind count mode · Use Storekeeping to submit physical quantities.</p>}
      <div className="duty-score">
        {scores.map((s) => (
          <div key={s.label}>
            <small>{s.label}</small>
            <strong>{s.total ? Math.round((s.pass / s.total) * 100) + '%' : 'No activity'}</strong>
            <span>
              {s.pass} / {s.total} · Goal {s.goal}%
            </span>
          </div>
        ))}
      </div>
      <div className="duty-filter">
        {filters.map((k) => (
          <button key={k} aria-pressed={k === section} onClick={() => set(k)}>
            {k} <b>{subset(k).length}</b>
          </button>
        ))}
        <select aria-label="Work location" value={place} onChange={(e) => choose(e.target.value)}>
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>
      <div className="duty-grid">
        <table>
          <thead>
            <tr>
              <th>Work area / reference</th>
              <th>Location / contact</th>
              <th>Evidence</th>
              <th>Next action</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={i}>
                <td data-label="Work area / reference">
                  <small>
                    {r.urgent && <AlertTriangle size={14} />} {r.area}
                  </small>
                  <strong>{r.ref}</strong>
                </td>
                <td data-label="Location / contact">
                  {r.site}
                  <small>{r.owner || '—'}</small>
                </td>
                <td data-label="Evidence">
                  {r.detail.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (v) => time(v))}
                  {r.at && (
                    <small>
                      {r.area === 'Coverage' ? 'Ends ' : ''}
                      {time(r.at)}
                    </small>
                  )}
                </td>
                <td data-label="Next action">
                  <span className={r.urgent ? 'due' : ''}>{r.action}</span>
                  {inspect && ['Preparation', 'Settlement'].includes(r.area) && (
                    <button onClick={() => inspect(r.ref)}>Inspect split</button>
                  )}
                  {report && ['Preparation', 'Settlement'].includes(r.area) && (
                    <button onClick={() => report(r.ref)}>Report issue</button>
                  )}
                  {assign && (
                    <button onClick={() => assign(r)}>
                      <ClipboardCheck size={14} /> Assign
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && (
          <p>
            {areas.length
              ? 'No matching records. Check the location, period and filters.'
              : 'No worklist data available for this access profile.'}
          </p>
        )}
      </div>
      <p>
        Delivery contacts are document authors. Confirm balances in the ledger before posting.
        Missing records require verification.
      </p>
    </section>
  );
}
