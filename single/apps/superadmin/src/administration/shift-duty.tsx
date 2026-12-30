import { EndShift } from '@hotelqr/report-ui';
import { useId, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Clock3, RefreshCw } from 'lucide-react';
import { ownerApi } from '../api.js';
import { clockLabel, extensionReview, hotelMinute } from './shift-end.js';
import './shift-duty.css';

type Extension = {
  id: string;
  baseEnd: string;
  requestedEnd: string;
  endLocal: string;
  status: 'pending' | 'approved' | 'declined' | 'superseded';
  reason: string;
  decisionReason?: string | null;
};
type Shift = {
  id: string;
  origin: string;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  startsLocal: string;
  endsLocal: string;
  staff: string;
  outlet: string;
  extensions: Extension[];
};
type Queue = { policy: Policy; today: string; zone: string; now: string; rows: Shift[] };

export function ShiftDutyAdmin({ plan, today }: { plan: string; today: string }) {
  const path = plan.replace(/shift-plan$/, 'shift-duty');
  const [day, selectDay] = useState(today);
  const [name, search] = useState('');
  const q = useQuery({
    queryKey: [path, day, name],
    queryFn: ({ signal }) =>
      ownerApi<Queue>(
        path +
          '?' +
          new URLSearchParams({
            day,
            ...(name.trim() && { staff: name.trim() }),
          }),
        { signal },
      ),
    retry: false,
    refetchInterval: 15000,
  });
  const data = q.data;
  const rows = data?.rows ?? [];
  const pending = rows.filter((row) =>
    row.extensions.some((item) => item.status === 'pending'),
  ).length;
  return (
    <section className="qr-shift-duty" aria-label="Worked shifts and extensions">
      <div className="hq-roster-line">
        <div>
          <h2>
            <Clock3 size={19} aria-hidden /> Shift activity
          </h2>
          <small>
            {data?.zone} {pending > 0 && <> · {pending} awaiting review</>}
          </small>
        </div>
        <button
          className="ops-button"
          type="button"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw size={15} aria-hidden /> Refresh
        </button>
      </div>
      {data?.policy && (
        <CorrectionPolicy
          key={data.policy.revision}
          value={data.policy}
          path={path}
          refresh={() => void q.refetch()}
        />
      )}
      <div className="hq-roster-grid">
        <label>
          Shift date
          <input
            type="date"
            value={day}
            required
            onChange={(event) => event.target.value && selectDay(event.target.value)}
          />
        </label>
        <label>
          Find staff
          <input
            type="search"
            value={name}
            maxLength={80}
            onChange={(event) => search(event.target.value)}
          />
        </label>
      </div>
      {q.isPending && <p role="status">Loading shift activity…</p>}
      {q.isError && <p role="alert">{q.error.message}</p>}
      {q.isSuccess && !rows.length && (
        <p>No recorded shifts or pending requests for this selection.</p>
      )}
      {data &&
        [...rows]
          .sort(
            (left, right) =>
              Number(right.extensions.some((r) => r.status === 'pending')) -
              Number(left.extensions.some((r) => r.status === 'pending')),
          )
          .map((row) => (
            <ShiftActivity
              key={row.id + row.updatedAt}
              row={row}
              data={data}
              path={path}
              refresh={() => void q.refetch()}
            />
          ))}
    </section>
  );
}

