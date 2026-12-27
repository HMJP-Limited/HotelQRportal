import { ShiftDutyAdmin } from './shift-duty.js';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Clock3, Plus, Trash2, Save, History, CalendarDays } from 'lucide-react';
import { ownerApi } from '../api.js';
import { AccessPage, type AccessNavigation } from './access-ui.js';
import { useSettingsGuard } from './settings-studio.js';
import './shift-management.css';

type Template = { id: string; name: string; from: string; to: string; endDays?: number };
type Rule = {
  person: string | null;
  outlet: string | null;
  role: string | null;
  days: number[];
  from: string | null;
  until: string | null;
  alternate: boolean;
  slots: string[];
};
type ReportPeriod = { from: string; to: string; endDays: number };
type Reporting = {
  baseline: ReportPeriod;
  template?: string;
  staff: { user: string; period: ReportPeriod; template?: string }[];
};
type Plan = {
  enabled: boolean;
  templates: Template[];
  baseline: string;
  rules: Rule[];
  reporting?: Reporting;
};
type Data = {
  today: string;
  zone: string;
  name: string;
  revision: number;
  settings: Plan;
  effective?: string;
  active: boolean;
  systemTemplateIds: string[];
  rows: { user: string; outlet: string; name: string; roles: string[] }[];
  outlets: { id: string; name: string }[];
  history: {
    published: string;
    effective: string;
    revision: number;
    reason: string;
    publisher: string;
    settings: Plan;
  }[];
};
const defaultReporting: Reporting = {
  baseline: { from: '08:00', to: '11:00', endDays: 1 },
  staff: [],
};
const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const blank: Rule = {
  person: null,
  outlet: null,
  role: null,
  days: [1, 2, 3, 4, 5, 6, 7],
  from: null,
  until: null,
  alternate: false,
  slots: [],
};
const flip = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((v) => v !== x) : [...xs, x]);
const periodFor = (t: Pick<Template, 'from' | 'to' | 'endDays'>) => ({
  from: t.from,
  to: t.to,
  endDays: t.endDays ?? Number(t.to < t.from),
});
const endLabel = (days: number) =>
  days === 0 ? 'Same day' : days === 1 ? 'Next day' : days + ' days later';
