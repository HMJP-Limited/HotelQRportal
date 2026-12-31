import { useEffect, useState, useRef } from 'react';
import { shiftDay, type DeskBooking } from '../../../../packages/contracts/src/reception';
export type Outbox = {
  station: () => Promise<{ proof: string; station: string }>;
  put: (key: string, text: string) => Promise<void>;
  read: (key: string) => Promise<string | null>;
  remove: (key: string, id: string) => Promise<void>;
};
type Snapshot = {
  issued: number;
  until: number;
  booking?: string;
  reference?: string;
  party?: number;
  room?: string;
  start: string;
  end: string;
  guests: number;
  draft: boolean;
  offers: { number: string; plan: string; total: number }[];
};
type History = {
  channels: string[];
  topics: string[];
  message: boolean;
  consent: boolean;
  history: {
    id: string;
    channel: string;
    status: string;
    topic?: string;
    purpose?: string;
    recorded: string;
    evidence: string;
  }[];
};
type Control = {
  label: string;
  run?: () => void;
  value?: string;
  set?: (v: string) => void;
  private?: boolean;
};
type Options = {
  property: string;
  user: string;
  today?: string;
  booking?: DeskBooking | null;
  online: boolean;
  active: boolean;
  box: Outbox;
  uuid: () => string;
  send: (path: string, body: object) => Promise<unknown>;
  refresh: () => void;
};
export function useDeskContinuity(p: Options) {
  const key = 'desk.' + p.property + '.' + p.user;
  const [notice, say] = useState(''),
    [pending, hold] = useState(false),
    [busy, wait] = useState(false);
  const [{ station, proof }, device] = useState({ station: '', proof: '' }),
    [open, toggle] = useState(false);
  const [permit, issue] = useState<{ id: string; snap: Snapshot; at: number; wall: number }>();
  const [history, show] = useState<{ booking: string; data: History }>();
  const [fields, set] = useState<Record<string, string>>({});
  const running = useRef(false);
  useEffect(() => {
    issue(undefined);
    show(undefined);
    set({});
    hold(false);
    say('');
  }, [key]);
  const [generation, wake] = useState(0);
  const path = '/staff/reception/events/' + p.property;
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => {
    if (!p.active) {
      issue(undefined);
      show(undefined);
      set({});
      toggle(false);
    }
    if (!p.online) show(undefined);
  }, [p.active, p.online]);
  useEffect(() => {
    show(undefined);
    set({});
  }, [p.booking?.id, p.online]);
  useEffect(() => {
    if (!p.property || !p.active) return;
    let live = true;
    void p.box
      .station()
      .then((v) => {
        if (live) device(v);
      })
      .catch(() => {
        if (live) say('Protected storage unavailable.');
      });
    const replay = async () => {
      if (running.current || !live) return;
      running.current = true;
      try {
        const text = await p.box.read(key);
        if (!live) return;
        hold(!!text);
        if (!text || !p.online) return;
        const entry = JSON.parse(text);
        const ack = (await latest.current.send(path, entry)) as { ok?: boolean };
        if (!ack?.ok) throw Error();
        await p.box.remove(key, entry.id);
        if (live) {
          hold(false);
          say(
            entry.kind === 'Draft'
              ? 'Enquiry recorded. Recheck before confirming.'
              : 'Emergency arrival reconciled.',
          );
          latest.current.refresh();
        }
      } catch {
        if (live)
          say(
            'Sync incomplete. Protected record retained. Check access, room and price with management.',
          );
      } finally {
        running.current = false;
      }
    };
    void replay();
    const timer = setInterval(replay, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [key, p.active, p.online, generation]);
  const controls: Control[] = [];
  const text = (label: string) => controls.push({ label });
  const action = (label: string, run: () => void) => controls.push({ label, run });
  const input = (name: string, label: string, fallback = '', secret = false) => {
    const value = fields[name] ?? fallback;
    controls.push({
      label,
      value,
      private: secret,
      set: (v) => set((old) => ({ ...old, [name]: v })),
    });
    return value.trim();
  };
  function attempt(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    say('');
    void fn()
      .catch((e) => say(e instanceof Error ? e.message : 'Review access or the selected record.'))
      .finally(() => wait(false));
  }
  const value = (name: string, v: string) => set((f) => ({ ...f, [name]: v }));
  if (!p.property || !p.active) return controls;
  if (pending)
    text('One protected record awaiting acknowledgement. Automatic retry when connected.');
  if (notice) text(notice);
  if (busy) {
    text('Checking reception request…');
    return controls;
  }
  if (p.online) {
    const b = p.booking;
    if (b) {
      const load = async () => {
        const data = (await p.send(path, { kind: 'history', booking: b.id })) as History;
        if (!Array.isArray(data.history)) throw Error('History unavailable');
        show({ booking: b.id, data });
      };
      action('Communication history · ' + b.reference, () => attempt(load));
      if (history?.booking === b.id) {
        const h = history.data;
        const channels = Array.from(new Set([...h.channels, ...h.history.map((e) => e.channel)]));
        const channel = fields.channel ?? channels[0];
        text('Booking permissions · Manual service records only. No message is sent here.');
        if (!channel) text('No approved channels. Check Guest messages in QR Admin.');
        for (const v of channels)
          action((channel === v ? 'Selected · ' : '') + v, () => value('channel', v));
        if (channel) {
          const evidence = input('evidence', 'Evidence reference • no personal details');
          for (const purpose of ['Service', 'Marketing']) {
            const last = h.history.find((e) => e.channel === channel && e.purpose === purpose);
            text(channel + ' · ' + purpose + ' · ' + (last?.status ?? 'Unknown'));
            const save = (data: object) =>
              attempt(async () => {
                await p.send(path, {
                  id: p.uuid(),
                  booking: b.id,
                  channel,
                  previous: last?.id ?? null,
                  evidence,
                  ...data,
                });
                value('evidence', '');
                await load();
              });
            if (h.consent) {
              if (h.channels.includes(channel))
                action('Grant ' + purpose.toLowerCase(), () =>
                  save({ kind: 'Consent', purpose, status: 'Granted' }),
                );
              action('Withdraw ' + purpose.toLowerCase(), () =>
                save({ kind: 'Consent', purpose, status: 'Withdrawn' }),
              );
            }
            if (purpose === 'Service' && h.message && h.channels.includes(channel)) {
              for (const topic of h.topics)
                action('Select topic · ' + topic, () => value('topic', topic));
              const topic = fields.topic;
              if (topic && h.topics.includes(topic))
                for (const status of last?.status === 'Granted'
                  ? ['Received', 'Sent', 'Failed']
                  : ['Received'])
                  action('Log ' + topic + ' · ' + status, () =>
                    save({ kind: 'Message', topic, status }),
                  );
            }
          }
        }
        for (const e of h.history)
          text([e.recorded, e.channel, e.purpose || e.topic, e.status, e.evidence].join(' · '));
      }
    }
    action(open ? 'Close offline preparation' : 'Prepare offline access', () => toggle(!open));
    if (open && station && !pending) {
      text(
        'Station ' +
          station +
          ' · Requires hotel approval and an active shift. Keep this desk open.',
      );
      const start = input('start', 'Availability from', p.today),
        end = input('end', 'Availability until', p.today ? shiftDay(p.today, 1) : ''),
        guests = input('guests', 'Party size', '1');
      function prepare(booking?: string) {
        attempt(async () => {
          if (!start || !end) throw Error('Enter both dates.');
          const id = p.uuid(),
            at = performance.now(),
            wall = Date.now();
          const snap = (await p.send(path, {
            kind: 'Prepare',
            id,
            station,
            proof,
            booking,
            start,
            end,
            guests: Number(guests),
          })) as Snapshot;
          if (!snap.issued) throw Error('Cannot prepare offline access.');
          if (latest.current.active) issue({ id, snap, at, wall });
        });
      }
      if (!permit?.snap.booking) {
        action('Cache availability', () => prepare());
        if (b?.state === 'Confirmed' && b.arrival === p.today)
          action('Reserve exclusively for emergency arrival · ' + b.reference, () => prepare(b.id));
      }
    }
  }
  if (!permit) return controls;
  const a = permit.snap;
  const timestamp = () =>
    a.issued + Math.max(performance.now() - permit.at, Date.now() - permit.wall);
  if (timestamp() > a.until) {
    text('Offline access expired. Management must reconcile any exclusive room.');
    action('Clear expired availability', () => issue(undefined));
    return controls;
  }
  text(
    'Snapshot ' +
      new Date(a.issued).toISOString() +
      ' · Valid until ' +
      new Date(a.until).toISOString(),
  );
  if (a.booking)
    text(
      'Exclusive room ' +
        a.room +
        ' · ' +
        a.reference +
        ' · ' +
        a.party +
        ' guest(s). Never release on timeout. Verify room, identity and signed registration in person.',
    );
  if (p.online || pending) return controls;
  text(
    'Offline · Availability may have changed. No payments or confirmations. ' +
      a.start +
      ' to ' +
      a.end +
      ' · ' +
      a.guests +
      ' guest(s)',
  );
  function queue(data: object) {
    attempt(async () => {
      const captured = Math.floor(timestamp());
      if (captured > a.until || !latest.current.active || latest.current.online)
        throw Error('Recheck connection and access.');
      await p.box.put(
        key,
        JSON.stringify({ ...data, id: p.uuid(), station, proof, permit: permit!.id, captured }),
      );
      hold(true);
      set({});
      issue(undefined);
      wake((n) => n + 1);
    });
  }
  const valid = (v: string) => /^[A-Za-z][A-Za-z0-9._/-]{1,63}$/.test(v);
  if (a.booking) {
    const guest = input('guest', 'Registered guest name', '', true),
      registration = input('registration', 'Verified registration reference');
    if (guest && guest.length <= 120 && valid(registration))
      action('Record verified emergency admission', () =>
        queue({ kind: 'Admit', guest, registration }),
      );
  } else {
    const reference = a.draft ? input('reference', 'Provisional walk-in reference') : '',
      contactRef = a.draft ? input('contact', 'Guest record code') : '',
      termsRef = a.draft ? input('terms', 'Terms reference') : '';
    if (a.draft)
      text('Enter record codes beginning with a letter. Only an enquiry will be created.');
    a.offers.forEach((o, index) => {
      const label = o.number + ' · ' + o.plan + ' · ₦' + (o.total / 100).toLocaleString('en-NG');
      if (a.draft && [reference, contactRef, termsRef].every(valid))
        action('Save provisional enquiry · ' + label, () =>
          queue({ kind: 'Draft', index, reference, contactRef, termsRef }),
        );
      else text(label);
    });
  }
  return controls;
}
