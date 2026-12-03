import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import {
  ServiceChargePlanSchema,
  defaultOutletCharge,
  type ServiceChargePlan,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { PolicyCard } from './policy-ui.js';
import { useSettingsGuard } from './settings-studio.js';

type Settings = {
  currency: string;
  defaultPercent: number;
  vatPercent: number;
  revision: number;
  plan: ServiceChargePlan;
  outlets: { id: string; name: string }[];
};
type OutletRule = ServiceChargePlan['outlets'][string];
type Special = ServiceChargePlan['specialRates'][number];

export function OutletServiceCharges({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/service-charges',
    key = ['service-charges', propertyId],
    client = useQueryClient();
  const saved = useQuery({ queryKey: key, queryFn: () => ownerApi<Settings>(path) });
  const [draft, setDraft] = useState<Settings | null>(null),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState('');
  const current = draft ?? saved.data;
  useSettingsGuard(!!draft, busy);
  function change(plan: ServiceChargePlan) {
    if (current) {
      setDraft({ ...current, plan });
      setFeedback('');
    }
  }
  function outletRule(id: string, patch: Partial<OutletRule>) {
    if (!current) return;
    change({
      ...current.plan,
      outlets: {
        ...current.plan.outlets,
        [id]: { ...(current.plan.outlets[id] ?? defaultOutletCharge), ...patch },
      },
    });
  }
  function specialRule(id: string, patch: Partial<Special>) {
    if (current)
      change({
        ...current.plan,
        specialRates: current.plan.specialRates.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      });
  }
  return (
    <PolicyCard
      title="VAT and outlet service charges"
      description="Set the automatic charge on new guest and staff orders. Percentage charges use the subtotal before VAT."
      icon={Receipt}
    >
      {current ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draft || busy) return;
            if (!ServiceChargePlanSchema.safeParse(draft.plan).success) {
              setFeedback('Check the rate names and amounts.');
              return;
            }
            setBusy(true);
            setFeedback('');
            try {
              const result = await ownerApi<Settings>(path, {
                method: 'PUT',
                body: JSON.stringify({
                  revision: draft.revision,
                  plan: draft.plan,
                  ...(draft.vatPercent !== saved.data?.vatPercent
                    ? { vatPercent: draft.vatPercent }
                    : {}),
                }),
              });
              client.setQueryData(key, result);
              setDraft(null);
              setFeedback('VAT and service charges saved.');
            } catch (error) {
              setFeedback(error instanceof Error ? error.message : 'Could not save rates.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset className="charge-editor" disabled={busy}>
            <legend>Hotel VAT</legend>
            <label>
              VAT included in item prices (%)
              <input
                type="number"
                step=".01"
                required
                min="0"
                max="100"
                value={Number.isFinite(current.vatPercent) ? current.vatPercent : ''}
                onChange={(event) => {
                  setDraft({ ...current, vatPercent: event.target.valueAsNumber });
                  setFeedback('');
                }}
              />
            </label>
            <p>
              This rate applies across the hotel. Checkout shows the VAT portion of the item
              subtotal.
            </p>
          </fieldset>
          <fieldset className="charge-editor" disabled={busy}>
            <legend>Standard rates by outlet</legend>
            <p>
              The hotel default is {current.defaultPercent}%. An enabled special rate replaces the
              standard rate. Switching an outlet off removes both charges.
            </p>
            {current.outlets.map((o) => {
              const rule = current.plan.outlets[o.id] ?? defaultOutletCharge;
              const special = current.plan.specialRates.find(
                (r) => r.id === rule.specialRateId && r.enabled,
              );
              const standard =
                rule.percentBps == null ? current.defaultPercent : rule.percentBps / 100;
              const effective = !rule.enabled
                ? 'Off'
                : special
                  ? special.name +
                    ' · ' +
                    (special.rate.type === 'percent'
                      ? special.rate.value / 100 + '%'
                      : current.currency + ' ' + (special.rate.value / 100).toFixed(2))
                  : standard + '%';
              return (
                <fieldset key={o.id} className="charge-row">
                  <legend>{o.name}</legend>
                  <label>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => outletRule(o.id, { enabled: e.target.checked })}
                    />{' '}
                    Enable service charge
                  </label>
                  <label>
                    Standard percentage
                    <input
                      aria-label={o.name + ' standard percentage'}
                      type="number"
                      step=".01"
                      min="0"
                      max="100"
                      placeholder={current.defaultPercent + ' (hotel default)'}
                      value={rule.percentBps == null ? '' : rule.percentBps / 100}
                      onChange={(e) =>
                        outletRule(o.id, {
                          percentBps:
                            e.target.value === '' ? null : Math.round(Number(e.target.value) * 100),
                        })
                      }
                    />
                  </label>
                  <label>
                    Special rate
                    <select
                      aria-label={o.name + ' special rate'}
                      value={rule.specialRateId ?? ''}
                      onChange={(e) => outletRule(o.id, { specialRateId: e.target.value || null })}
                    >
                      <option value="">Use standard rate</option>
                      {current.plan.specialRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name || 'Unnamed rate'}
                          {r.enabled ? '' : ' (off)'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>Effective charge · {effective}</small>
                </fieldset>
              );
            })}
          </fieldset>
          <fieldset className="charge-editor" disabled={busy}>
            <legend>Special rates</legend>
            <p>
              Create a rate, then assign it to one or more outlets above. Disabling it restores each
              outlet’s standard rate.
            </p>
            {current.plan.specialRates.map((r) => (
              <fieldset key={r.id} className="charge-row">
                <legend>{r.name || 'New special rate'}</legend>
                <label>
                  Name
                  <input
                    required
                    maxLength={80}
                    value={r.name}
                    onChange={(e) => specialRule(r.id, { name: e.target.value })}
                  />
                </label>
                <label>
                  Calculation
                  <select
                    value={r.rate.type}
                    onChange={(e) =>
                      specialRule(r.id, {
                        rate:
                          e.target.value === 'fixed'
                            ? { type: 'fixed', value: 100 }
                            : { type: 'percent', value: 1000 },
                      })
                    }
                  >
                    <option value="percent">Percentage</option>
                    <option value="fixed">Fixed per order</option>
                  </select>
                </label>
                <label>
                  {r.rate.type === 'fixed' ? 'Amount (' + current.currency + ')' : 'Percentage (%)'}
                  <input
                    type="number"
                    required
                    min=".01"
                    max={r.rate.type === 'percent' ? 100 : 21474836.47}
                    step=".01"
                    value={r.rate.value === 0 ? '' : r.rate.value / 100}
                    onChange={(e) =>
                      specialRule(r.id, {
                        rate: { ...r.rate, value: Math.round(Number(e.target.value) * 100) },
                      })
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => specialRule(r.id, { enabled: e.target.checked })}
                  />{' '}
                  Enable special rate
                </label>
              </fieldset>
            ))}
            <button
              type="button"
              disabled={current.plan.specialRates.length >= 100}
              onClick={() =>
                change({
                  ...current.plan,
                  specialRates: [
                    ...current.plan.specialRates,
                    {
                      id: crypto.randomUUID(),
                      name: '',
                      enabled: false,
                      rate: { type: 'percent', value: 1000 },
                    },
                  ],
                })
              }
            >
              Add special rate
            </button>
          </fieldset>
          <button type="submit" className="primary-button" disabled={!draft || busy}>
            Save VAT and service charges
          </button>
          {draft && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setFeedback('');
                void saved.refetch();
              }}
            >
              Reload saved rates
            </button>
          )}
        </form>
      ) : saved.isError ? (
        <button onClick={() => void saved.refetch()}>Retry loading service charges</button>
      ) : (
        <p>Loading service charges…</p>
      )}
      {feedback && <p role="status">{feedback}</p>}
    </PolicyCard>
  );
}
