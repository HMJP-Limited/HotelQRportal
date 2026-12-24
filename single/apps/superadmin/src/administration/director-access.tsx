import { useEffect, useState } from 'react';
import { ShieldCheck, Mail, ChartNoAxesCombined, Check } from 'lucide-react';
import { ownerApi } from '../api.js';
import './director-access.css';
const rights = [
  ['finance', 'Profit & loss', 'Approved expenses, cost estimates and operating result'],
  ['ranking', 'Staff performance', 'Rank credited sales and outstanding balances'],
  ['inventory', 'Inventory & wastage', 'Stock values, waste and missing unit costs'],
  ['rooms', 'Hotel performance', 'Occupancy, ADR and RevPAR for property assignments'],
  ['exceptions', 'Exception indicators', 'Identify reversals, large credits and overdue orders'],
  ['review', 'Review exceptions', 'Record a review note without altering the order'],
  ['statement', 'Personal statement', 'See Executive orders linked to this Director'],
  ['approve', 'Executive decisions', 'Confirm, reject or return their own requests for correction'],
  [
    'register',
    'Executive register',
    'Read all executive orders and statistics in the assigned outlets',
  ],
  ['customise', 'Custom dashboard', 'Choose visible panels and the opening view'],
  [
    'ai',
    'AI financial analysis',
    'Send aggregate percentages to the Payments model route on request',
  ],
  ['email', 'Scheduled reports', 'Email closed-period summaries to this account'],
] as const;
type Config = {
  director: true;
  grants: string[];
  revision: number;
  target: number;
  schedules: string[];
  hour: number;
};
type View = {
  config: Config;
  email: string;
  reset: boolean;
  ready: boolean;
  currency: string;
  recent: { frequency: string; period: string; state: string }[];
};
const depends: Record<string, string> = { approve: 'statement', review: 'exceptions' };
export function DirectorAccess({ property, user }: { property: string; user: string }) {
  const path = '/api/v1/staff/oversight/' + property + '/permissions/' + user;
  const [data, set] = useState<View>(),
    [message, say] = useState('Loading Director settings…'),
    [busy, wait] = useState(false),
    [amount, edit] = useState('');
  function show(view: View) {
    set(view);
    edit(String(view.config.target / 100));
  }
  useEffect(() => {
    let live = true;
    void ownerApi<View>(path + '?view=director')
      .then((v) => {
        if (live) {
          show(v);
          say('');
        }
      })
      .catch((e) => {
        if (live) say(String(e));
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!data) return <p role="status">{message}</p>;
  const { config: c } = data;
  function change(next: Partial<Config>) {
    set((value) => value && { ...value, config: { ...value.config, ...next } });
    say('Unsaved changes');
  }
  async function save() {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(amount) || Number(amount) > 100000000000)
      return say('Enter a non-negative target with up to two decimal places.');
    if (c.grants.includes('email') && !c.schedules.length)
      return say('Choose at least one email frequency.');
    wait(true);
    say('');
    try {
      show(
        await ownerApi<View>(path, {
          method: 'PUT',
          body: JSON.stringify({ ...c, target: Math.round(Number(amount) * 100) }),
        }),
      );
      say('Director settings saved.');
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="director-access" disabled={busy}>
      <legend>
        <ShieldCheck size={18} /> Director privileges
      </legend>
      <p>
        God View, Transaction Centre, tax reports and exports stay available. These controls apply
        to the assigned outlets in this property. Changing the assignment resets optional grants.
      </p>
      {data.reset && <strong>Assignment changed. Review these defaults before saving.</strong>}
      <div className="da-cards">
        {rights.map(([key, label, detail]) => {
          const active = c.grants.includes(key),
            parent = depends[key];
          return (
            <label key={key} data-selected={active}>
              <input
                type="checkbox"
                checked={active}
                disabled={!!parent && !c.grants.includes(parent)}
                onChange={() =>
                  change({
                    grants: active
                      ? c.grants.filter((k) => k !== key && depends[k] !== key)
                      : [...c.grants, key],
                  })
                }
              />
              <span>
                <b>{label}</b>
                <small>{detail}</small>
              </span>
            </label>
          );
        })}
      </div>
      <label className="da-target">
        <ChartNoAxesCombined size={18} /> Monthly POS sales target ({data.currency}){' '}
        <input
          type="number"
          step="0.01"
          min="0"
          value={amount}
          onChange={(e) => {
            edit(e.target.value);
            say('Unsaved changes');
          }}
        />
      </label>
      <small>
        Use 0 to turn targets off. The current goal applies to all assigned outlets combined,
        prorated by calendar days.
      </small>
      {c.grants.includes('email') && (
        <section>
          <h4>
            <Mail size={16} /> Send to {data.email}
          </h4>
          <p>
            Previous day, Monday to Sunday or previous calendar month. Delivery on the first day of
            the next period, in hotel time.
          </p>
          {!data.ready && (
            <strong>Enable and verify the hotel email channel before delivery.</strong>
          )}
          <div className="da-target">
            {['daily', 'weekly', 'monthly'].map((f) => (
              <label key={f}>
                <input
                  type="checkbox"
                  checked={c.schedules.includes(f)}
                  onChange={(e) =>
                    change({
                      schedules: e.target.checked
                        ? [...c.schedules, f]
                        : c.schedules.filter((k) => k !== f),
                    })
                  }
                />{' '}
                {f}
              </label>
            ))}
            <label>
              Send at{' '}
              <select value={c.hour} onChange={(e) => change({ hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i} value={i}>
                    {String(i).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      )}
      {data.recent.length > 0 && (
        <details>
          <summary>Recent email deliveries</summary>
          {data.recent.map((r, i) => (
            <p key={i}>
              {r.period.slice(0, 10)} · {r.frequency} · {r.state}
            </p>
          ))}
        </details>
      )}
      <div className="da-target">
        <button type="button" onClick={() => void save()}>
          <Check size={16} /> Save Director settings
        </button>
        <span role="status">{message}</span>
      </div>
    </fieldset>
  );
}