function ShiftActivity({
  row,
  data,
  path,
  refresh,
}: {
  row: Shift;
  data: Queue;
  path: string;
  refresh: () => void;
}) {
  const [operation, setOperation] = useState<'adjust' | 'decision' | 'end'>();
  const [start, from] = useState(row.startsLocal);
  const [end, until] = useState(row.endsLocal);
  const [reason, explain] = useState('');
  const extension = row.extensions.find((item) => item.status === 'pending');
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: data.zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const state = row.startsAt > data.now ? 'Scheduled' : row.endsAt <= data.now ? 'Ended' : 'Active';
  const save = useMutation({
    mutationFn: ({ method, url, input }: { method: 'POST' | 'PUT'; url: string; input: object }) =>
      ownerApi(url, { method, body: JSON.stringify(input) }),
    onSuccess: () => {
      setOperation(undefined);
      refresh();
    },
  });
  function prepare(next: 'adjust' | 'decision' | 'end') {
    setOperation(next);
    from(row.startsLocal);
    until(next === 'decision' && extension ? extension.endLocal : row.endsLocal);
    explain('');
    save.reset();
  }
  const hint = useId();
  const review =
    operation === 'decision'
      ? extensionReview(row.endsLocal, end, hotelMinute(data.now, data.zone))
      : null;
  function changeEnd(value: string) {
    until(value);
    save.reset();
  }
  function decide(decision: 'approved' | 'declined') {
    if (
      !extension ||
      reason.trim().length < 3 ||
      (decision === 'approved' && (!review || review.invalid))
    )
      return;
    save.mutate({
      method: 'POST',
      url: path + '/extensions/' + extension.id,
      input: {
        decision,
        reason,
        ...(decision === 'approved' && { endsAt: end }),
      },
    });
  }
  const disabled = save.isPending || operation === 'end';
  return (
    <article className="qr-duty-record">
      <header>
        <div>
          <h3>
            {row.staff} <span data-state={state}>{state}</span>
          </h3>
          <small>
            {row.outlet} · {row.origin === 'staff_login' ? 'Staff check-in' : 'Manager roster'}
          </small>
          <p>
            {time.format(new Date(row.startsAt))} – {time.format(new Date(row.endsAt))}
          </p>
        </div>
        <div className="qr-duty-actions">
          {state === 'Active' && (
            <button
              type="button"
              className="ops-button"
              disabled={disabled}
              onClick={() => prepare('end')}
            >
              End Shift Now
            </button>
          )}
          {extension && (
            <button
              className="ops-button is-primary"
              type="button"
              disabled={disabled}
              onClick={() => prepare('decision')}
            >
              Review extension
            </button>
          )}
          <button
            className="ops-button"
            type="button"
            disabled={disabled}
            onClick={() => prepare('adjust')}
          >
            Adjust shift hours
          </button>
        </div>
      </header>
      {extension && (
        <p className="qr-duty-request">
          <strong>Extension requested to {time.format(new Date(extension.requestedEnd))}</strong> ·{' '}
          {extension.reason}
        </p>
      )}
      {operation === 'end' ? (
        <EndShift
          row={row}
          path={path}
          send={ownerApi}
          saved={() => {
            setOperation(undefined);
            refresh();
          }}
          close={() => setOperation(undefined)}
        />
      ) : (
        operation && (
          <form
            className="qr-duty-edit"
            onSubmit={(event) => {
              event.preventDefault();
              if (operation === 'decision') decide('approved');
              else
                save.mutate({
                  method: 'PUT',
                  url: path + '/' + row.id,
                  input: {
                    startsAt: start,
                    endsAt: end,
                    updatedAt: row.updatedAt,
                    reason,
                  },
                });
            }}
          >
            <div className="hq-roster-grid">
              {operation === 'adjust' && (
                <label>
                  Shift start
                  <input
                    type="datetime-local"
                    required
                    disabled={disabled}
                    value={start}
                    onChange={(event) => from(event.target.value)}
                  />
                </label>
              )}
              <label>
                {operation === 'decision' ? 'Approved end time' : 'Shift end'}
                <input
                  type="datetime-local"
                  required
                  disabled={disabled}
                  value={end}
                  aria-invalid={review?.invalid}
                  aria-describedby={review ? hint : undefined}
                  onChange={(event) => changeEnd(event.target.value)}
                />
              </label>
              <label>
                Reason
                <input
                  required
                  minLength={3}
                  maxLength={300}
                  disabled={disabled}
                  value={reason}
                  onChange={(event) => explain(event.target.value)}
                />
              </label>
            </div>
            {review && extension && (
              <div className="qr-duty-guidance">
                <div id={hint} aria-live="polite">
                  <small>{data.zone} · 24-hour time</small>
                  {review.invalid ? (
                    <p role="alert">
                      {end && <>You selected {clockLabel(end)}. </>}
                      Choose a time after {time.format(new Date(row.endsAt))}.
                    </p>
                  ) : (
                    <p>
                      New end · {end.slice(0, 10)} at <strong>{clockLabel(end)}</strong>
                      {review.ended && (
                        <>
                          . This time has passed. Approval updates the record and leaves the shift
                          ended.
                        </>
                      )}
                    </p>
                  )}
                </div>
                <div className="qr-duty-actions">
                  {review.suggestion && (
                    <button
                      type="button"
                      className="ops-button"
                      disabled={disabled}
                      onClick={() => changeEnd(review.suggestion!)}
                    >
                      Use {clockLabel(review.suggestion)}
                    </button>
                  )}
                  {end !== extension.endLocal && (
                    <button
                      type="button"
                      className="ops-button"
                      disabled={disabled}
                      onClick={() => changeEnd(extension.endLocal)}
                    >
                      Use requested time · {time.format(new Date(extension.requestedEnd))}
                    </button>
                  )}
                </div>
              </div>
            )}
            <footer className="qr-duty-actions">
              <button
                className="ops-button"
                type="button"
                disabled={disabled}
                onClick={() => setOperation(undefined)}
              >
                Cancel
              </button>
              {operation === 'decision' && (
                <button
                  className="ops-button"
                  type="button"
                  disabled={disabled || reason.trim().length < 3}
                  onClick={() => decide('declined')}
                >
                  Decline extension
                </button>
              )}
              <button
                className="ops-button is-primary"
                type="submit"
                disabled={disabled || reason.trim().length < 3 || review?.invalid}
              >
                {operation === 'decision' ? 'Approve extension' : 'Save shift hours'}
              </button>
            </footer>
            {save.error && <p role="alert">{save.error.message}</p>}
          </form>
        )
      )}
      {row.extensions.some((item) => item.status !== 'pending') && (
        <details>
          <summary>Recent extension decisions</summary>
          <ul>
            {row.extensions
              .filter((item) => item.status !== 'pending')
              .map((item) => (
                <li key={item.id}>
                  {time.format(new Date(item.requestedEnd))} · {item.status} · {item.decisionReason}
                </li>
              ))}
          </ul>
        </details>
      )}
    </article>
  );
}
const correctionRoles = ['accountant', 'hotel_manager', 'director', 'property_admin'] as const;
type Policy = { revision: number; backdate: string[]; missing: string[] };
function CorrectionPolicy({
  value,
  path,
  refresh,
}: {
  value: Policy;
  path: string;
  refresh: () => void;
}) {
  const [draft, edit] = useState(value);
  const save = useMutation({
    mutationFn: () =>
      ownerApi(path + '/policy/roles', { method: 'PUT', body: JSON.stringify(draft) }),
    onSuccess: refresh,
  });
  return (
    <details className="qr-correction-policy">
      <summary>Staff portal · Shift correction permissions</summary>
      <p>
        Choose default access for each role. Super Admin retains both controls. Additional
        permissions can be granted separately in staff access groups. Outlet restrictions still
        apply.
      </p>
      <table>
        <thead>
          <tr>
            <th>Role</th>
            <th>Backdate Shift</th>
            <th>Create Missing Shift</th>
          </tr>
        </thead>
        <tbody>
          {correctionRoles.map((role) => (
            <tr key={role}>
              <th scope="row">
                {role === 'hotel_manager' ? 'Manager / Hotel Manager' : role.replaceAll('_', ' ')}
              </th>
              {(['backdate', 'missing'] as const).map((k) => (
                <td key={k}>
                  <input
                    type="checkbox"
                    aria-label={role + ' ' + k}
                    checked={draft[k].includes(role)}
                    disabled={save.isPending}
                    onChange={(e) =>
                      edit({
                        ...draft,
                        [k]: e.target.checked
                          ? [...draft[k], role]
                          : draft[k].filter((x) => x !== role),
                      })
                    }
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        className="ops-button is-primary"
        disabled={save.isPending || JSON.stringify(value) === JSON.stringify(draft)}
        onClick={() => save.mutate()}
      >
        Save shift permissions
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </details>
  );
}
