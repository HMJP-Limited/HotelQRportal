import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { NotificationWorkspace } from './notification-layout.js';
import type { OwnerSection } from './navigation-data.js';
import './greetings.css';
type Copy = {
  subject: string;
  heading: string;
  p0: string;
  p1: string;
  p2: string;
  note: string;
  p3: string;
};
type Draft = Copy & {
  design: number;
  occasion: string;
  confirmed: boolean;
  localDate: string;
  localTime: string;
  includeInvited: boolean;
  exclude: string[];
};
type Staff = {
  id: string;
  name: string;
  email: string;
  status: string;
  unavailable: boolean;
  prefs: {
    preferred: string;
    birthday: string;
    start: string;
    birthdayOptIn: boolean;
    anniversaryOptIn: boolean;
    optOut: boolean;
    revision: number;
  };
  upcoming: { date: string; kind: string }[];
};
type Result = {
  id: string;
  userId: string | null;
  campaignId: string;
  test: boolean;
  recipient: string;
  createdAt: string;
  status: string;
};
type Data = {
  today: string;
  zone: string;
  mode: string;
  sender: string;
  reviewer: string;
  tracking: boolean;
  staff: Staff[];
  calendar: Record<string, string>[];
  confirm: string[];
  personal: string[];
  other: string[];
  christmas: Copy;
  results: Result[];
  campaigns: {
    id: string;
    content: Draft;
    status: string;
    test?: string;
    audience: { id: string; status: string; changed: boolean }[];
  }[];
};
const designs = [
  'Hotel letter',
  'Christmas Star',
  'Emerald Gift',
  'Poinsettia Letter',
  'Our Hotel Team',
  'Candlelit Table',
];
const fields: Record<keyof Copy, string> = {
  subject: 'Subject',
  heading: 'Heading',
  p0: 'Opening',
  p1: 'Message',
  p2: 'Appreciation',
  note: 'Highlighted note',
  p3: 'Closing',
};
function initial(d: Data, k: string, date: string): Draft {
  const special = d.personal.includes(k);
  const title =
    k === 'Birthday'
      ? 'Happy birthday, {{first_name}}!'
      : k === 'Work anniversary'
        ? 'Happy work anniversary, {{first_name}}!'
        : k === 'New Year'
          ? 'Happy New Year!'
          : k.startsWith('Eid')
            ? 'Eid Mubarak'
            : k === 'Ramadan'
              ? 'Ramadan Mubarak'
              : k === 'Custom'
                ? 'Thank you, team'
                : k;
  const text =
    k === 'Birthday'
      ? 'May your special day bring you joy, good health and time with those you love.'
      : k === 'Work anniversary'
        ? 'Thank you for your dedication to our guests and colleagues. Today we celebrate your time with us.'
        : d.confirm.includes(k) || k.includes('Easter') || k === 'Good Friday'
          ? 'To everyone observing ' +
            k +
            ', we wish you and your loved ones peace and time together.'
          : 'Thank you for the care you bring to every shift. Your warmth makes our guests feel at home.';
  return {
    occasion: k,
    localDate: date,
    localTime: special ? '07:00' : '08:00',
    exclude: [],
    confirmed: false,
    includeInvited: false,
    design: k === 'Christmas' ? 2 : 0,
    ...(k === 'Christmas'
      ? d.christmas
      : {
          subject: title,
          heading: title,
          p0: text,
          p1: '',
          p2: '',
          note: '',
          p3: 'With appreciation from the team at {{hotel_name}}.',
        }),
  };
}
function csv(rows: Result[]) {
  const data = [
    ['Time', 'Type', 'Masked recipient', 'Status', 'Campaign'],
    ...rows.map((r) => [
      r.createdAt,
      r.test ? 'Test' : 'Staff',
      r.recipient ?? '',
      r.status,
      r.campaignId,
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob(
      [
        data
          .map((row) =>
            row.map((v) => '"' + v.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(','),
          )
          .join('\r\n'),
      ],
      { type: 'text/csv' },
    ),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'greeting-deliveries.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function GreetingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const base = '/api/v1/greetings/' + propertyId;
  const q = useQuery({
    queryKey: ['greetings', propertyId],
    queryFn: () => ownerApi<Data>(base),
    retry: false,
    refetchInterval: 60000,
    gcTime: 0,
  });
  const [tab, change] = useState('Calendar'),
    [draft, set] = useState<Draft>(),
    [html, show] = useState(''),
    [mobile, phone] = useState(false),
    [feedback, note] = useState(''),
    [busy, wait] = useState(false),
    [person, edit] = useState<Staff>();
  const d = q.data;
  const wrap = (children: React.ReactNode) => (
    <NotificationWorkspace page="notifications/greetings" navigate={navigate}>
      {children}
    </NotificationWorkspace>
  );
  if (!d) return wrap(<p>{q.error?.message || 'Loading celebrations…'}</p>);
  const known = d.calendar
    .flatMap((c) => Object.entries(c))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .filter(([, date]) => date >= d.today);
  const pick = (k: string, date = known.find(([n]) => n === k)?.[1] || d.today) => {
    set(initial(d, k, date));
    show('');
    change('Compose');
    note('');
  };
  const patch = (v: Partial<Draft>) => {
    if (draft) set({ ...draft, ...v });
    show('');
  };
  const rule = draft && d.personal.includes(draft.occasion);
  const names = new Map(d.staff.map((u) => [u.id, u.name]));
  const send = async (path: string, body: unknown = {}, after?: () => void) => {
    if (busy) return;
    wait(true);
    note('');
    try {
      const result = await ownerApi<{ html?: string }>(base + '/' + path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (result.html) show(result.html);
      else {
        await q.refetch();
        after?.();
        note('Updated. Review the campaign status and delivery history.');
      }
    } catch (e) {
      note(e instanceof Error ? e.message : 'Request failed');
    } finally {
      wait(false);
    }
  };
  const upcoming = d.staff
    .flatMap((u) => u.upcoming.map((a) => ({ ...a, name: u.name })))
    .sort((a, b) => a.date.localeCompare(b.date));
  const frame = html && (
    <div className="gd-preview">
      <button onClick={() => phone(!mobile)}>{mobile ? 'Desktop' : 'Mobile'} preview</button>
      <button onClick={() => show('')}>Close</button>
      <iframe
        title="Email preview"
        sandbox=""
        srcDoc={html}
        style={{ width: mobile ? 390 : 700 }}
      />
    </div>
  );
  const tabs = ['Calendar', 'Compose', 'Campaigns', 'Staff', 'Delivery'];
  const people = d.staff.filter((u) => u.status === 'active' || draft?.includeInvited);
  return wrap(
    <div className="gd">
      <div className="gd-strip">
        <div>
          <b>
            {d.mode.toUpperCase()} · {d.zone}
          </b>
          <br />
          {d.sender || 'No sender configured'}
        </div>
        <button onClick={() => navigate('notifications/email')}>
          {d.tracking ? 'Brevo synced' : 'Check Brevo tracking'}
        </button>
      </div>
      <div className="gd-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              show('');
              note('');
              if (t === 'Compose' && !draft) pick(known[0]?.[0] || 'Custom');
              else change(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {feedback && <p role="status">{feedback}</p>}
      {tab === 'Calendar' && (
        <div className="gd-grid">
          <article>
            <h2>Upcoming occasions</h2>
            <p>Choose a date to start a draft. Each seasonal send needs its own approval.</p>
            {known.slice(0, Object.keys(d.calendar[0]!).length).map(([k, v]) => (
              <button className="gd-row" key={v + k} onClick={() => pick(k, v)}>
                {k}
                <span>{v}</span>
              </button>
            ))}
          </article>
          <div>
            <article>
              <h2>Next 30 days</h2>
              {upcoming.map((a) => (
                <p key={a.name + a.date + a.kind}>
                  {a.date} · {a.name} · {a.kind}
                </p>
              ))}
              {!upcoming.length && <p>No opted-in staff celebrations coming up.</p>}
              <button onClick={() => change('Staff')}>
                {d.staff.filter((u) => !u.prefs.birthday).length} missing birthdays
              </button>
            </article>
            <article>
              <h2>Confirm locally</h2>
              <p>Confirm the observance date each year before scheduling.</p>
              {d.confirm.map((k) => (
                <button key={k} onClick={() => pick(k)}>
                  {k}
                </button>
              ))}
            </article>
            <article>
              <h2>Personal and custom</h2>
              {[...d.personal, ...d.other].map((k) => (
                <button key={k} onClick={() => pick(k)}>
                  {k}
                </button>
              ))}
            </article>
          </div>
        </div>
      )}
      {tab === 'Compose' && draft && (
        <div className="gd-grid">
          <article>
            <h2>{draft.occasion}</h2>
            <label>
              Occasion
              <select value={draft.occasion} onChange={(e) => pick(e.target.value)}>
                {[...Object.keys(d.calendar[0]!), ...d.confirm, ...d.personal, ...d.other].map(
                  (k) => (
                    <option key={k}>{k}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              {rule ? 'Start date' : 'Send date'}
              <input
                type="date"
                min={d.today}
                value={draft.localDate}
                onChange={(e) => patch({ localDate: e.target.value, confirmed: false })}
              />
            </label>
            <label>
              Time · {d.zone}
              <input
                type="time"
                value={draft.localTime}
                onChange={(e) => patch({ localTime: e.target.value })}
              />
            </label>
            {d.confirm.includes(draft.occasion) && (
              <label>
                <input
                  type="checkbox"
                  checked={draft.confirmed}
                  onChange={(e) => patch({ confirmed: e.target.checked })}
                />{' '}
                I verified the local festival date.
              </label>
            )}
            <label>
              Design
              <select
                value={draft.design}
                onChange={(e) => patch({ design: Number(e.target.value) })}
              >
                {designs.slice(0, draft.occasion === 'Christmas' ? 6 : 1).map((s, i) => (
                  <option key={s} value={i}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Use {'{{first_name}}'}, {'{{hotel_name}}'}, {'{{current_year}}'}, {'{{next_year}}'} or{' '}
              {'{{years_of_service}}'}. Sample name is Ada.
            </p>
            {(Object.keys(fields) as (keyof Copy)[]).map((k) => (
              <label key={k}>
                {fields[k]}
                {k === 'subject' || k === 'heading' ? (
                  <input value={draft[k]} onChange={(e) => patch({ [k]: e.target.value })} />
                ) : (
                  <textarea
                    rows={3}
                    value={draft[k]}
                    onChange={(e) => patch({ [k]: e.target.value })}
                  />
                )}
              </label>
            ))}
          </article>
          <div>
            <article>
              <h2>{rule ? 'Private annual rule' : 'Recipients'}</h2>
              {rule ? (
                <p>
                  Each year, only active staff who opted in and match the date will receive a
                  private email. February 29 is observed on February 28 in other years.
                </p>
              ) : (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.includeInvited}
                      onChange={(e) => patch({ includeInvited: e.target.checked })}
                    />{' '}
                    Include invited staff
                  </label>
                  {people.map((u) => (
                    <label key={u.id}>
                      <input
                        type="checkbox"
                        disabled={u.unavailable}
                        checked={!u.unavailable && !draft.exclude.includes(u.id)}
                        onChange={(e) =>
                          patch({
                            exclude: e.target.checked
                              ? draft.exclude.filter((x) => x !== u.id)
                              : [...draft.exclude, u.id],
                          })
                        }
                      />{' '}
                      {u.name} · {u.email} · {u.status}
                      {u.unavailable ? ' · unavailable' : ''}
                    </label>
                  ))}
                </>
              )}
              <button disabled={busy} onClick={() => send('preview', draft)}>
                Preview email
              </button>
              <button
                className="gd-ok"
                disabled={busy}
                onClick={() =>
                  send('campaigns', draft, () => {
                    change('Campaigns');
                    show('');
                  })
                }
              >
                Save new draft
              </button>
            </article>
            {frame}
          </div>
        </div>
      )}
      {tab === 'Campaigns' && (
        <>
          <article>
            <h2>Review and approve</h2>
            <p>
              Test inbox · {d.reviewer || 'Not configured'}. Edits create a new draft. Cancel the
              previous schedule before replacing it.
            </p>
            {!d.campaigns.length && <p>No drafts yet.</p>}
            {d.campaigns.map((c) => {
              const active = c.status === 'scheduled',
                paused = c.status === 'paused',
                test = c.status === 'draft',
                annual = d.personal.includes(c.content.occasion);
              const act = (op: string) => send('campaigns/' + c.id + '/' + op);
              return (
                <div className="gd-item" key={c.id}>
                  <b>
                    {c.content.subject} · {c.status}
                  </b>
                  <p>
                    {c.content.occasion} · {c.content.localDate} {c.content.localTime} · Test{' '}
                    {c.test || 'not sent'}
                  </p>
                  {annual ? (
                    <p>Annual rule for all eligible opted-in staff, including future staff.</p>
                  ) : (
                    <details>
                      <summary>{c.audience.length} selected · Review recipients</summary>
                      {c.audience.map((a) => (
                        <p key={a.id}>
                          {names.get(a.id) || 'Removed'} ·{' '}
                          {d.staff.find((u) => u.id === a.id)?.email} · {a.status}
                          {a.changed ? ' · excluded after change' : ''}
                        </p>
                      ))}
                    </details>
                  )}
                  <button onClick={() => act('view')}>View</button>
                  <button
                    onClick={() => {
                      set(c.content);
                      change('Compose');
                      show('');
                    }}
                  >
                    Copy to edit
                  </button>
                  {test && (
                    <button
                      disabled={busy || !d.reviewer || !d.tracking || d.mode === 'preview'}
                      onClick={() =>
                        window.confirm('Send one test to ' + d.reviewer + '?') && act('test')
                      }
                    >
                      Send test
                    </button>
                  )}
                  {(paused || c.status === 'testing') && (
                    <button
                      className="gd-ok"
                      disabled={
                        busy ||
                        !d.reviewer ||
                        !d.tracking ||
                        d.mode !== 'live' ||
                        c.test !== 'delivered'
                      }
                      onClick={() =>
                        window.confirm(
                          'I reviewed the test and approve ' +
                            (annual
                              ? 'this recurring private rule'
                              : c.audience.length + ' selected recipients') +
                            ' for ' +
                            c.content.localDate +
                            ' at ' +
                            c.content.localTime +
                            ' ' +
                            d.zone +
                            '. Proceed?',
                        ) && act(paused ? 'resume' : 'approve')
                      }
                    >
                      {paused ? 'Resume' : 'Approve & schedule'}
                    </button>
                  )}
                  {active && (
                    <button disabled={busy} onClick={() => act('pause')}>
                      Pause
                    </button>
                  )}
                  {['scheduled', 'draft', 'paused', 'testing'].includes(c.status) && (
                    <button
                      disabled={busy}
                      onClick={() => window.confirm('Cancel remaining delivery?') && act('cancel')}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              );
            })}
          </article>
          {frame}
        </>
      )}
      {tab === 'Staff' && (
        <div className="gd-grid">
          <article>
            <h2>Private staff profiles</h2>
            {d.staff.map((u) => (
              <button className="gd-row" key={u.id} onClick={() => edit(u)}>
                {u.name}
                <span>
                  {u.status}
                  {!u.prefs.birthday ? ' · No birthday' : ''}
                </span>
              </button>
            ))}
          </article>
          <article>
            {person ? (
              <>
                <h2>{person.name}</h2>
                <p>{person.email}</p>
                {(['preferred', 'birthday', 'start'] as const).map((k, i) => (
                  <label key={k}>
                    {['Preferred name', 'Birthday (MM-DD, no year)', 'Employment start'][i]}
                    <input
                      type={k === 'start' ? 'date' : 'text'}
                      value={person.prefs[k]}
                      onChange={(e) =>
                        edit({ ...person, prefs: { ...person.prefs, [k]: e.target.value } })
                      }
                    />
                  </label>
                ))}
                <p>Record the employee’s choice before enabling private greetings.</p>
                {(['birthdayOptIn', 'anniversaryOptIn', 'optOut'] as const).map((k, i) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={person.prefs[k]}
                      onChange={(e) =>
                        edit({ ...person, prefs: { ...person.prefs, [k]: e.target.checked } })
                      }
                    />{' '}
                    {
                      [
                        'Birthday permission',
                        'Anniversary permission',
                        'Exclude from all greetings',
                      ][i]
                    }
                  </label>
                ))}
                <button
                  className="gd-ok"
                  disabled={busy}
                  onClick={() => send('profiles/' + person.id, person.prefs, () => edit(undefined))}
                >
                  Save preferences
                </button>
              </>
            ) : (
              <p>Select an employee to review their preferences.</p>
            )}
          </article>
        </div>
      )}
      {tab === 'Delivery' && (
        <article>
          <h2>Individual delivery history</h2>
          <button onClick={() => csv(d.results)}>Export CSV</button>{' '}
          <button onClick={() => q.refetch()}>Refresh</button>
          <p>
            Accepted means the relay queued the email. Delivered means the receiving server
            acknowledged it.
          </p>
          {[...new Set(d.results.map((r) => r.status))].map((s) => (
            <span key={s} className="gd-stat">
              {s} · {d.results.filter((r) => r.status === s).length}
            </span>
          ))}
          {d.results.map((r) => (
            <div key={r.id} className="gd-item">
              <b>
                {r.test ? 'Test' : names.get(r.userId || '') || 'Former staff'} · {r.status}
              </b>
              <p>
                {d.campaigns.find((c) => c.id === r.campaignId)?.content.subject} · {r.recipient} ·{' '}
                {new Date(r.createdAt).toLocaleString('en-GB', { timeZone: d.zone })}
              </p>
            </div>
          ))}
        </article>
      )}
    </div>,
  );
}
