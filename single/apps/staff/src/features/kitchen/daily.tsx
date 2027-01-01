import {
  Files,
  FileText,
  ReceiptText,
  PackageCheck,
  Tickets,
  Coffee,
  ChefHat,
  Boxes,
  CircleCheck,
  Timer,
  Archive,
  OctagonX,
} from 'lucide-react';
import { bounds, type Selection } from '../../desktop/report-period.js';
import { stamp } from '../../desktop/summary-document.js';
import { useEffect } from 'react';
import { ServiceFigures, type ServiceData, formats } from './service-reports.js';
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
    through?: string;
    from?: string;
    to?: string;
    shiftLabel?: string;
    staffShifts?: { id: string; name: string; role: string; from: string; to: string }[];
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
const icons = [Files, FileText, ReceiptText, PackageCheck, Tickets, Coffee];
const counts = [ChefHat, Boxes, CircleCheck, Timer, Archive, OctagonX];
export function KitchenDaily({
  live,
  outlet,
  station,
  kitchen,
}: {
  live: React.ReactNode;
  outlet: string;
  station: string;
  kitchen: string;
}) {
  const [mode, setMode] = useState(formats[0]!);
  const user = currentUser()!;
  const [duration, change] = useState<Selection['kind'] | 'staff'>('today');
  const [calendar, remember] = useState<Pick<Daily, 'staffShifts' | 'today' | 'zone'>>();
  const [shiftId, choose] = useState('');
  const [through, end] = useState('');
  const [day, setDay] = useState(''),
    [printing, setPrinting] = useState(false),
    [notice, setNotice] = useState('');
  const params = new URLSearchParams();
  const today = calendar?.today ?? '';
  const selectedStaff = shiftId || calendar?.staffShifts?.[0]?.id;
  const shift = duration === 'shift' || duration === 'last_shift' || duration === 'staff';
  const period = bounds(
    {
      kind: duration === 'staff' ? 'shift' : duration,
      anchor: day || today,
      through: through || day || today,
    },
    today,
  );
  const invalid =
    duration === 'staff' && !selectedStaff
      ? 'No recent staff shifts for this outlet.'
      : !shift && duration !== 'today'
        ? period.error
        : '';
  params.set('periods', '1');
  if (shift) params.set('period', duration);
  if (duration === 'staff' && selectedStaff) params.set('shiftId', selectedStaff);
  if (!shift && duration !== 'today') {
    params.set('day', period.start);
    params.set('through', period.end);
  }
  if (kitchen) params.set('kitchen', kitchen);
  if (station !== 'all') params.set('station', station);
  const q = useQuery({
    queryKey: ['kitchen-day', user.id, outlet, params.toString()],
    queryFn: () => api<Daily>('/api/v1/staff/outlet/' + outlet + '/kds-daily?' + params),
    refetchInterval: printing ? false : 15000,
    retry: false,
    enabled: !invalid,
  });
  const d = invalid ? undefined : q.data;
  useEffect(() => {
    if (d) remember({ today: d.today, staffShifts: d.staffShifts, zone: d.zone });
  }, [d]);
  async function print(report: Daily, thermal: boolean) {
    setPrinting(true);
    setNotice('');
    try {
      const { rollPaper } = await import('../../desktop/summary-document.js');
      const { kitchenPdf } = await import('./report-print.js');
      const paper = thermal ? rollPaper(report.paper) : 'a4';
      const ref =
        'Kitchen-' +
        (mode === formats[0] ? '' : mode.replaceAll(' ', '-') + '-') +
        report.day +
        '-' +
        paper;
      const bytes = await kitchenPdf(report, user.name, mode, outlet, paper);
      if (currentUser()?.id !== user.id) throw Error('Sign in again before printing.');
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
      <nav aria-label="Kitchen report format" className="kd-tabs">
        {formats.map((f, i) => {
          const Icon = icons[i]!;
          return (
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
              <Icon aria-hidden="true" size={20} />
              <span>{f}</span>
            </button>
          );
        })}
      </nav>
      <div className="kd-tools">
        <label>
          Report period
          <select
            value={duration}
            disabled={!calendar || printing}
            onChange={(e) => {
              change(e.target.value as typeof duration);
              setDay('');
              end('');
              choose('');
              setNotice('');
            }}
          >
            <option value="shift">My shift</option>
            <option value="staff">{d?.outlet || 'Outlet'} staff shift</option>
            <option value="last_shift">My last shift</option>
            <option value="today">Today</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
            <option value="quarter">This quarter</option>
            <option value="year">This year</option>
            <option value="day">Specific date</option>
            <option value="range">Date range</option>
          </select>
        </label>
        {duration === 'staff' && calendar && (
          <label>
            Staff shift
            <select value={selectedStaff ?? ''} onChange={(e) => choose(e.target.value)}>
              {calendar.staffShifts?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role} · {stamp(s.from, calendar.zone)} –{' '}
                  {stamp(s.to, calendar.zone)}
                </option>
              ))}
            </select>
          </label>
        )}
        {(duration === 'day' || duration === 'range' || duration === 'today') && (
          <label>
            Report date
            <input
              type="date"
              value={day || today}
              max={today}
              onChange={(e) => {
                if (duration === 'today') change('day');
                setDay(e.target.value);
              }}
            />
          </label>
        )}
        {duration === 'range' && (
          <label>
            Through
            <input
              type="date"
              value={through || day || today}
              min={day || today}
              max={today}
              onChange={(e) => end(e.target.value)}
            />
          </label>
        )}
        <button
          className="kitchen-button"
          disabled={!!invalid || q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw />
          Refresh
        </button>
        {live}
      </div>
      <div className="kd-tools kd-output">
        {d && (
          <small>
            {d.shiftLabel && d.from && d.to
              ? d.shiftLabel +
                ' · ' +
                stamp(d.from, d.zone) +
                ' – ' +
                stamp(d.to, d.zone) +
                ' (end excluded)'
              : d.day + (d.through && d.through !== d.day ? ' – ' + d.through : '')}{' '}
            · {scope(d)} · {d.zone} · Updated{' '}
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
      {d && (
        <div className="kd-metrics">
          {Object.entries(summary(d)).map(([key, n], i) => {
            const Icon = counts[i]!;
            return (
              <div key={key}>
                <Icon aria-hidden size={18} />
                <span>{key}</span>
                <strong>{n.toLocaleString('en-GB')}</strong>
              </div>
            );
          })}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {invalid ? (
        <p role="alert">{invalid}</p>
      ) : q.isError ? (
        <p role="alert">{q.error.message || 'Check the date and outlet, then refresh.'}</p>
      ) : !d ? (
        <p role="status">Loading daily report…</p>
      ) : mode !== formats[0] && mode !== formats[1] ? (
        <ServiceFigures d={d} mode={mode} />
      ) : (
        <>
          {d.transactions && <ServiceFigures d={d} mode={mode} />}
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
