import { Fragment, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import './desk-review.css';
type Row = { key: string; cells: ReactNode[]; detail?: ReactNode };
export function DeskTable({
  label,
  headers,
  rows,
  numeric = [],
  empty = 'No matching records',
}: {
  label: string;
  headers: string[];
  rows: Row[];
  numeric?: number[];
  empty?: string;
}) {
  const [expanded, toggle] = useState<string>();
  return (
    <div className="ws-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="ws-table" aria-label={label}>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h} scope="col" className={numeric.includes(i) ? 'num' : ''}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ cells, key, detail }) => (
            <Fragment key={key}>
              <tr>
                {cells.map((v, i) => (
                  <td key={i} className={numeric.includes(i) ? 'num' : ''}>
                    {i === 0 && detail ? (
                      <button
                        className="ws-link"
                        aria-expanded={expanded === key}
                        onClick={() => toggle(key === expanded ? undefined : key)}
                      >
                        <ChevronRight size={16} />
                        {v}
                      </button>
                    ) : (
                      v
                    )}
                  </td>
                ))}
              </tr>
              {detail && expanded === key && (
                <tr className="ws-detail">
                  <td colSpan={headers.length}>{detail}</td>
                </tr>
              )}
            </Fragment>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={headers.length}>
                <div className="ws-empty">{empty}</div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="ws-metrics">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
