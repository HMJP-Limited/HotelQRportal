import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, ArrowDown, Monitor } from 'lucide-react';
import { PolicyCard } from './administration/policy-ui.js';
import { useSettingsGuard } from './administration/settings-studio.js';
import { ownerApi } from './api.js';
import './pos-menu-settings.css';

const names = { food: 'Food menu', drinks: 'Drink menu', services: 'Services' };
type Section = keyof typeof names;
type Rule = { order: Section[]; first: Section | 'auto'; hideEmpty: boolean };
type Config = { revision: number; policy: { hotel: Rule; outlets: Record<string, Rule> } };

export function PosMenuSettings({
  propertyId,
  outlets,
}: {
  propertyId: string;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
}) {
  const path = '/api/v1/superadmin/pos-menus/' + propertyId;
  const query = useQuery({
    queryKey: ['desktop-menus', propertyId],
    queryFn: () => ownerApi<Config>(path),
  });
  const [scope, select] = useState(''),
    [draft, edit] = useState<Config>(),
    [busy, working] = useState(false),
    [message, setMessage] = useState('');
  useSettingsGuard(!!draft, busy);
  const data = draft ?? query.data;
  const custom = !!data?.policy.outlets[scope];
  const rule = data?.policy.outlets[scope] ?? data?.policy.hotel;
  function update(next?: Rule) {
    if (!data) return;
    const policy = { ...data.policy, outlets: { ...data.policy.outlets } };
    if (!scope && next) policy.hotel = next;
    else if (next) policy.outlets[scope] = next;
    else delete policy.outlets[scope];
    edit({ ...data, policy });
    setMessage('');
  }
  function reorder(order: Section[]) {
    if (!rule || !order.length) return;
    update({
      ...rule,
      order,
      first: rule.first === 'auto' || order.includes(rule.first) ? rule.first : 'auto',
    });
  }
  async function save() {
    if (!draft || busy) return;
    working(true);
    setMessage('');
    try {
      await ownerApi(path, { method: 'POST', body: JSON.stringify(draft) });
      const refreshed = await query.refetch();
      if (refreshed.error) throw refreshed.error;
      edit(undefined);
      setMessage('Saved. Reopen the order screen on the POS to reload the menus.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to save POS menus.');
    } finally {
      working(false);
    }
  }
  return (
    <PolicyCard
      icon={Monitor}
      title="Desktop POS menus"
      description="Choose the menus available for staff orders. Each outlet inherits the hotel settings unless customised."
    >
      {query.isPending ? (
        <p>Loading POS menus…</p>
      ) : !rule ? (
        <button onClick={() => void query.refetch()}>Retry loading POS menus</button>
      ) : (
        <div className="pos-menu-policy">
          <label>
            Apply to
            <select
              value={scope}
              disabled={busy}
              onChange={(e) => {
                select(e.target.value);
                setMessage('');
              }}
            >
              <option value="">Hotel default</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nameI18n.en ?? Object.values(o.nameI18n)[0]}
                  {data?.policy.outlets[o.id] ? ' · Custom' : ''}
                </option>
              ))}
            </select>
          </label>
          {scope && (
            <label>
              <input
                type="checkbox"
                checked={custom}
                disabled={busy}
                onChange={(e) => update(e.target.checked ? rule : undefined)}
              />{' '}
              Customise this outlet
            </label>
          )}
          <fieldset disabled={busy || (!!scope && !custom)}>
            <legend>Menu visibility and order</legend>
            {[
              ...rule.order,
              ...(Object.keys(names) as Section[]).filter((s) => !rule.order.includes(s)),
            ].map((section, i) => {
              const enabled = rule.order.includes(section);
              return (
                <div className="pos-menu-setting" key={section}>
                  <label>
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={enabled && rule.order.length === 1}
                      onChange={() =>
                        reorder(
                          enabled
                            ? rule.order.filter((m) => m !== section)
                            : [...rule.order, section],
                        )
                      }
                    />
                    {names[section]}
                  </label>
                  {enabled &&
                    ([-1, 1] as const).map((dir) => (
                      <button
                        type="button"
                        key={dir}
                        disabled={!rule.order[i + dir]}
                        aria-label={'Move ' + names[section] + (dir < 0 ? ' up' : ' down')}
                        onClick={() => {
                          const order = rule.order.slice();
                          order.splice(i, 1);
                          order.splice(i + dir, 0, section);
                          reorder(order);
                        }}
                      >
                        {dir < 0 ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
                      </button>
                    ))}
                </div>
              );
            })}
            <label>
              Starting menu
              <select
                value={rule.first}
                onChange={(e) => update({ ...rule, first: e.target.value as Rule['first'] })}
              >
                <option value="auto">Automatic · follow guest menu</option>
                {rule.order.map((s) => (
                  <option key={s} value={s}>
                    {names[s]}
                  </option>
                ))}
              </select>
            </label>
            <small>
              Automatic uses the guest preference, then drinks at bars and food elsewhere. Empty
              menus are skipped at startup.
            </small>
            <label>
              <input
                type="checkbox"
                checked={rule.hideEmpty}
                onChange={(e) => update({ ...rule, hideEmpty: e.target.checked })}
              />
              Hide empty menus
            </label>
          </fieldset>
          <small>
            Paid services go into the basket. Complimentary services are sent directly to staff.
            Disabling a menu also prevents checkout of its items on Windows tills.
          </small>
          <div className="pos-menu-buttons">
            <button
              type="button"
              disabled={!draft || busy}
              onClick={() => {
                edit(undefined);
                setMessage('');
                void query.refetch();
              }}
            >
              Discard changes
            </button>
            <button type="button" disabled={!draft || busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save POS menus'}
            </button>
          </div>
          {message && <div role="status">{message}</div>}
        </div>
      )}
    </PolicyCard>
  );
}
