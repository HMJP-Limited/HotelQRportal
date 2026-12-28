import { connectStaffRealtime } from '../lib/realtime.js';
import type { ReactNode } from 'react';
import { ReasonField } from '@hotelqr/report-ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { deskSetting } from './bridge.js';
import './shift-duty.css';

type Window = { startsAt: string; endsAt: string };
type Duty = {
  now: string;
  today: string;
  zone: string;
  outlets: { id: string; name: string }[];
  shift: (Window & { id: string }) | null;
  state: 'active' | 'ended' | 'unstarted';
  extension: { status: string; requestedEnd: string; decisionReason?: string } | null;
};
type Panel = 'start' | 'ended' | 'request';
const stamp = (date: string, zone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(date));
export const localInput = (date: Date, zone: string) => {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return parts.replace(' ', 'T');
};

export function ShiftDuty({
  propertyId,
  userId,
  online,
  children,
  signOut,
}: {
  propertyId: string;
  userId: string;
  online: boolean;
  children?: ReactNode;
  signOut?: () => void;
}) {
  const path = '/api/v1/staff/properties/' + propertyId + '/shift-duty';
  const client = useQueryClient();
  const queryKey = ['staff-shift-duty', propertyId, userId];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) => api<Duty>(path, { signal }),
    enabled: online,
    refetchOnMount: 'always',
    gcTime: 0,
    refetchInterval: (result) => {
      const state = result.state.data;
      if (state?.state !== 'active' || !state.shift) return 15000;
      const remaining = +new Date(state.shift.endsAt) - +new Date(state.now);
      return Math.min(15000, Math.max(500, remaining + 100));
    },
    retry: false,
  });
  const [tick, refresh] = useState(0);
  const expiry =
    q.data?.shift && q.data.state === 'active'
      ? q.dataUpdatedAt + Date.parse(q.data.shift.endsAt) - Date.parse(q.data.now)
      : 0;
  useEffect(() => {
    if (!expiry || expiry <= Date.now()) return;
    const timer = setTimeout(
      () => {
        refresh((n) => n + 1);
        void q.refetch();
      },
      expiry - Date.now() + 1,
    );
    return () => clearTimeout(timer);
  }, [expiry, tick]);
  useEffect(() => {
    if (!online || !signOut) return;
    const socket = connectStaffRealtime();
    socket.on('shift.changed', ({ property }) => {
      if (property === propertyId) void q.refetch();
    });
    return () => {
      socket.disconnect();
    };
  }, [propertyId, online, !!signOut]);
  const duty =
    q.data?.state === 'active' && expiry && expiry <= Date.now()
      ? { ...q.data, state: 'ended' as const }
      : q.data;
  const first = useRef(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, view] = useState<Panel>();
  const [day, date] = useState('');
  const [outletId, outlet] = useState('');
  const [planned, setPlanned] = useState<(Window & { name: string }) | null>(null);
  const [requestedEnd, until] = useState('');
  const [reason, explain] = useState('');
  const [message, setMessage] = useState('');
  const command = useMutation({
    mutationFn: ({ action, body }: { action: string; body: unknown }) =>
      api<Duty>(path + action, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (result) => {
      client.setQueryData(queryKey, result);
      setMessage(
        result.state === 'active' ? 'Shift started.' : 'Extension request sent to QR Admin.',
      );
      dialog.current?.close();
    },
  });
  const preview = useMutation({
    mutationFn: () =>
      api<Window & { name: string }>(path + '/preview', {
        method: 'POST',
        body: JSON.stringify({ day, outletId }),
      }),
    onSuccess: setPlanned,
  });
  function open(next: Panel) {
    if (!duty) return;
    command.reset();
    preview.reset();
    setPlanned(null);
    date(duty.today);
    const terminalOutlet = deskSetting('outlet');
    outlet(
      duty.outlets.find((site) => site.id === terminalOutlet)?.id ?? duty.outlets[0]?.id ?? '',
    );
    until(localInput(new Date(+new Date(duty.now) + 60 * 60000), duty.zone));
    explain('');
    setMessage('');
    view(next);
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  useEffect(() => {
    if (!first.current || !duty || !online || !duty.outlets.length) return;
    first.current = false;
    if (duty.state !== 'active') open(duty.state === 'ended' ? 'ended' : 'start');
  }, [duty, online]);
  useEffect(() => {
    if (duty?.state === 'active' && (panel === 'ended' || panel === 'request'))
      dialog.current?.close();
  }, [duty?.state, panel]);
  const startsAt = duty?.shift?.startsAt;
  const endsAt = duty?.shift?.endsAt;
  useEffect(() => {
    if (!startsAt || !endsAt) return;
    void client.invalidateQueries({ queryKey: ['my-shifts', propertyId, userId] });
    const affected = [
      '/api/v1/staff/pos-summary',
      'personal-orders',
      'till-order-search',
      'cashier-till',
      'manual-bills',
      'balance-cash',
      'balance-manual',
    ];
    void client.invalidateQueries({
      predicate: (query) => affected.includes(String(query.queryKey[0])),
    });
  }, [client, propertyId, userId, startsAt, endsAt]);
  function revise() {
    setPlanned(null);
    preview.reset();
    command.reset();
  }
  if (
    signOut &&
    (!duty || q.isError || !duty.outlets?.length || (duty.state === 'active' && !expiry))
  )
    return (
      <main className="pos-duty-lock">
        <h1>Cashier shift</h1>
        <p role="status">
          {q.isFetching
            ? 'Checking your shift…'
            : 'An active shift could not be verified. Connect and try again.'}
        </p>
        <button className="ops-button" onClick={() => void q.refetch()}>
          Retry
        </button>
        <button className="ops-button" onClick={signOut}>
          Sign out
        </button>
      </main>
    );
  if (!duty || !duty.outlets?.length) return null;
  if (signOut && duty.state === 'active') return <>{children}</>;
  const pending = duty.extension?.status === 'pending';
  const busy = command.isPending || preview.isPending;
  const end = duty.shift && stamp(duty.shift.endsAt, duty.zone);
  return (
    <>
      {signOut && (
        <header className="pos-duty-lock">
          <h1>Cashier shift</h1>
          <p>Start a shift or wait for an approved extension to use the till.</p>
          <button className="ops-button" onClick={signOut}>
            Sign out
          </button>
        </header>
      )}
      {duty.state !== 'active' && (
        <section className="pos-duty-notice" aria-label="Shift notice">
          <CalendarClock size={18} aria-hidden />
          <p role="status">
            <strong>{duty.state === 'ended' ? 'Shift ended' : 'No active shift'}</strong>
            {end && <> · {end}</>}
            {pending && <> · Extension awaiting approval</>}
            {!online && <> · Connect to manage your shift</>}
          </p>
          {duty.state === 'ended' && !pending && (
            <button
              type="button"
              className="ops-button"
              disabled={!online}
              onClick={() => open('request')}
            >
              Request extension
            </button>
          )}
          <button
            type="button"
            className="ops-button"
            disabled={!online}
            onClick={() => open('start')}
          >
            {duty.state === 'ended' ? 'Start another shift' : 'Start shift'}
          </button>
        </section>
      )}
      {duty.state === 'active' && message && (
        <span className="pos-duty-screen-reader" role="status">
          {message}
        </span>
      )}
      <dialog
        ref={dialog}
        className="pos-duty-dialog"
        aria-labelledby="pos-duty-title"
        onClose={() => view(undefined)}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <header>
          <div>
            <h2 id="pos-duty-title">
              {panel === 'request'
                ? 'Request a shift extension'
                : panel === 'ended'
                  ? 'Your shift has ended'
                  : 'Set your shift start date'}
            </h2>
            <small>{duty.zone}</small>
          </div>
          <button
            className="ops-button"
            type="button"
            aria-label="Close shift notice"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <X size={18} aria-hidden />
          </button>
        </header>
        {panel === 'ended' && (
          <>
            <p>Your shift ended on {end}.</p>
            {pending && <p role="status">Your extension request is awaiting approval.</p>}
            {duty.extension?.decisionReason && !pending && (
              <p>
                {duty.extension.status === 'declined'
                  ? 'Extension declined'
                  : 'Administrator decision'}{' '}
                · {duty.extension.decisionReason}
              </p>
            )}
            <footer>
              {!pending && (
                <button
                  className="ops-button is-primary"
                  type="button"
                  onClick={() => open('request')}
                >
                  Request extension
                </button>
              )}
              <button className="ops-button" type="button" onClick={() => open('start')}>
                Start another shift
              </button>
            </footer>
          </>
        )}
        {panel === 'start' && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!online || busy || !day || !outletId) return;
              if (planned)
                command.mutate({
                  action: '/start',
                  body: { day, outletId, startsAt: planned.startsAt, endsAt: planned.endsAt },
                });
              else preview.mutate();
            }}
          >
            <label>
              Shift start date
              <input
                required
                type="date"
                max={duty.today}
                value={day}
                disabled={busy}
                onChange={(event) => {
                  date(event.target.value);
                  revise();
                }}
              />
            </label>
            {duty.outlets.length > 1 && (
              <label>
                Service outlet for the shift rule
                <select
                  required
                  value={outletId}
                  disabled={busy}
                  onChange={(event) => {
                    outlet(event.target.value);
                    revise();
                  }}
                >
                  {duty.outlets.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>For an overnight shift, select the date the shift began.</p>
            {planned && (
              <p className="pos-duty-period" role="status">
                <strong>{planned.name}</strong>
                <br />
                {stamp(planned.startsAt, duty.zone)} – {stamp(planned.endsAt, duty.zone)}
              </p>
            )}
            <footer>
              {planned && (
                <button className="ops-button" type="button" disabled={busy} onClick={revise}>
                  Review hours again
                </button>
              )}
              <button className="ops-button is-primary" type="submit" disabled={busy || !online}>
                {busy ? 'Working…' : planned ? 'Start shift' : 'Preview shift hours'}
              </button>
            </footer>
          </form>
        )}
        {panel === 'request' && duty.shift && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && online && duty.shift && !pending)
                command.mutate({
                  action: '/' + duty.shift.id + '/extensions',
                  body: { requestedEnd, reason },
                });
            }}
          >
            <p>Current shift end · {end}</p>
            <label>
              Requested end time
              <input
                type="datetime-local"
                required
                value={requestedEnd}
                disabled={busy}
                onChange={(event) => until(event.target.value)}
              />
            </label>
            <label>
              Reason
              <ReasonField
                category="shift"
                required
                minLength={3}
                maxLength={300}

                value={reason}
                disabled={busy}
                onValueChange={(reasonText) => explain(reasonText)}
              />
            </label>
            <footer>
              <button
                type="submit"
                className="ops-button is-primary"
                disabled={!online || busy || pending}
              >
                {busy ? 'Sending…' : 'Send extension request'}
              </button>
            </footer>
          </form>
        )}
        {(preview.error || command.error) && (
          <p role="alert">{(preview.error ?? command.error)?.message}</p>
        )}
      </dialog>
    </>
  );
}
