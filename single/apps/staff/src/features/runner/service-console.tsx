import { PrintRegister } from './print-register.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, download } from '../../lib/api.js';
import type { ServiceRequest } from './types.js';
type Directory = {
  lead: boolean;
  crew: { id: string; name: string }[];
  teams: { team: string; members: string[]; minutes: number; paper: string }[];
};
type Stats = {
  department: string;
  operator: string | null;
  minutes: number | null;
  completed: number;
  total: number;
  escalated: number;
  orderedMinor: number;
};
function Timeline({ url }: { url: string }) {
  const [open, toggle] = useState(false);
  const q = useQuery({
    queryKey: [url],
    queryFn: () =>
      api<{
        events: { name: string | null; action: string; createdAt: string }[];
        photo: string | null;
      }>(url),
    enabled: open,
    gcTime: 0,
  });
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Activity and evidence</summary>
      {open &&
        (q.isError ? (
          <p>Could not load activity.</p>
        ) : q.data ? (
          <>
            {q.data.events.map((v, i) => (
              <p key={i}>
                {new Date(v.createdAt).toLocaleString()} · {v.action} · {v.name}
              </p>
            ))}
            {q.data.photo && (
              <img
                style={{ width: 220, maxWidth: '100%' }}
                src={'data:image/jpeg;base64,' + q.data.photo}
                alt="Service completion"
              />
            )}
          </>
        ) : (
          <p>Loading…</p>
        ))}
    </details>
  );
}
export function ServiceConsole({
  outlet,
  tasks,
  refresh,
}: {
  outlet: string;
  tasks: ServiceRequest[];
  refresh: () => void;
}) {
  const path = '/api/v1/staff/outlets/' + outlet + '/departments';
  const [team, select] = useState(''),
    [days, range] = useState('7'),
    [msg, tell] = useState(''),
    [busy, wait] = useState(false);
  const q = useQuery({ queryKey: [path], queryFn: () => api<Directory>(path) });
  const report = useQuery({
    queryKey: [path, 'stats', days],
    queryFn: () => api<Stats[]>(path + '/report?days=' + days),
    enabled: !!team && !!q.data?.lead,
    refetchInterval: 60000,
  });
  const current = q.data?.teams.find((x) => x.team === team);
  async function submit(part: string, payload: object) {
    wait(true);
    tell('');
    const init = { method: 'POST', body: JSON.stringify(payload) };
    try {
      if (part === 'print') {
        const job = crypto.randomUUID();
        const id = (payload as { preview?: boolean }).preview
          ? undefined
          : (payload as { id?: string }).id;
        await download(path + '/print', {
          ...init,
          body: JSON.stringify(id ? { ...payload, jobs: [job], station: 'Staff portal' } : payload),
        });
        if (id) tell('Ticket file issued. Confirm paper output in the print control centre.');
      } else {
        await api(path + '/' + part, init);
        refresh();
        void report.refetch();
        tell('Request updated.');
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Check your connection and try again.');
    } finally {
      wait(false);
    }
  }
  if (q.isError)
    return (
      <button className="runner-button" onClick={() => void q.refetch()}>
        Reload departments
      </button>
    );
  if (!q.data) return null;
  const { crew, teams, lead } = q.data;
  const available = crew.filter((x) => !current?.members.length || current.members.includes(x.id));
  return (
    <section className="service-console">
      <PrintRegister key={path} api={api} path={path} lead={lead} />
      <div className="runner-filters">
        <label>
          Department{' '}
          <select
            className="runner-button"
            value={team}
            onChange={(e) => {
              select(e.target.value);
              tell('');
            }}
          >
            <option value="">Select for dispatch and reports</option>
            {teams.map((t) => (
              <option key={t.team} value={t.team}>
                {t.team} · {t.paper} · {t.minutes} min
              </option>
            ))}
          </select>
        </label>
        {current && (
          <button
            className="runner-button"
            disabled={busy}
            onClick={() => void submit('print', { team })}
          >
            Download queue PDF
          </button>
        )}
      </div>
      {current &&
        tasks
          .filter((r) => r.team === team)
          .map((r) => (
            <form
              key={r.id + String(r.assignedStaffId)}
              className="runner-filters"
              onSubmit={(e) => {
                e.preventDefault();
                const staff = new FormData(e.currentTarget).get('staff') || null;
                void submit('assign', { id: r.id, staff, previous: r.assignedStaffId });
              }}
            >
              <strong>
                {r.locationLabel} · {r.type} {r.escalatedAt ? ' · Escalated' : ''}
              </strong>
              <Timeline url={path + '/history/' + r.id} />
              {lead && r.reviewAt && (
                <>
                  <span>Awaiting approval · {r.completionNote}</span>
                  {['approve', 'return'].map((action) => (
                    <button
                      type="button"
                      className="runner-button"
                      key={action}
                      disabled={busy}
                      onClick={() => void submit('decision', { action, id: r.id })}
                    >
                      {action === 'approve' ? 'Approve completion' : 'Return to operator'}
                    </button>
                  ))}
                </>
              )}
              {lead &&
                r.status === 'open' &&
                !r.printed &&
                !r.paid &&
                r.type !== 'bill' &&
                teams.some((t) => t.team.startsWith('custom-')) && (
                  <label>
                    Route to
                    <select
                      value=""
                      disabled={busy}
                      onChange={(e) =>
                        void submit('decision', { id: r.id, action: 'route', team: e.target.value })
                      }
                    >
                      <option value="" disabled>
                        Select department
                      </option>
                      {teams
                        .filter((t) => t.team !== r.team)
                        .map((t) => (
                          <option key={t.team}>{t.team}</option>
                        ))}
                    </select>
                  </label>
                )}
              {lead && !r.reviewAt && (
                <>
                  <select
                    className="runner-button"
                    aria-label={'Assign ' + r.locationLabel}
                    name="staff"
                    defaultValue={r.assignedStaffId ?? ''}
                  >
                    <option value="">Unassigned</option>
                    {available.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  <button className="runner-button" disabled={busy}>
                    Update assignment
                  </button>
                </>
              )}
              <button
                className="runner-button"
                type="button"
                disabled={busy}
                onClick={() => void submit('print', { team, id: r.id })}
              >
                {r.printed ? 'Download copy' : 'Download ticket'}
              </button>
              <button
                className="runner-button"
                type="button"
                disabled={busy}
                onClick={() => void submit('print', { team, id: r.id, preview: true })}
              >
                Preview ticket
              </button>
            </form>
          ))}
      {lead && current && (
        <details>
          <summary>Performance and request history</summary>
          <div className="runner-filters">
            <select
              className="runner-button"
              value={days}
              aria-label="Reporting period"
              onChange={(e) => range(e.target.value)}
            >
              {[1, 7, 30, 90].map((d) => (
                <option value={d} key={d}>
                  Last {d} {d === 1 ? 'day' : 'days'}
                </option>
              ))}
            </select>
            <button
              className="runner-button"
              disabled={busy}
              onClick={() => void submit('print', { team, days: Number(days) })}
            >
              Download history PDF
            </button>
          </div>
          {report.isError && <p role="alert">Report unavailable. Try a shorter period.</p>}
          {report.data
            ?.filter((r) => r.department.toLowerCase() === team)
            .map((r) => (
              <p key={r.operator ?? '-'}>
                <strong>
                  {crew.find((x) => x.id === r.operator)?.name ||
                    (r.operator ? 'Previous staff' : 'Unassigned')}
                </strong>{' '}
                · {r.completed}/{r.total} complete · {r.minutes ?? '—'} min average · {r.escalated}{' '}
                escalated · {(r.orderedMinor / 100).toFixed(2)} ordered (outlet currency)
              </p>
            ))}
        </details>
      )}
      <p role="status">{msg}</p>
    </section>
  );
}

export function OrderServices({ outlet, user }: { outlet: string; user: string }) {
  const [open, toggle] = useState(false),
    [error, tell] = useState(''),
    [busy, wait] = useState(false);
  const path = '/api/v1/staff/service-requests';
  const q = useQuery({
    queryKey: ['service-requests', outlet],
    queryFn: () => api<ServiceRequest[]>(path + '?outletId=' + outlet),
    enabled: open,
    refetchInterval: open ? 15000 : false,
  });
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget === e.target) toggle(e.currentTarget.open);
      }}
    >
      <summary style={{ cursor: 'pointer', paddingBlock: 12 }}>Service Centre</summary>
      {open && (
        <>
          {q.isError && <p role="alert">Could not load requests.</p>}
          {q.data && (
            <ServiceConsole outlet={outlet} tasks={q.data} refresh={() => void q.refetch()} />
          )}
          {q.data?.length === 0 && <p>No pending requests.</p>}
          {q.data?.map((r) => (
            <form
              style={{
                marginBlock: 12,
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
              }}
              key={r.id}
              onSubmit={async (e) => {
                e.preventDefault();
                wait(true);
                tell('');
                const note = new FormData(e.currentTarget).get('note');
                try {
                  await api(path + '/' + r.id + (r.status === 'open' ? '/claim' : '/complete'), {
                    method: 'POST',
                    body: JSON.stringify(note ? { note } : {}),
                  });
                  await q.refetch();
                } catch {
                  tell('Could not update this request. Check the current assignment.');
                } finally {
                  wait(false);
                }
              }}
            >
              <strong>
                {r.team} · {r.locationLabel} · {r.status}
              </strong>
              <span>{r.details || r.type}</span>
              {r.reviewAt && <span>Awaiting supervisor approval</span>}
              {!r.reviewAt && r.status === 'claimed' && r.assignedStaffId === user && (
                <input
                  name="note"
                  maxLength={300}
                  placeholder="Completion note"
                  aria-label="Completion note"
                />
              )}
              {!r.reviewAt && (r.status === 'open' || r.assignedStaffId === user) && (
                <button className="ops-button" disabled={busy || q.isError}>
                  {r.status === 'open' ? 'Claim' : 'Complete'}
                </button>
              )}
            </form>
          ))}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </details>
  );
}