const time = (t: Pick<Template, 'from' | 'to' | 'endDays'>) => {
  const { from, to, endDays } = periodFor(t);
  return (
    from + ' – ' + to + (endDays ? ' (+' + endDays + (endDays === 1 ? ' day)' : ' days)') : '')
  );
};
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export function ShiftManagement({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: AccessNavigation;
}) {
  const path = '/api/v1/admin/properties/' + propertyId + '/shift-plan';
  const client = useQueryClient();
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Data>(path),
    enabled: !!propertyId,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <AccessPage
      title="Shift Management"
      section="access/shifts"
      navigate={navigate}
      description="Set working hours and Daily Summary periods for the hotel and its staff."
    >
      {q.data ? (
        <Editor
          key={q.data.revision}
          data={q.data}
          path={path}
          saved={(next) => client.setQueryData([path], next)}
        />
      ) : q.isError ? (
        <p role="alert">
          {q.error.message} <button onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : (
        <p>Loading schedule…</p>
      )}
    </AccessPage>
  );
}
function Editor({ data: d, path, saved }: { data: Data; path: string; saved: (d: Data) => void }) {
  const [p, set] = useState(d.settings),
    [date, when] = useState(d.effective && d.effective > d.today ? d.effective : d.today),
    [reason, explain] = useState(''),
    [tab, view] = useState('Templates'),
    [editor, edit] = useState<number | null>(null),
    [rule, change] = useState(blank),
    [bulk, choose] = useState<string[]>([]),
    [filter, search] = useState('');
  const save = useMutation({
    mutationFn: () =>
      ownerApi<Data>(path, {
        method: 'PUT',
        body: JSON.stringify({ revision: d.revision, effective: date, reason, settings: p }),
      }),
    onSuccess: saved,
  });
  const dirty =
    JSON.stringify(p) !== JSON.stringify(d.settings) ||
    date !== (d.effective && d.effective > d.today ? d.effective : d.today);
  useSettingsGuard(dirty || editor !== null, save.isPending);
  const people = new Map(d.rows.map((r) => [r.user, r.name]));
  const roles = [
    ...new Set(
      d.rows.filter((r) => !rule.outlet || rule.outlet === r.outlet).flatMap((r) => r.roles),
    ),
  ].sort();
  function alter(id: string, v: Partial<Template>) {
    const templates = p.templates.map((t) => (t.id === id ? { ...t, ...v } : t));
    const period = periodFor(templates.find((t) => t.id === id)!);
    const reporting = p.reporting && {
      ...p.reporting,
      baseline: p.reporting.template === id ? period : p.reporting.baseline,
      staff: p.reporting.staff.map((row) => (row.template === id ? { ...row, period } : row)),
    };
    set({ ...p, templates, reporting });
  }
  function selectDefault(id: string) {
    const baseline = periodFor(p.templates.find((t) => t.id === id)!);
    set({
      ...p,
      baseline: id,
      reporting: { ...(p.reporting ?? defaultReporting), baseline, template: id },
    });
  }
  const pool = [...people].filter(([id]) =>
    d.rows.some(
      (t) =>
        t.user === id &&
        (!rule.outlet || rule.outlet === t.outlet) &&
        (!rule.role || t.roles.includes(rule.role)),
    ),
  );
  function clear() {
    edit(null);
    change(blank);
    choose([]);
    search('');
  }
  function add() {
    const rules = p.rules.slice();
    const list = (bulk.length ? bulk : [null]).map((person) => ({ ...rule, person }));
    if (editor === -1) rules.push(...list);
    else if (editor !== null) rules.splice(editor, 1, ...list);
    set({ ...p, rules });
    clear();
  }
  const invalid = p.templates.some((t) => {
    const { from, to, endDays } = periodFor(t);
    const duration = minutes(to) - minutes(from) + endDays * 1440;
    return !t.name.trim() || !t.from || !t.to || duration < 15 || duration > 4320;
  });
  const label = (r: Rule) =>
    [
      r.person ? (people.get(r.person) ?? 'Former staff member') : '',
      r.outlet ? (d.outlets.find((o) => o.id === r.outlet)?.name ?? 'Inactive outlet') : '',
      r.role?.replaceAll('_', ' '),
    ]
      .filter(Boolean)
      .join(' · ') || 'Whole hotel';
  return (
    <div className="hq-roster">
      <div className="hq-roster-status">
        <CalendarClock size={26} />
        <div>
          <strong>{d.name}</strong>
          <small>
            {d.zone} · {d.today} ·{' '}
            {d.revision
              ? 'Published revision ' + d.revision + ' · Effective ' + d.effective
              : 'No published schedule'}
          </small>
        </div>
        <b>{d.active ? 'Active today' : 'Inactive today'}</b>
      </div>
      <fieldset disabled={save.isPending}>
        <section>
          <div className="hq-roster-grid">
            <label className="hq-roster-check">
              <input
                type="checkbox"
                checked={p.enabled}
                onChange={(e) => set({ ...p, enabled: e.target.checked })}
              />
              Enable scheduled shifts
            </label>
            <label>
              Hotel default
              <select value={p.baseline} onChange={(e) => selectDefault(e.target.value)}>
                {p.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {time(t)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Effective from
              <input
                type="date"
                min={d.today}
                value={date}
                onChange={(e) => when(e.target.value)}
              />
            </label>
          </div>
          <small>
            The hotel default applies to scheduled shifts and Daily Summary. Dates follow the shift
            start. Extended shifts repeat every two or three days to avoid overlapping themselves.
          </small>
        </section>
        <nav>
          {['Templates', 'Schedules', 'Daily Summary', 'Preview', 'History', 'Shift activity'].map(
            (name, i) => {
              const Icon = [Clock3, CalendarDays, Clock3, CalendarClock, History, Clock3][i]!;
              return (
                <button
                  key={name}
                  aria-pressed={name === tab}
                  disabled={editor !== null && tab !== name}
                  onClick={() => view(name)}
                >
                  <Icon size={16} />
                  {name} {i === 1 ? p.rules.length : ''}
                </button>
              );
            },
          )}
        </nav>
        {tab === 'Shift activity' && <ShiftDutyAdmin plan={path} today={d.today} />}
        {tab === 'Templates' && (
          <section>
            <div className="hq-roster-line">
              <h2>Shift templates</h2>
              <button
                disabled={p.templates.length >= 60}
                onClick={() =>
                  set({
                    ...p,
                    templates: [
                      ...p.templates,
                      { name: 'New shift', id: crypto.randomUUID(), from: '08:00', to: '16:00' },
                    ],
                  })
                }
              >
                <Plus size={16} />
                Add template
              </button>
            </div>
            {p.templates.map((t, i) => {
              const locked = d.systemTemplateIds?.includes(t.id);
              const used =
                p.baseline === t.id ||
                p.reporting?.template === t.id ||
                p.reporting?.staff.some((r) => r.template === t.id) ||
                p.rules.some((r) => r.slots.includes(t.id));
              return (
                <div className="hq-roster-template" key={t.id}>
                  <label>
                    Shift name
                    <input
                      maxLength={48}
                      value={t.name}
                      readOnly={locked}
                      onChange={(e) => alter(t.id, { name: e.target.value })}
                    />
                  </label>
                  <label>
                    Start
                    <input
                      type="time"
                      value={t.from}
                      readOnly={locked}
                      onChange={(e) => alter(t.id, { from: e.target.value })}
                    />
                  </label>
                  <label>
                    End
                    <input
                      type="time"
                      value={t.to}
                      readOnly={locked}
                      onChange={(e) => alter(t.id, { to: e.target.value })}
                    />
                  </label>
                  <label>
                    End date
                    <select
                      disabled={locked}
                      value={periodFor(t).endDays}
                      onChange={(e) => alter(t.id, { endDays: Number(e.target.value) })}
                    >
                      {[0, 1, 2, 3].map((days) => (
                        <option key={days} value={days}>
                          {endLabel(days)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>
                    {locked ? 'System template' : 'Custom template'}
                    {p.baseline === t.id ? ' · Default' : used ? ' · In use' : ''}
                  </small>
                  {!locked && (
                    <button
                      disabled={used}
                      aria-label={'Remove shift ' + (i + 1)}
                      title={used ? 'Change assignments before removing' : 'Remove template'}
                      onClick={() => set({ ...p, templates: p.templates.filter((x) => x !== t) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              );
            })}
            {invalid && (
              <p role="alert">Enter a name and different start and end times for each shift.</p>
            )}
          </section>
        )}
        {tab === 'Schedules' && (
          <section>
            <div className="hq-roster-line">
              <h2>Schedules &amp; exceptions</h2>
              <button
                disabled={editor !== null}
                onClick={() => {
                  clear();
                  edit(-1);
                  change({ ...blank, slots: [p.baseline] });
                }}
              >
                <Plus size={16} />
                Add schedule
              </button>
            </div>
            <p>
              Single-date exceptions take priority, followed by individual staff, outlet and role
              schedules. Everyone else follows the hotel default.
            </p>
            {editor !== null && (
              <div className="hq-roster-editor">
                <h3>{editor === -1 ? 'New schedule' : 'Edit schedule'}</h3>
                <div className="hq-roster-grid">
                  <label>
                    Outlet
                    <select
                      value={rule.outlet ?? ''}
                      onChange={(e) => {
                        change({ ...rule, outlet: e.target.value || null, role: null });
                        choose([]);
                      }}
                    >
                      <option value="">All assigned outlets</option>
                      {d.outlets.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Role
                    <select
                      value={rule.role ?? ''}
                      onChange={(e) => {
                        change({ ...rule, role: e.target.value || null });
                        choose([]);
                      }}
                    >
                      <option value="">All roles</option>
                      {roles.map((r) => (
                        <option key={r} value={r}>
                          {r.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Staff scope
                    <select
                      value={rule.person ? 'selected' : 'all'}
                      onChange={(e) => {
                        change({
                          ...rule,
                          person: e.target.value === 'selected' ? 'selected' : null,
                        });
                        choose([]);
                      }}
                    >
                      <option value="all">Everyone in scope</option>
                      <option value="selected">Selected staff</option>
                    </select>
                  </label>
                </div>
                {rule.person && (
                  <>
                    <input
                      type="search"
                      placeholder="Find staff by name or number"
                      value={filter}
                      onChange={(e) => search(e.target.value)}
                    />
                    <div className="hq-roster-people">
                      {pool
                        .filter(([, name]) => name.toLowerCase().includes(filter.toLowerCase()))
                        .map(([id, name]) => (
                          <label className="hq-roster-check" key={id}>
                            <input
                              type="checkbox"
                              checked={bulk.includes(id)}
                              onChange={() => choose(flip(bulk, id))}
                            />
                            {name}
                          </label>
                        ))}
                    </div>
                    <small>{bulk.length} selected</small>
                  </>
                )}
                <div className="hq-roster-grid">
                  <label>
                    Start date (optional)
                    <input
                      type="date"
                      value={rule.from ?? ''}
                      onChange={(e) => change({ ...rule, from: e.target.value || null })}
                    />
                  </label>
                  <label>
                    Last date (optional)
                    <input
                      type="date"
                      min={rule.from ?? ''}
                      value={rule.until ?? ''}
                      onChange={(e) => change({ ...rule, until: e.target.value || null })}
                    />
                  </label>
                  <label>
                    Repeat
                    <select
                      value={rule.alternate ? 'alternate' : 'weekly'}
                      onChange={(e) =>
                        change({ ...rule, alternate: e.target.value === 'alternate' })
                      }
                    >
                      <option value="weekly">Every week</option>
                      <option value="alternate">Every other week from start</option>
                    </select>
                  </label>
                </div>
                <h3>Working days</h3>
                <div className="hq-roster-line">
                  {week.map((v, i) => (
                    <button
                      key={v}
                      aria-pressed={rule.days.includes(i + 1)}
                      onClick={() => change({ ...rule, days: flip(rule.days, i + 1) })}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <h3>Periods on selected days</h3>
                <div className="hq-roster-line">
                  <button
                    aria-pressed={!rule.slots.length}
                    onClick={() => change({ ...rule, slots: [] })}
                  >
                    Day off
                  </button>
                  {p.templates.map((t) => (
                    <button
                      key={t.id}
                      aria-pressed={rule.slots.includes(t.id)}
                      onClick={() => change({ ...rule, slots: flip(rule.slots, t.id) })}
                    >
                      {t.name} · {time(t)}
                    </button>
                  ))}
                </div>
                <small>
                  Choose up to four periods for split shifts. Other weekdays inherit the next
                  matching rule. For one day only, enter the same start and last date.
                </small>
                <div className="hq-roster-line">
                  <button
                    className="strong"
                    disabled={
                      !rule.days.length ||
                      rule.slots.length > 4 ||
                      (!!rule.person && !bulk.length) ||
                      (rule.alternate && !rule.from) ||
                      (!!rule.from && !!rule.until && rule.until < rule.from)
                    }
                    onClick={add}
                  >
                    Apply to draft
                  </button>
                  <button onClick={clear}>Cancel</button>
                </div>
              </div>
            )}
            {!p.rules.length && editor === null && (
              <p>
                No overrides yet. Add an outlet schedule, a day off or different hours for
                individual staff.
              </p>
            )}
            {p.rules.map((r, i) => (
              <div className="hq-roster-item" key={i}>
                <div>
                  <strong>{label(r)}</strong>
                  <small>
                    {r.days.length === 7
                      ? 'Every day'
                      : week.filter((_, j) => r.days.includes(j + 1)).join(', ')}{' '}
                    {r.alternate ? ' · Alternate weeks' : ''} · {r.from || 'From activation'} –{' '}
                    {r.until || 'Ongoing'}
                  </small>
                </div>
                <div>
                  {r.slots.map((k) => p.templates.find((t) => t.id === k)?.name).join(' + ') ||
                    'Day off'}
                </div>
                <button
                  disabled={editor !== null}
                  onClick={() => {
                    edit(i);
                    change(r);
                    choose(r.person ? [r.person] : []);
                  }}
                >
                  Edit
                </button>
                <button
                  aria-label={'Remove schedule ' + (i + 1)}
                  disabled={editor !== null}
                  onClick={() => set({ ...p, rules: p.rules.filter((x) => x !== r) })}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </section>
        )}
        {tab === 'Daily Summary' && (
          <DailyReporting
            value={p.reporting}
            people={people}
            templates={p.templates}
            change={(reporting) => set({ ...p, reporting })}
          />
        )}
        {tab === 'Preview' && <SchedulePreview data={d} plan={p} path={path} effective={date} />}
        {tab === 'History' && (
          <section>
            <h2>Recent publications</h2>
            {!d.history.length && <p>No publications yet.</p>}
            {d.history.map((h) => (
              <div key={h.revision} className="hq-roster-item">
                <div>
                  <strong>
                    Revision {h.revision} · {h.publisher}
                  </strong>
                  <small>
                    {new Date(h.published).toLocaleString('en-GB', { timeZone: d.zone })} ·
                    Effective {h.effective}
                  </small>
                  <p>{h.reason}</p>
                </div>
                <button
                  onClick={() => {
                    set(h.settings);
                    view('Templates');
                  }}
                >
                  Load into draft
                </button>
              </div>
            ))}
          </section>
        )}
        <section>
          <div className="hq-roster-line">
            <label>
              Reason for change
              <input
                placeholder="Explain the schedule change"
                maxLength={300}
                value={reason}
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <button
              disabled={!dirty}
              onClick={() => {
                set(d.settings);
                clear();
                when(d.effective && d.effective > d.today ? d.effective : d.today);
                explain('');
                save.reset();
              }}
            >
              Discard
            </button>
            <button
              disabled={
                !date ||
                date < d.today ||
                reason.trim().length < 3 ||
                !dirty ||
                invalid ||
                editor !== null
              }
              className="strong"
              onClick={() => save.mutate()}
            >
              <Save size={17} />
              {save.isPending ? 'Publishing…' : 'Publish schedule'}
            </button>
          </div>
          <small>
            {dirty ? 'Unpublished changes. ' : ''}Publication replaces schedules from its effective
            date and requires owner verification. It does not clock staff in or close tills.
          </small>
          {save.error && <p role="alert">{save.error.message}</p>}
        </section>
      </fieldset>
    </div>
  );
}
function SchedulePreview({
  data,
  plan,
  path,
  effective,
}: {
  data: Data;
  plan: Plan;
  path: string;
  effective: string;
}) {
  const [site, choose] = useState(data.rows[0]?.outlet ?? ''),
    [user, pick] = useState(''),
    [week, start] = useState(effective);
  const people = data.rows.filter((r) => r.outlet === site);
  const employee = people.find((x) => x.user === user) ?? people[0];
  const draft = {
    settings: plan,
    effective,
    revision: data.revision,
    outlet: site,
    user: employee?.user,
    week,
  };
  const preview = useQuery({
    queryKey: [path, 'preview', draft],
    queryFn: () =>
      ownerApi<{ day: string; status: string; periods: (Template & { source: string })[] }[]>(
        path + '/preview',
        { method: 'POST', body: JSON.stringify(draft) },
      ),
    enabled: !!employee && !!week && !!effective,
    retry: false,
    gcTime: 0,
  });
  return (
    <section>
      <h2>Preview a week</h2>
      <p>
        Check this draft against the manager roster before publishing. Overnight shifts appear on
        their start date.
      </p>
      <div className="hq-roster-grid">
        <label>
          Preview outlet
          <select
            value={site}
            onChange={(e) => {
              choose(e.target.value);
              pick('');
            }}
          >
            {data.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Preview employee
          <select value={employee?.user ?? ''} onChange={(e) => pick(e.target.value)}>
            {people.map((o) => (
              <option key={o.user} value={o.user}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Week from
          <input
            type="date"
            min={data.today}
            value={week}
            onChange={(e) => start(e.target.value)}
          />
        </label>
      </div>
      {!employee && <p>No active staff assigned to this outlet.</p>}
      {preview.isFetching && <p>Checking the rota…</p>}
      {preview.isError && <p role="alert">{preview.error.message}</p>}
      {preview.data?.map((day) => (
        <div className="hq-roster-preview" key={day.day}>
          <strong>
            {new Date(day.day + 'T12:00Z').toLocaleDateString('en-GB', {
              timeZone: 'UTC',
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
          </strong>
          <div>
            {day.periods.length
              ? day.periods.map((t) => (
                  <div key={t.from}>
                    {t.name} · {time(t)}
                    <small>{t.source}</small>
                  </div>
                ))
              : day.status}
          </div>
        </div>
      ))}
    </section>
  );
}

function DailyReporting({
  value,
  people,
  templates,
  change,
}: {
  value: Reporting | undefined;
  people: Map<string, string>;
  templates: Template[];
  change: (value: Reporting) => void;
}) {
  const [staff, select] = useState('');
  const fields = (period: ReportPeriod, update: (value: ReportPeriod) => void) => (
    <>
      <label>
        Start
        <input
          type="time"
          value={period.from}
          onChange={(e) => update({ ...period, from: e.target.value })}
        />
      </label>
      <label>
        End
        <input
          type="time"
          value={period.to}
          onChange={(e) => update({ ...period, to: e.target.value })}
        />
      </label>
      <label>
        End date
        <select
          value={period.endDays}
          onChange={(e) => update({ ...period, endDays: Number(e.target.value) })}
        >
          <option value={0}>Same day</option>
          <option value={1}>Next day</option>
          <option value={2}>Two days later</option>
          <option value={3}>Three days later</option>
        </select>
      </label>
    </>
  );
  const reporting = value ?? defaultReporting;
  return (
    <section>
      <h2>Daily Summary periods</h2>
      <p>Times use the hotel time zone. Overlapping reports can include the same transaction.</p>
      <p>
        <strong>Hotel default</strong> · {time(reporting.baseline)}. Select the default above.
      </p>
      <h3>Staff overrides</h3>
      {reporting.staff.map((row) => (
        <div className="hq-roster-template" key={row.user}>
          <strong>{people.get(row.user) ?? 'Former staff member'}</strong>
          <label>
            Override template
            <select
              value={row.template ?? ''}
              onChange={(e) => {
                const template = templates.find((t) => t.id === e.target.value);
                change({
                  ...reporting,
                  staff: reporting.staff.map((item) =>
                    item.user === row.user
                      ? {
                          ...row,
                          template: template?.id,
                          period: template ? periodFor(template) : row.period,
                        }
                      : item,
                  ),
                });
              }}
            >
              <option value="">Enter times manually</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {time(t)}
                </option>
              ))}
            </select>
          </label>
          {row.template ? (
            <small>{time(row.period)}</small>
          ) : (
            fields(row.period, (period) =>
              change({
                ...reporting,
                staff: reporting.staff.map((item) =>
                  item.user === row.user ? { ...row, period } : item,
                ),
              }),
            )
          )}
          <button
            type="button"
            aria-label={'Remove override for ' + (people.get(row.user) ?? 'former staff member')}
            onClick={() =>
              change({
                ...reporting,
                staff: reporting.staff.filter((item) => item.user !== row.user),
              })
            }
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <div className="hq-roster-grid">
        <label>
          Employee
          <select value={staff} onChange={(e) => select(e.target.value)}>
            <option value="">Select employee</option>
            {[...people]
              .filter(([id]) => !reporting.staff.some((row) => row.user === id))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!staff}
          onClick={() => {
            change({
              ...reporting,
              staff: [...reporting.staff, { user: staff, period: reporting.baseline }],
            });
            select('');
          }}
        >
          <Plus size={16} /> Add staff override
        </button>
      </div>
    </section>
  );
}
