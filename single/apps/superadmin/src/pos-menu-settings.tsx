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
type Channel = 'windows' | 'android' | 'web';
type Overrides = { hotel?: Rule; outlets: Record<string, Rule> };
type Config = {
  revision: number;
  policy: {
    hotel: Rule;
    outlets: Record<string, Rule>;
    channels?: Partial<Record<Channel, Overrides>>;
  };
};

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
  const [channel, setChannel] = useState<Channel | ''>('');
  const [scope, select] = useState(''),
    [draft, edit] = useState<Config>(),
    [busy, working] = useState(false),
    [message, setMessage] = useState('');
  useSettingsGuard(!!draft, busy);
  const data = draft ?? query.data;
  const group = channel ? data?.policy.channels?.[channel] : data?.policy;
  const custom = !!(scope ? group?.outlets[scope] : group?.hotel);
  const rule =
    group?.outlets[scope] ??
    (channel ? group?.hotel : undefined) ??
    data?.policy.outlets[scope] ??
    data?.policy.hotel;
  function update(next?: Rule) {
    if (!data) return;
    const policy = { ...data.policy, outlets: { ...data.policy.outlets } };
    if (channel) {
      const nextGroup: Overrides = { ...group, outlets: { ...group?.outlets } };
      if (!scope) nextGroup.hotel = next;
      else if (next) nextGroup.outlets[scope] = next;
      else delete nextGroup.outlets[scope];
      policy.channels = { ...policy.channels, [channel]: nextGroup };
    } else if (!scope && next) policy.hotel = next;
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
      setMessage('Saved. Menus refresh within 30 seconds when connected.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to save POS menus.');
    } finally {
      working(false);
    }
  }
  return (
    <PolicyCard
      icon={Monitor}
      title="Staff ordering menus"
      description="Choose the menus available for staff orders. Application overrides take priority over shared settings. Within each application an outlet override takes priority over the hotel default."
    >
      {query.isPending ? (
        <p>Loading POS menus…</p>
      ) : !rule ? (
        <button onClick={() => void query.refetch()}>Retry loading POS menus</button>
      ) : (
        <div className="pos-menu-policy">
          <label>
            Application
            <select
              value={channel}
              disabled={busy}
              onChange={(e) => setChannel(e.target.value as Channel | '')}
            >
              <option value="">All applications</option>
              <option value="windows">Desktop POS</option>
              <option value="android">Android</option>
              <option value="web">Staff web</option>
            </select>
          </label>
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
                  {group?.outlets[o.id] ? ' · Custom' : ''}
                </option>
              ))}
            </select>
          </label>
          {(scope || channel) && (
            <label>
              <input
                type="checkbox"
                checked={custom}
                disabled={busy}
                onChange={(e) => update(e.target.checked ? rule : undefined)}
              />{' '}
              {scope ? 'Customise this outlet' : 'Override shared settings for this application'}
            </label>
          )}
          <fieldset disabled={busy || (!!(scope || channel) && !custom)}>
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
            Paid services go into the basket. Complimentary services are sent directly to staff. A
            disabled menu also blocks checkout of saved items for that application. Open orders
            refresh their menus every 30 seconds.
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
