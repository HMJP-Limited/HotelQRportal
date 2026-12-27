import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Coffee, ShieldCheck, ClipboardList, Users, Truck, Plus, Trash2 } from 'lucide-react';
import { ownerApi } from '../api.js';
import { labels } from './breakfast-permissions.js';
import './breakfast-settings.css';

const roles = {
  kitchen: 'Kitchen',
  waiter: 'Waiter',
  runner: 'Runner',
  front_desk: 'Front desk',
  cashier: 'Cashier',
  manager: 'Outlet manager',
};
type Role = keyof typeof roles;
type Key = keyof typeof labels;
const keys = Object.keys(labels) as Key[];
type Rules = Partial<Record<Key, boolean>>;
type Settings = {
  start: string;
  end: string;
  extras: string;
  freeExtras: number;
  outlet: string | null;
  alertMinutes: number;
  delivery: boolean;
  multiUnit: boolean;
  independentPayment: boolean;
  corrections: string;
  requirePreparation: boolean;
  requireClaim: boolean;
  delegates: { assignment: string; start: string; end: string; limit: number }[];
  exceptionsAllowed: Key[];
  blocked: Key[];
  roles: Partial<Record<Role, Rules>>;
};
type Data = {
  revision: number;
  today: string;
  hotel: { name: string; timeZone: string };
  settings: Settings;
  outlets: { name: string; id: string }[];
  assignments: { id: string; role: string; outletId: string | null; user: { name: string } }[];
};
const tabs = ['Service', 'Approvals', 'Team access', 'Delegates'] as const;
export function BreakfastSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/breakfast';
  const client = useQueryClient();
  const query = useQuery({ queryKey: [path], queryFn: () => ownerApi<Data>(path), retry: false });
  const [draft, edit] = useState<Data>();
  const [tab, open] = useState<(typeof tabs)[number]>('Service');
  const [role, choose] = useState<Role>('kitchen');
  const save = useMutation({
    mutationFn: ({ settings, revision }: Data) =>
      ownerApi<Data>(path, { method: 'PUT', body: JSON.stringify({ settings, revision }) }),
    onSuccess: (result) => {
      client.setQueryData([path], result);
      void client.invalidateQueries({ queryKey: ['breakfast-permissions'] });
      edit(undefined);
    },
  });
  const d = draft ?? query.data;
  if (!d)
    return (
      <section className="owner-page">
        {query.isError ? (
          <>
            <p>{query.error.message}</p>
            <button onClick={() => void query.refetch()}>Retry breakfast settings</button>
          </>
        ) : (
          'Loading breakfast settings…'
        )}
      </section>
    );
  const s = d.settings;
  const change = (v: Partial<Settings>) => {
    save.reset();
    edit({ ...d, settings: { ...s, ...v } });
  };
  const invalid =
    s.start > s.end
      ? 'Opening time must be before closing time.'
      : s.delegates.some(
            (a, i) =>
              !a.assignment ||
              a.start > a.end ||
              s.delegates.findIndex((x) => x.assignment === a.assignment) !== i ||
              !eligible(a.assignment),
          )
        ? 'Check each delegate, restaurant and date range. Choose each assignment once.'
        : s.alertMinutes < 1 || s.alertMinutes > 120
          ? 'Choose an alert delay from 1 to 120 minutes.'
          : '';
  function eligible(id: string) {
    const a = d?.assignments.find((a) => a.id === id);
    return (
      a &&
      (!a.outletId ||
        (s.outlet ? s.outlet === a.outletId : d?.outlets.some((o) => o.id === a.outletId)))
    );
  }
  const quantity = (n: number, set: (n: number) => void) => (
    <select value={n} onChange={(e) => set(Number(e.target.value))}>
      {Array.from({ length: 11 }, (_, i) => (
        <option key={i}>{i + 1}</option>
      ))}
    </select>
  );
  const toggle = (
    field: 'delivery' | 'independentPayment' | 'requirePreparation' | 'requireClaim' | 'multiUnit',
    text: string,
  ) => (
    <label className="bfp-toggle">
      <input
        type="checkbox"
        checked={s[field]}
        onChange={(e) => change({ [field]: e.target.checked })}
      />
      {text}
    </label>
  );
  const allowed = d.assignments.filter((a) => eligible(a.id));
  return (
    <div className="owner-page admin-workspace bfp">
      <header className="staff-page__header">
        <span className="staff-eyebrow">Hotel configuration</span>
        <h1>Breakfast Management</h1>
        <p>
          {d.hotel.name} · {d.hotel.timeZone}
        </p>
      </header>
      <nav>
        {tabs.map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => open(t)}>
            {t}
          </button>
        ))}
      </nav>
      <fieldset disabled={save.isPending}>
        {tab === 'Service' && (
          <>
            <section>
              <h2>
                <Coffee /> Morning service
              </h2>
              <p>
                One complimentary breakfast per occupied room each day. Hours apply to new
                registrations and meal requests. Staff can finish open meals after service hours.
              </p>
              <div className="bfp-grid">
                <label>
                  Serving restaurant
                  <select
                    value={s.outlet ?? ''}
                    onChange={(e) => change({ outlet: e.target.value || null })}
                  >
                    <option value="">All active restaurants</option>
                    {d.outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Opens
                  <input
                    type="time"
                    value={s.start}
                    onChange={(e) => change({ start: e.target.value })}
                  />
                </label>
                <label>
                  Last request
                  <input
                    type="time"
                    value={s.end}
                    onChange={(e) => change({ end: e.target.value })}
                  />
                </label>
              </div>
              {toggle(
                'requirePreparation',
                'Require kitchen acceptance and preparation before marking a meal ready',
              )}
            </section>
            <section>
              <h2>
                <Truck /> Room delivery
              </h2>
              <p>
                ₦1,000 per delivery unit. One unit by default. The Rooms outlet must be active and
                accepting orders.
              </p>
              {toggle('delivery', 'Allow delivery to rooms')}
              {toggle('multiUnit', 'Allow additional units up to the number of guests on the trip')}
              {toggle('requireClaim', 'Require a runner to claim the trip before delivery')}
              {toggle(
                'independentPayment',
                'Require someone other than the delivering employee to verify the payment',
              )}
            </section>
          </>
        )}
        {tab === 'Approvals' && (
          <>
            <section>
              <h2>
                <ShieldCheck /> Complimentary extras
              </h2>
              <p>
                Keep the included breakfast moving while additional guests await a decision. A
                requester cannot approve or reject their own extra.
              </p>
              <div className="bfp-grid">
                <label>
                  Extra breakfasts
                  <select value={s.extras} onChange={(e) => change({ extras: e.target.value })}>
                    <option value="approval">Require approval</option>
                    <option value="automatic">Automatic up to a limit</option>
                    <option value="blocked">Do not allow extras</option>
                  </select>
                </label>
                {s.extras === 'automatic' && (
                  <label>
                    Automatic extras per room
                    {quantity(s.freeExtras, (freeExtras) => change({ freeExtras }))}
                  </label>
                )}
                <label>
                  Flag pending after (minutes)
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={s.alertMinutes || ''}
                    onChange={(e) => change({ alertMinutes: Number(e.target.value) })}
                  />
                </label>
              </div>
              <p>
                {s.extras === 'automatic'
                  ? 'Further extras need approval. Maximum 12 guests per room. '
                  : ''}
                Overdue reviews stay pending and are flagged in the register. Assign a second
                reviewer before service.
              </p>
            </section>
            <section>
              <h2>
                <ClipboardList /> Corrections
              </h2>
              <label>
                Reopen unserved meals
                <select
                  value={s.corrections}
                  onChange={(e) => change({ corrections: e.target.value })}
                >
                  <option value="allowed">Authorised staff with a reason</option>
                  <option value="approval">Require another reviewer</option>
                  <option value="blocked">Disable corrections</option>
                </select>
              </label>
              <p>
                Served meals remain locked. Resolve pending reviews and open trips before disabling
                the related actions. Print the exceptions report from Breakfast register → Period
                reports.
              </p>
            </section>
          </>
        )}
        {tab === 'Team access' && (
          <section>
            <h2>
              <Users /> Team access
            </h2>
            <p>
              Choose a role to change its breakfast permissions. Individual settings in Staff
              Management → Roles & scope take priority. A team block takes priority unless you
              enable individual exceptions and explicitly allow that task for an employee. Existing
              individual grants also take effect. Hotel super admins retain all capabilities.
              Service settings and independent checks still apply.
            </p>
            <label>
              Staff role
              <select value={role} onChange={(e) => choose(e.target.value as Role)}>
                {Object.entries(roles).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {keys.map((k) => (
              <div key={k} className="bfp-rule">
                <div>
                  <strong>{labels[k][0]}</strong>
                  <p>{labels[k][1]}</p>
                </div>
                <select
                  aria-label={roles[role] + ' · ' + labels[k][0]}
                  disabled={s.blocked.includes(k)}
                  value={String(s.roles[role]?.[k] ?? 'default')}
                  onChange={(e) => {
                    const rules = { ...s.roles[role] };
                    if (e.target.value === 'default') delete rules[k];
                    else rules[k] = e.target.value === 'true';
                    change({ roles: { ...s.roles, [role]: rules } });
                  }}
                >
                  <option value="default">Role default</option>
                  <option value="true">Allow</option>
                  <option value="false">Block</option>
                </select>
                <label className="bfp-toggle">
                  <input
                    type="checkbox"
                    checked={s.blocked.includes(k)}
                    onChange={(e) =>
                      change({
                        ...(!e.target.checked && {
                          exceptionsAllowed: (s.exceptionsAllowed ?? []).filter((x) => x !== k),
                        }),
                        blocked: e.target.checked
                          ? [...s.blocked, k]
                          : s.blocked.filter((b) => b !== k),
                      })
                    }
                  />
                  Block for team
                </label>
                {s.blocked.includes(k) && (
                  <label className="bfp-toggle">
                    <input
                      type="checkbox"
                      aria-label={'Allow individual exceptions for ' + labels[k][0]}
                      checked={s.exceptionsAllowed?.includes(k) ?? false}
                      onChange={(e) =>
                        change({
                          exceptionsAllowed: e.target.checked
                            ? [...(s.exceptionsAllowed ?? []), k]
                            : (s.exceptionsAllowed ?? []).filter((x) => x !== k),
                        })
                      }
                    />
                    Allow individual exceptions
                  </label>
                )}
              </div>
            ))}
          </section>
        )}
        {tab === 'Delegates' && (
          <section>
            <h2>
              <Users /> Temporary extra approvers
            </h2>
            <p>
              Grant approval for specific dates using an active staff assignment. Limits count
              manually approved extras per room per day. Existing unrestricted approval still
              applies. Individual and hotel blocks take priority.
            </p>
            {s.delegates.map((a, i) => {
              const patch = (v: Partial<typeof a>) =>
                change({
                  delegates: s.delegates.map((entry, n) => (n === i ? { ...entry, ...v } : entry)),
                });
              return (
                <div className="bfp-delegate" key={i}>
                  <label>
                    Staff assignment
                    <select
                      value={a.assignment}
                      onChange={(e) => patch({ assignment: e.target.value })}
                    >
                      <option value="">Select employee</option>
                      {!eligible(a.assignment) && a.assignment && (
                        <option value={a.assignment}>Review assignment</option>
                      )}
                      {allowed.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.user.name} · {x.role.replaceAll('_', ' ')} ·{' '}
                          {d.outlets.find((o) => o.id === x.outletId)?.name ?? 'Hotel'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    From
                    <input
                      type="date"
                      value={a.start}
                      onChange={(e) => patch({ start: e.target.value })}
                    />
                  </label>
                  <label>
                    Through
                    <input
                      type="date"
                      value={a.end}
                      onChange={(e) => patch({ end: e.target.value })}
                    />
                  </label>
                  <label>Limit{quantity(a.limit, (limit) => patch({ limit }))}</label>
                  <button
                    aria-label="Remove delegation"
                    onClick={() => change({ delegates: s.delegates.filter((_, n) => i !== n) })}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              );
            })}
            {!s.delegates.length && <p>No temporary approvers assigned.</p>}
            <button
              disabled={s.delegates.length >= 50}
              onClick={() =>
                change({
                  delegates: [
                    ...s.delegates,
                    { assignment: '', start: d.today, end: d.today, limit: 1 },
                  ],
                })
              }
            >
              <Plus size={16} /> Add delegate
            </button>
          </section>
        )}
      </fieldset>
      <footer>
        <div role="status">
          {invalid ||
            save.error?.message ||
            (save.isSuccess
              ? 'Breakfast settings saved.'
              : draft
                ? 'Unsaved changes · Owner verification required'
                : 'Saved settings · Revision ' + d.revision)}
        </div>
        <button
          disabled={save.isPending}
          onClick={() => {
            edit(undefined);
            save.reset();
            void query.refetch();
          }}
        >
          Reload
        </button>
        <button
          className="bfp-save"
          disabled={!draft || !!invalid || save.isPending}
          onClick={() => save.mutate(d)}
        >
          Save breakfast settings
        </button>
      </footer>
    </div>
  );
}
