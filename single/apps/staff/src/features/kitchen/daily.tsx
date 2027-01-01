import { ServiceFigures, type ServiceData, formats, figures } from './service-reports.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { pos } from '../../desktop/bridge.js';
import { browserDocument } from '../assisted-orders/order-document.js';
import { stationName } from './types.js';
import type { Report } from '../../desktop/summary-document.js';
import './daily.css';

export type Daily = Pick<
  Report,
  'property' | 'logo' | 'design' | 'style' | 'paper' | 'zone' | 'issued' | 'outlet'
> &
  ServiceData & {
    day: string;
    today: string;
    station?: string;
    kitchen?: string;
    tickets: number;
    incoming: number;
    executive: number;
    stages: Record<string, number>;
    items: {
      name: string;
      station: string;
      units: number;
      ready: number;
      incoming: number;
      executive: number;
      removed: number;
      archived: number;
    }[];
  };
function summary(d: Daily) {
  const sum = (key: 'units' | 'ready' | 'removed' | 'archived') =>
    d.items.reduce((n, i) => n + i[key], 0);
  const units = sum('units'),
    ready = sum('ready'),
    archived = sum('archived');
  return {
    Tickets: d.tickets,
    'Units ordered': units,
    'Ready / delivered': ready,
    'Open units': units - ready - archived,
    'Archived units': archived,
    'Voided / cancelled': sum('removed'),
  };
}
function scope(d: Daily) {
  return [d.kitchen ?? 'All kitchens', d.station ? stationName(d.station) : 'All stations'].join(
    ' · ',
  );
}
const stages = (d: Daily) => Object.entries(d.stages).map(([name, n]) => name + ' ' + n);
export function dailyLines(d: Daily, mode = 'Daily summary') {
  const { caption, header, rows, metrics } = figures(d, mode);
  const details = d.transactions
    ? [
        mode.toUpperCase(),
        caption,
        ...rows.flatMap((row) => [
          row[0]!,
          ...row.slice(1).flatMap((v, i) => (v ? [header[i + 1] + '   ' + v] : [])),
        ]),
        ...metrics.map((pair) => pair.join('   ')),
      ]
    : [];

  return [
    scope(d),
    ...(mode === formats[0]
      ? [
          'TOTALS · UNITS EXCLUDE VOIDS',
          ...Object.entries(summary(d)).map(([key, value]) => key + '   ' + value),
          'Incoming split tickets   ' + d.incoming,
          'Executive tickets   ' + d.executive,
          ...stages(d),
          'ITEMS BY STATION',
          ...d.items.flatMap((i) => [
            i.name + ' · ' + stationName(i.station),
            'Ordered ' +
              i.units +
              ' / Ready ' +
              i.ready +
              ' / Open ' +
              (i.units - i.ready - i.archived),
            'Incoming ' + i.incoming + ' / Executive ' + i.executive,
            ...(i.archived || i.removed
              ? ['Archived ' + i.archived + ' / Voided ' + i.removed]
              : []),
          ]),
          'Incoming and executive units are included in ordered units.',
        ]
      : []),
    ...details,
    'Kitchen staff __________________',
    'Signature _____________________',
    'I certify that I independently checked these totals against the kitchen tickets and handover records.',
    'Supervisor ____________________',
    'Signature _____________________',
    'Date / time ____________________',
  ];
}
export function KitchenDaily({
  outlet,
  station,
  kitchen,
}: {
  outlet: string;
  station: string;
  kitchen: string;
}) {
  const [mode, setMode] = useState('Daily summary');
  const user = currentUser()!;
  const [day, setDay] = useState(''),
    [printing, setPrinting] = useState(false),
    [notice, setNotice] = useState('');
  const params = new URLSearchParams();
  if (day) params.set('day', day);
  if (kitchen) params.set('kitchen', kitchen);
  if (station !== 'all') params.set('station', station);
  const q = useQuery({
    queryKey: ['kitchen-day', user.id, outlet, params.toString()],
    queryFn: () => api<Daily>('/api/v1/staff/outlet/' + outlet + '/kds-daily?' + params),
    retry: false,
  });
  const d = q.data;
  async function print(report: Daily, thermal: boolean) {
    setPrinting(true);
    setNotice('');
    try {
      const { documentPdf, rollPaper } = await import('../../desktop/summary-document.js');
      const paper = thermal ? rollPaper(report.paper) : 'a4';
      const ref = 'Kitchen-' + report.day + '-' + paper;
      const bytes = await documentPdf(
        {
          ...report,
          operator: user.name,
          kind: 'X',
          title: mode === formats[0] ? 'KITCHEN DAILY REPORT' : mode.toUpperCase(),
          reportDate: report.day,
          stationLines: dailyLines(report, mode),
        },
        'main',
        paper,
      );
      setNotice(
        pos
          ? ((await pos.print(bytes, ref, outlet, user.id, undefined, report.zone, {
              kind: 'summary',
              a4: !thermal,
              embedded: report.style?.copies,
            })) ?? 'Check the printer.')
          : browserDocument(new Blob([bytes], { type: 'application/pdf' }), ref + '.pdf', true),
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Printing failed. Check the printer.');
    } finally {
      setPrinting(false);
    }
  }
  return (
    <section className="kds-daily">
      <nav aria-label="Kitchen report format" className="ko-nav kd-tabs">
        {formats.map((f) => (
          <button
            type="button"
            disabled={printing || (!d?.transactions && f !== formats[0])}
            key={f}
            aria-pressed={mode === f}
            onClick={() => {
              setMode(f);
              setNotice('');
            }}
          >
            {f}
          </button>
        ))}
      </nav>
      <div className="kd-tools">
        <label>
          Report date
          <input
            type="date"
            value={day || d?.day || ''}
            max={d?.today}
            onChange={(e) => {
              setDay(e.target.value);
              setNotice('');
            }}
          />
        </label>
        <button
          className="kitchen-button"
          onClick={() => {
            setDay('');
            if (!day) void q.refetch();
          }}
        >
          Today
        </button>
        <button className="kitchen-button" disabled={q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
        {d && (
          <small>
            {scope(d)} · {d.zone} · Updated{' '}
            {new Date(d.issued).toLocaleTimeString('en-GB', { timeZone: d.zone })}
          </small>
        )}
        {[false, true].map((thermal) => (
          <button
            key={String(thermal)}
            className={'kitchen-button' + (thermal ? ' is-primary' : '')}
            disabled={!d || printing || q.isError || q.isFetching}
            onClick={() => d && void print(d, thermal)}
          >
            <Printer />
            Print · {thermal ? 'POS' : 'A4'}
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      {q.isError ? (
        <p role="alert">
          Could not load this kitchen report. Check the date and outlet, then refresh.
        </p>
      ) : !d ? (
        <p role="status">Loading daily report…</p>
      ) : mode !== formats[0] ? (
        <ServiceFigures d={d} mode={mode} />
      ) : (
        <>
          {d.transactions && <ServiceFigures d={d} mode={mode} />}
          <div className="kd-metrics">
            {Object.entries(summary(d)).map(([key, n]) => (
              <div key={key}>
                {key}
                <strong>{n}</strong>
              </div>
            ))}
          </div>
          <div className="kd-panel">
            <h2>Ticket breakdown</h2>
            <div className="kd-tags">
              {[...stages(d), 'Incoming split ' + d.incoming, 'Executive ' + d.executive].map(
                (x) => (
                  <span key={x}>{x}</span>
                ),
              )}
            </div>
            <h2>Items by station</h2>
            <p>
              Incoming and executive units are included in ordered units. Voids are excluded.
              Archived units have no recorded completion.
            </p>
            {d.items.length ? (
              <div className="kd-scroll">
                <table aria-label="Daily kitchen items">
                  <thead>
                    <tr>
                      {[
                        'Item',
                        'Station',
                        'Ordered',
                        'Ready',
                        'Open',
                        'Incoming',
                        'Executive',
                        'Archived',
                        'Voided',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((i) => (
                      <tr key={JSON.stringify([i.station, i.name])}>
                        <th scope="row">{i.name}</th>
                        <td>{stationName(i.station)}</td>
                        <td>{i.units}</td>
                        <td>{i.ready}</td>
                        <td>{i.units - i.ready - i.archived}</td>
                        <td>{i.incoming}</td>
                        <td>{i.executive}</td>
                        <td>{i.archived}</td>
                        <td>{i.removed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No kitchen tickets for this date and selection.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
