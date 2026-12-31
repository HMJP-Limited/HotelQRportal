import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GreetingTask } from '@hotelqr/contracts';
export type GreetingRequest = <T>(path: string, init?: RequestInit) => Promise<T>;
import './greetings.css';
import { GreetingCard } from './greeting-card.js';
type Copy = {
  subject: string;
  heading: string;
  p0: string;
  p1: string;
  p2: string;
  note: string;
  p3: string;
};
type Group = 'staff' | 'guests' | 'loyalty';
const groups = { staff: 'Staff', guests: 'All opted-in guests', loyalty: 'Loyalty members only' };
type Draft = Copy & {
  audienceType: Group;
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
  rights: GreetingTask[];
  today: string;
  zone: string;
  mode: string;
  sender: string;
  reviewer: string;
  tracking: boolean;
  staff: Staff[];
  contacts: (Pick<Staff, 'name' | 'email' | 'id' | 'status' | 'unavailable'> & {
    memberCode: string;
    grantedAt: string;
    evidence: string;
  })[];
  guestLinksReady: boolean;
  calendar: Record<string, string>[];
  confirm: string[];
  personal: string[];
  other: string[];
  christmas: Copy;
  results: Result[];
  campaigns: {
    count: number;
    canApprove: boolean;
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
    audienceType: 'staff',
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
function guestCopy(k: string): Copy {
  const heading =
    k === 'Christmas'
      ? 'Merry Christmas'
      : k === 'New Year'
        ? 'Happy New Year'
        : k === 'Easter'
          ? 'Happy Easter'
          : k.startsWith('Eid')
            ? 'Eid Mubarak'
            : k === 'Ramadan'
              ? 'Ramadan Mubarak'
              : k === 'Custom'
                ? 'A warm welcome'
                : k;
  return {
    subject: heading + ' from {{hotel_name}}',
    heading,
    p0: 'Dear {{first_name}},',
    p1: 'Thank you for making our hotel part of your story. It’s always a pleasure to welcome you.',
    p2:
      k === 'Christmas'
        ? 'May your table be full, your guests stay a little longer and your hearts be light.'
        : 'Wishing you moments of peace, good company and many reasons to smile.',
    note: '',
    p3: 'We look forward to welcoming you again at {{hotel_name}}.',
  };
}
function csv(rows: Result[], campaigns: Data['campaigns']) {
  const data = [
    ['Time', 'Type', 'Masked recipient', 'Status', 'Campaign', 'Audience', 'Occasion'],
    ...rows.map((r) => [
      r.createdAt,
      r.test ? 'Test' : 'Recipient',
      r.recipient ?? '',
      r.status,
      r.campaignId,
      campaigns.find((c) => c.id === r.campaignId)?.content.audienceType || 'staff',
      campaigns.find((c) => c.id === r.campaignId)?.content.occasion || '',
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
export function GreetingsWorkspace({
  propertyId,
  request: ownerApi,
  settings,
  userId,
}: {
  propertyId: string;
  request: GreetingRequest;
  settings?: () => void;
  userId?: string;
}) {
  const base = '/api/v1/greetings/' + propertyId;
  const q = useQuery({
    queryKey: ['greetings', propertyId, userId],
    queryFn: () => ownerApi<Data>(base),
    retry: false,
    refetchInterval: 60000,
    gcTime: 0,
  });
  const [selected, change] = useState(''),
    [source, revise] = useState(''),
    [draft, set] = useState<Draft>(),
    [html, show] = useState(''),
    [mobile, phone] = useState(false),
    [feedback, note] = useState(''),
    [busy, wait] = useState(false),
    [person, edit] = useState<Staff>();
  const [filter, filterBy] = useState(''),
    [receipt, byReceipt] = useState(''),
    [kind, byKind] = useState('all');
  const [syncing, sync] = useState(false);
  const d = q.data;
  if (!d || q.isError) return <p>{q.error?.message || 'Loading celebrations…'}</p>;
  const has = (task: GreetingTask) => d.rights.includes(task);
  const start = has('greetings.create') || has('greetings.templates');
  const campaigns =
    start ||
    has('greetings.edit') ||
    has('greetings.approve') ||
    has('greetings.control') ||
    has('greetings.test') ||
    has('greetings.schedule') ||
    has('greetings.automation');
  const deliveries = d.results.filter(
    (r) =>
      (!filter || r.campaignId === filter) && (kind === 'all' || (kind === 'tests') === r.test),
  );
  const matching = deliveries.filter((r) => !receipt || r.status === receipt);
  const syncReceipts = async () => {
    sync(true);
    try {
      const status = await ownerApi<{ error: string | null }>(base + '/refresh', {
        method: 'POST',
      });
      await q.refetch();
      note(status.error || 'Brevo events refreshed.');
    } catch (e) {
      note(e instanceof Error ? e.message : 'Check the Brevo connection.');
    } finally {
      sync(false);
    }
  };
  const known = d.calendar
    .flatMap((c) => Object.entries(c))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .filter(([, date]) => date >= d.today);
  const pick = (k: string, date = known.find(([n]) => n === k)?.[1] || d.today) => {
    revise('');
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
  const contacts = d.contacts || [];
  const directory = [...d.staff, ...contacts];
  const names = new Map(directory.map((u) => [u.id, u.name]));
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
  const tabs = [
    (start || has('greetings.view') || has('greetings.calendar')) && 'Calendar',
    (start || (source && has('greetings.edit'))) && 'Compose',
    campaigns && 'Campaigns',
    has('greetings.staff') && 'Staff',
    (has('greetings.contacts') || has('greetings.consent')) && 'Guests',
    has('greetings.cards') && 'Share cards',
    (has('greetings.reports') || has('greetings.export') || has('greetings.settings')) &&
      'Delivery',
  ].filter((t): t is string => !!t);
  const tab = tabs.includes(selected) ? selected : tabs[0];
  const external = draft?.audienceType && draft.audienceType !== 'staff';
  const people = external
    ? contacts.filter((c) => draft.audienceType === 'guests' || c.status === 'loyalty')
    : d.staff.filter((u) => u.status === 'active' || draft?.includeInvited);
  return (
    <div className="gd">
      <div className="gd-strip">
        <div>
          <b>
            {d.mode.toUpperCase()} · {d.zone}
          </b>
          <br />
          {has('greetings.settings')
            ? d.sender || 'No sender configured'
            : 'Greetings & Celebrations'}
        </div>
        {settings && has('greetings.settings') && (
          <button onClick={settings}>{d.tracking ? 'Brevo synced' : 'Check Brevo tracking'}</button>
        )}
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
            <p>
              {start
                ? 'Choose a date to start a draft. Each seasonal send needs its own approval.'
                : 'Hotel observances and seasonal dates'}
            </p>
            {known.slice(0, Object.keys(d.calendar[0]!).length).map(([k, v]) => (
              <button className="gd-row" disabled={!start} key={v + k} onClick={() => pick(k, v)}>
                {k}
                <span>{v}</span>
              </button>
            ))}
          </article>
          <div>
            {has('greetings.staff') && (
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
            )}
            <article>
              <h2>Confirm locally</h2>
              <p>Confirm the observance date each year before scheduling.</p>
              {d.confirm.map((k) => (
                <button
                  disabled={!start || !has('greetings.calendar')}
                  key={k}
                  onClick={() => pick(k)}
                >
                  {k}
                </button>
              ))}
            </article>
            <article>
              <h2>Personal and custom</h2>
              {[...d.personal, ...d.other].map((k) => (
                <button
                  disabled={!start || (d.personal.includes(k) && !has('greetings.automation'))}
                  key={k}
                  onClick={() => pick(k)}
                >
                  {k}
                </button>
              ))}
            </article>
          </div>
        </div>
      )}
      {tab === 'Guests' && (
        <div className="gd-grid">
          <article>
            <h2>Guest email permission</h2>
            <p>
              Record explicit permission for seasonal emails. Order notifications and loyalty
              membership do not count as permission.
            </p>
            {!d.guestLinksReady && (
              <p role="status">
                Configure the public guest website to enable unsubscribe links before scheduling.
              </p>
            )}
            {has('greetings.contacts') && has('greetings.consent') && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const v = new FormData(form);
                  send(
                    'contacts',
                    {
                      name: v.get('name'),
                      email: v.get('email'),
                      memberCode: v.get('memberCode'),
                      evidence: v.get('evidence'),
                      permission: v.has('permission'),
                    },
                    () => form.reset(),
                  );
                }}
              >
                <label>
                  Guest name
                  <input name="name" required maxLength={90} />
                </label>
                <label>
                  Email address
                  <input name="email" type="email" required maxLength={254} />
                </label>
                <label>
                  Loyalty member code (optional)
                  <input name="memberCode" maxLength={60} />
                </label>
                <label>
                  Permission source and date
                  <input
                    name="evidence"
                    required
                    minLength={5}
                    maxLength={180}
                    placeholder="Signed guest form, 28 Dec 2026"
                  />
                </label>
                <label>
                  <input name="permission" type="checkbox" required /> This guest agreed to receive
                  hotel greeting emails.
                </label>
                <button className="gd-ok" disabled={busy}>
                  Record permission
                </button>
              </form>
            )}
          </article>
          <article>
            <h2>Guest directory · {contacts.length}</h2>
            <p>
              Withdrawing permission removes contact details and blocks future enrollment of that
              email.
            </p>
            {contacts.map((c) => (
              <div key={c.id} className="gd-item">
                <b>
                  {c.name} · {c.status}
                </b>
                <p>
                  {c.email} {c.memberCode} {c.unavailable ? ' · unavailable' : ''}
                </p>
                <p>
                  {c.evidence} · Recorded {new Date(c.grantedAt).toLocaleDateString('en-GB')}
                </p>
                {has('greetings.consent') && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      window.confirm(
                        'Withdraw permission and remove ' +
                          c.name +
                          ' from future guest greetings?',
                      ) && send('contacts/' + c.id + '/withdraw')
                    }
                  >
                    Withdraw permission
                  </button>
                )}
              </div>
            ))}
          </article>
        </div>
      )}
      {tab === 'Share cards' && (
        <GreetingCard
          request={ownerApi}
          key={propertyId}
          base={base}
          occasions={[...Object.keys(d.calendar[0]!), ...d.confirm, ...d.personal, ...d.other]}
        />
      )}
      {tab === 'Compose' && draft && (
        <div className="gd-grid">
          <article>
            <h2>{draft.occasion}</h2>
            {!rule && draft.occasion !== 'Staff recognition' && (
              <label>
                Audience
                <select
                  disabled={!!source}
                  value={draft.audienceType || 'staff'}
                  onChange={(e) => {
                    const group = e.target.value as Group;
                    if (
                      (group === 'staff') !== !external &&
                      !window.confirm(
                        'Replace the message with wording for the new audience and clear selections?',
                      )
                    )
                      return;
                    const fresh = initial(d, draft.occasion, draft.localDate);
                    patch({
                      ...(group === 'staff' ? fresh : external ? {} : guestCopy(draft.occasion)),
                      localTime: draft.localTime,
                      confirmed: draft.confirmed,
                      audienceType: group,
                      exclude: [],
                      includeInvited: false,
                    });
                  }}
                >
                  {Object.entries(groups).map(([value, title]) => (
                    <option key={value} value={value}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Occasion
              <select
                disabled={!!source}
                value={draft.occasion}
                onChange={(e) => {
                  const k = e.target.value;
                  if (external && (d.personal.includes(k) || k === 'Staff recognition')) {
                    if (!window.confirm('This occasion is staff only. Switch to staff?')) return;
                  }
                  pick(k);
                  if (external && !d.personal.includes(k) && k !== 'Staff recognition')
                    set(
                      (old) => old && { ...old, ...guestCopy(k), audienceType: draft.audienceType },
                    );
                }}
              >
                {[...Object.keys(d.calendar[0]!), ...d.confirm, ...d.personal, ...d.other].map(
                  (k) => (
                    <option
                      disabled={
                        (d.personal.includes(k) && !has('greetings.automation')) ||
                        (d.confirm.includes(k) && !has('greetings.calendar'))
                      }
                      key={k}
                    >
                      {k}
                    </option>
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
                  {external ? (
                    <p>
                      Only contacts with recorded email permission are listed. An unsubscribe link
                      is included automatically.{' '}
                      {!d.guestLinksReady && 'Guest website configuration required.'}
                    </p>
                  ) : (
                    <label>
                      <input
                        type="checkbox"
                        checked={draft.includeInvited}
                        onChange={(e) => patch({ includeInvited: e.target.checked })}
                      />{' '}
                      Include invited staff
                    </label>
                  )}
                  {!(external ? has('greetings.contacts') : has('greetings.staff')) && (
                    <p>
                      All eligible recipients in this audience are included. Individual details
                      require directory access. Revisions retain existing exclusions.
                    </p>
                  )}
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
              {has('greetings.templates') && (
                <button
                  disabled={busy}
                  onClick={() => send('templates', draft, () => change('Campaigns'))}
                >
                  Save template
                </button>
              )}
              {(source ? has('greetings.edit') : has('greetings.create')) && (
                <button
                  className="gd-ok"

                  disabled={busy || !!(external && !d.guestLinksReady)}
                  onClick={() =>
                    send(source ? 'revisions/' + source : 'campaigns', draft, () => {
                      change('Campaigns');
                      show('');
                    })
                  }
                >
                  Save new draft
                </button>
              )}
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
              {has('greetings.test') && 'Test inbox · ' + (d.reviewer || 'Not configured') + '.'}{' '}
              Edits create a new draft. Cancel the previous schedule before replacing it.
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
                    {groups[c.content.audienceType || 'staff']} · {c.content.occasion} ·{' '}
                    {c.content.localDate} {c.content.localTime} · Test {c.test || 'not sent'}
                  </p>
                  {annual ? (
                    <p>Annual rule for all eligible opted-in staff, including future staff.</p>
                  ) : !c.audience.length ? (
                    <p>{c.count} selected</p>
                  ) : (
                    <details>
                      <summary>{c.audience.length} selected · Review recipients</summary>
                      {c.audience.map((a) => (
                        <p key={a.id}>
                          {names.get(a.id) || 'Removed'} ·{' '}
                          {directory.find((u) => u.id === a.id)?.email} · {a.status}
                          {a.changed ? ' · excluded after change' : ''}
                        </p>
                      ))}
                    </details>
                  )}
                  <button onClick={() => act('view')}>View</button>
                  {has('greetings.reports') && (
                    <button
                      onClick={() => {
                        filterBy(c.id);
                        byReceipt('');
                        byKind('all');
                        change('Delivery');
                        show('');
                      }}
                    >
                      Delivery report
                    </button>
                  )}
                  {(!annual || has('greetings.automation')) &&
                    (!d.confirm.includes(c.content.occasion) || has('greetings.calendar')) &&
                    (c.status === 'template' ? start : has('greetings.edit')) && (
                      <button
                        onClick={() => {
                          revise(c.status === 'template' ? '' : c.id);
                          set({ ...c.content, confirmed: false });
                          change('Compose');
                          show('');
                        }}
                      >
                        {c.status === 'template' ? 'Use template' : 'Copy to edit'}
                      </button>
                    )}
                  {has('greetings.test') && test && (
                    <button
                      disabled={busy || !d.reviewer || !d.tracking || d.mode === 'preview'}
                      onClick={() =>
                        window.confirm('Send one test to ' + d.reviewer + '?') && act('test')
                      }
                    >
                      Send test
                    </button>
                  )}
                  {c.status === 'approved' &&
                    has('greetings.schedule') &&
                    (!annual || has('greetings.automation')) && (
                      <button
                        disabled={busy || d.mode !== 'live'}
                        onClick={() =>
                          window.confirm('Schedule this approved campaign?') && act('schedule')
                        }
                      >
                        Schedule
                      </button>
                    )}
                  {(!annual || has('greetings.automation')) &&
                    ((paused && has('greetings.control')) ||
                      (c.status === 'testing' && has('greetings.approve') && c.canApprove)) && (
                      <button
                        className="gd-ok"
                        disabled={
                          busy || !d.tracking || d.mode !== 'live' || c.test !== 'delivered'
                        }
                        onClick={() =>
                          window.confirm(
                            'I reviewed the test and approve ' +
                              (annual
                                ? 'this recurring private rule'
                                : c.count + ' selected recipients') +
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
                        {paused
                          ? 'Resume'
                          : has('greetings.schedule')
                            ? 'Approve & schedule'
                            : 'Approve'}
                      </button>
                    )}
                  {has('greetings.control') && active && (
                    <button disabled={busy} onClick={() => act('pause')}>
                      Pause
                    </button>
                  )}
                  {has('greetings.control') &&
                    ['approved', 'scheduled', 'draft', 'paused', 'testing'].includes(c.status) && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          window.confirm('Cancel remaining delivery?') && act('cancel')
                        }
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
          <h2>Delivery</h2>
          {has('greetings.settings') && (
            <p>
              Sender · {d.sender} · Reviewer · {d.reviewer} ·{' '}
              {d.tracking ? 'Tracking connected' : 'Check tracking configuration'}
            </p>
          )}
          {has('greetings.reports') && (
            <>
              <h3>Individual delivery history</h3>
              <div className="gd-filters">
                <label>
                  Campaign
                  <select
                    value={filter}
                    onChange={(e) => {
                      filterBy(e.target.value);
                      byReceipt('');
                    }}
                  >
                    <option value="">All campaigns</option>
                    {d.campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.content.localDate} · {c.content.subject} · {c.id.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Message type
                  <select
                    value={kind}
                    onChange={(e) => {
                      byKind(e.target.value);
                      byReceipt('');
                    }}
                  >
                    <option value="all">All messages</option>
                    <option value="tests">Tests only</option>
                    <option value="recipients">Recipients only</option>
                  </select>
                </label>
              </div>
            </>
          )}
          {has('greetings.export') && (
            <button
              onClick={async () => {
                try {
                  const rows = await ownerApi<Result[]>(base + '/export');
                  csv(
                    has('greetings.reports')
                      ? rows.filter((r) => matching.some((m) => m.id === r.id))
                      : rows,
                    d.campaigns,
                  );
                } catch {
                  note('Unable to export delivery results.');
                }
              }}
            >
              Export CSV ({matching.length})
            </button>
          )}{' '}
          {has('greetings.settings') && (
            <button disabled={syncing} onClick={syncReceipts}>
              {syncing ? 'Checking…' : 'Sync Brevo events'}
            </button>
          )}
          {has('greetings.reports') && (
            <>
              {' '}
              <button onClick={() => q.refetch()}>Refresh</button>
              <p>
                Accepted means the relay queued the email. Delivered means the receiving server
                acknowledged it.
              </p>
              <button aria-pressed={!receipt} onClick={() => byReceipt('')}>
                All · {deliveries.length}
              </button>
              {[...new Set(deliveries.map((r) => r.status))].map((s) => (
                <button key={s} aria-pressed={receipt === s} onClick={() => byReceipt(s)}>
                  {s} · {deliveries.filter((r) => r.status === s).length}
                </button>
              ))}
              {!matching.length && <p>No matching deliveries.</p>}
              {matching.map((r) => (
                <div key={r.id} className="gd-item">
                  <b>
                    {r.test ? 'Test' : names.get(r.userId || '') || 'Removed recipient'} ·{' '}
                    {r.status}
                  </b>
                  <p>
                    {d.campaigns.find((c) => c.id === r.campaignId)?.content.subject} ·{' '}
                    {r.recipient} ·{' '}
                    {new Date(r.createdAt).toLocaleString('en-GB', { timeZone: d.zone })}
                  </p>
                </div>
              ))}
            </>
          )}{' '}
        </article>
      )}
    </div>
  );
}
