import { useState, useRef } from 'react';
type Option = {
  room: string;
  number: string;
  time: string;
  move: boolean;
  needs: string[];
  token: string;
  approved: boolean;
  canApprove: boolean;
  canAdmit: boolean;
};
type Preview = {
  message: string;
  options: Option[];
  party: number | null;
  plan: string;
  arrival: string;
  departure: string;
  source: string;
  total: number;
  currency: string;
  deposit: number;
  credit: number;
  required: number;
  checkin: boolean;
  state: string;
  token: string;
};
export type AdmissionProps = {
  booking: string;
  reference: string;
  today: string;
  uuid: () => string;
  send: (input: unknown) => Promise<Preview>;
  refresh: () => void;
};
type Control = { label: string; run?: () => void; value?: string; set?: (s: string) => void };
export function useAdmission(p: AdmissionProps) {
  const [data, set] = useState<Preview>(),
    [busy, wait] = useState(false),
    [note, say] = useState(''),
    [form, edit] = useState<Record<string, string>>({});
  const pending = useRef<{ id: string; extra: object } | undefined>(undefined);
  const controls: Control[] = [];
  function button(label: string, run: () => void) {
    controls.push({ label, run });
  }
  function field(key: string, label: string) {
    controls.push({ label, value: form[key] || '', set: (s) => edit({ ...form, [key]: s }) });
  }
  async function perform(op: string, extra: object = {}) {
    if (busy) return;
    wait(true);
    say('');
    try {
      if (op === 'admit' && pending.current?.extra !== extra)
        pending.current = { id: p.uuid(), extra };
      else if (op !== 'admit') pending.current = undefined;
      const response = await p.send({
        booking: p.booking,
        op,
        ...(op === 'preview' ? {} : { id: pending.current?.id ?? p.uuid() }),
        ...extra,
      });
      pending.current = undefined;
      if (op === 'preview') set(response);
      else {
        set(undefined);
        say(
          op === 'admit'
            ? 'Check-in recorded. Review the stay before issuing keys.'
            : op === 'confirm'
              ? 'Reservation confirmed. Register each occupant before check-in.'
              : response.message,
        );
        p.refresh();
      }
    } catch (e) {
      set(undefined);
      say(e instanceof Error ? e.message : 'Refresh the reservation before trying again.');
    } finally {
      edit({});
      wait(false);
    }
  }
  if (busy) return [{ label: 'Rechecking admission…' }] as Control[];
  if (note) controls.push({ label: note });
  const retry = pending.current;
  if (retry) button('Retry same check-in request', () => void perform('admit', retry.extra));
  button(
    (data ? 'Refresh admission' : 'Check admission') + ' · ' + p.reference,
    () => void perform('preview'),
  );
  if (!data) return controls;
  button('Close admission', () => {
    set(undefined);
    edit({});
    say('');
  });
  const money = (v: number) => data.currency + ' ' + (v / 100).toFixed(2);
  controls.push(
    {
      label: [
        data.state,
        data.source,
        data.arrival + ' to ' + data.departure,
        data.plan,
        (data.party ?? 'Unknown') + ' guests',
        money(data.total),
      ].join(' · '),
    },
    {
      label:
        'Verified ' +
        money(data.deposit) +
        ' · Minimum ' +
        money(data.required) +
        (data.credit ? ' · Credit needed ' + money(data.credit) : ''),
    },
    { label: data.message },
  );
  if (data.arrival !== p.today) return controls;
  const accepted = !!form.accepted;
  if (data.checkin && (data.state === 'Held' || data.options.some((o) => o.canAdmit)))
    button((accepted ? '✓ ' : '○ ') + 'Guest confirms dates, party, rate and terms', () =>
      edit({ ...form, accepted: accepted ? '' : 'yes' }),
    );
  if (data.state === 'Held' && data.checkin && accepted)
    button('Confirm current hold', () => void perform('confirm', { token: data.token, accepted }));
  if (data.state !== 'Confirmed') return controls;
  if (data.checkin || data.options.some((o) => o.canApprove))
    field('evidence', 'Wait or approval evidence code');
  if (data.checkin)
    button(
      'Record wait and keep original room',
      () => void perform('wait', { token: data.token, evidence: form.evidence }),
    );
  if (data.options.some((o) => o.canApprove)) field('consent', 'Guest consent code for exception');
  if (data.options.some((o) => o.canAdmit)) {
    field('registration', 'Registration record code');
    field('guest', 'Registered lead name for verification');
  }
  for (const o of data.options) {
    const room = 'room ' + o.number;
    controls.push({
      label:
        (o.move ? 'Alternative ' : 'Reserved ') +
        room +
        ' · Arrival ' +
        o.time +
        (o.needs.length
          ? ' · ' +
            o.needs.join(' + ') +
            (o.approved ? ' approved' : ' requires independent approval')
          : ' · Released'),
    });
    const choice = { room: o.room, token: o.token };
    if (o.canApprove && !o.approved)
      button(
        'Approve exception for ' + room,
        () =>
          void perform('approve', { ...choice, evidence: form.evidence, consent: form.consent }),
      );
    if (o.canAdmit && accepted)
      button(
        'Check in to ' + room,
        () =>
          void perform('admit', {
            ...choice,
            registration: form.registration,
            guest: form.guest,
            accepted,
          }),
      );
  }
  return controls;
}
