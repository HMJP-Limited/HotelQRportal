import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OwnerSection } from './navigation-data.js';
import { PaymentTop } from './payment-settings.js';
import { Metric } from './paystack-workspace.js';
import { ChevronDown, Receipt, Percent, Store, Tags } from 'lucide-react';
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
  categories?: { id: string; name: string }[];
  outlets: { id: string; name: string }[];
};
type OutletRule = ServiceChargePlan['outlets'][string];
type Special = ServiceChargePlan['specialRates'][number];

export function OutletServiceCharges({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (section: OwnerSection) => void;
}) {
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
    <div className="owner-page admin-workspace policy-settings-page payment-surface">
      <div className="policy-settings studio-settings payment-settings">
        <PaymentTop
          current="payments/vat-service-charges"
          navigate={navigate}
          title="VAT & Service Charges"
          description="Manage hotel VAT, outlet charges and special rates for new orders."
          status={draft ? 'Unsaved changes' : 'Hotel rates'}
          enabled={!draft}
          refresh={() => void saved.refetch()}
          fetching={saved.isFetching || busy || !!draft}
        >
          {saved.data && (
            <div className="collection-stats">
              <Metric
                name="Hotel VAT"
                icon={Receipt}
                value={saved.data.vatPercent + '%'}
                hint="Included in prices"
                open={() => document.getElementById('hotel-vat')?.scrollIntoView()}
              />
              <Metric
                name="Service charge"
                icon={Percent}
                value={saved.data.defaultPercent + '%'}
                hint="Standard rate"
                open={() => document.getElementById('outlet-rates')?.scrollIntoView()}
              />
              <Metric
                name="Outlets"
                icon={Store}
                value={saved.data.outlets.length}
                hint="Individual rates"
                open={() => document.getElementById('outlet-rates')?.scrollIntoView()}
              />
              <Metric
                name="Special rates"
                icon={Tags}
                value={saved.data.plan.specialRates.length}
                hint={saved.data.plan.specialRates.filter((r) => r.enabled).length + ' enabled'}
                open={() => document.getElementById('special-rates')?.scrollIntoView()}
              />
            </div>
          )}
        </PaymentTop>
        <PolicyCard
          title="Order rates"
          description="Set the automatic charge on new guest and staff orders. Percentage charges use the subtotal before VAT."
          icon={Receipt}
        >
          {current ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft || busy) return;
                if (!ServiceChargePlanSchema.safeParse(draft.plan).success) {
                  setFeedback('Check the rate names, amounts and eligible categories.');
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
              <fieldset id="hotel-vat" className="charge-editor" disabled={busy}>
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
              <fieldset id="outlet-rates" className="charge-editor" disabled={busy}>
                <legend>Rates by outlet</legend>
                <p>
                  The standard service charge is {current.defaultPercent}%. Select an outlet to edit
                  its charge or assign a special rate. VAT applies even when the service charge is
                  off.
                </p>
                {!current.outlets.length && <p>No outlets are configured for this hotel.</p>}
                {current.outlets.map((o) => {
                  const rule = current.plan.outlets[o.id] ?? defaultOutletCharge;
                  const special = current.plan.specialRates.find(
                    (r) => r.id === rule.specialRateId && r.enabled,
                  );
                  const standard =
                    rule.percentBps == null ? current.defaultPercent : rule.percentBps / 100;
                  const effective = !rule.enabled
                    ? 'Exempt · no charge'
                    : special
                      ? special.name +
                        ' · ' +
                        (special.rate.type === 'percent'
                          ? special.rate.value / 100 + '%'
                          : current.currency +
                            ' ' +
                            (special.rate.value / 100).toFixed(2) +
                            ' per ' +
                            (special.rate.type === 'fixed' ? 'order' : special.rate.type))
                      : standard + '%';
                  return (
                    <details key={o.id} className="charge-outlet">
                      <summary>
                        <strong>{o.name}</strong>
                        <span>
                          <small>Hotel VAT</small>
                          {Number.isFinite(current.vatPercent) ? current.vatPercent + '%' : '—'}
                        </span>
                        <span>
                          <small>Service charge</small>
                          {effective}
                          {!special && rule.enabled && (
                            <small>
                              {rule.percentBps == null ? 'Hotel default' : 'Outlet override'}
                            </small>
                          )}
                        </span>
                        <ChevronDown aria-hidden="true" />
                      </summary>
                      <fieldset className="charge-row">
                        <legend>Edit {o.name}</legend>
                        <label>
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) => outletRule(o.id, { enabled: e.target.checked })}
                          />{' '}
                          Enable service charge (off = exempt)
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
                                  e.target.value === ''
                                    ? null
                                    : Math.round(Number(e.target.value) * 100),
                              })
                            }
                          />
                        </label>
                        <label>
                          Special rate
                          <select
                            aria-label={o.name + ' special rate'}
                            value={rule.specialRateId ?? ''}
                            onChange={(e) =>
                              outletRule(o.id, { specialRateId: e.target.value || null })
                            }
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
                      </fieldset>
                    </details>
                  );
                })}
              </fieldset>
              <fieldset id="special-rates" className="charge-editor" disabled={busy}>
                <legend>Special rates</legend>
                <p>
                  Create a rate, then assign it to one or more outlets above. Disabling it restores
                  each outlet’s standard rate. A single configured room-service outlet replaces the
                  selling outlet’s rate for room deliveries.
                </p>
                <p>
                  Choose per tray or per person to charge once for each tray or guest. Adding
                  another dish to the same tray keeps the count unchanged. Managers can waive a
                  charge at checkout with a recorded reason.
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
                              e.target.value === 'person' || e.target.value === 'tray'
                                ? {
                                    type: e.target.value,
                                    value: r.rate.type === 'percent' ? 100 : r.rate.value,
                                    scope: 'food',
                                    categoryIds: [],
                                  }
                                : e.target.value === 'fixed'
                                  ? { type: 'fixed', value: 100 }
                                  : { type: 'percent', value: 1000 },
                          })
                        }
                      >
                        <option value="percent">Percentage</option>
                        <option value="fixed">Fixed per order</option>
                        <option value="person">Per person</option>
                        <option value="tray">Per tray</option>
                      </select>
                    </label>
                    <label>
                      {r.rate.type !== 'percent'
                        ? 'Amount per ' +
                          (r.rate.type === 'fixed' ? 'order' : r.rate.type) +
                          ' (' +
                          current.currency +
                          ')'
                        : 'Percentage (%)'}
                      <input
                        type="number"
                        required
                        min=".01"
                        max={
                          r.rate.type === 'percent'
                            ? 100
                            : r.rate.type === 'fixed'
                              ? 21474836.47
                              : Math.floor(2147483647 / 99) / 100
                        }
                        step=".01"
                        value={r.rate.value === 0 ? '' : r.rate.value / 100}
                        onChange={(e) =>
                          specialRule(r.id, {
                            rate: { ...r.rate, value: Math.round(Number(e.target.value) * 100) },
                          })
                        }
                      />
                    </label>
                    {'scope' in r.rate && (
                      <>
                        <label>
                          Charge when the order includes
                          <select
                            value={r.rate.scope}
                            onChange={(e) => {
                              const scope = e.target.value as 'food' | 'all' | 'categories';
                              if ('scope' in r.rate)
                                specialRule(r.id, { rate: { ...r.rate, scope, categoryIds: [] } });
                            }}
                          >
                            <option value="food">Any food item</option>
                            <option value="all">Any item</option>
                            <option value="categories">Selected categories</option>
                          </select>
                        </label>
                        {r.rate.scope === 'categories' && (
                          <fieldset className="charge-categories">
                            <legend>
                              Eligible categories · {r.rate.categoryIds.length} selected
                            </legend>
                            <small>Only direct matches count. Choose one or more categories.</small>
                            <div>
                              {current.categories?.map((c) => {
                                const rate = r.rate;
                                if (!('scope' in rate)) return null;
                                return (
                                  <label key={c.id}>
                                    <input
                                      type="checkbox"
                                      checked={rate.categoryIds.includes(c.id)}
                                      onChange={(e) =>
                                        specialRule(r.id, {
                                          rate: {
                                            ...rate,
                                            categoryIds: e.target.checked
                                              ? [...rate.categoryIds, c.id]
                                              : rate.categoryIds.filter((id) => id !== c.id),
                                          },
                                        })
                                      }
                                    />
                                    {c.name}
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        )}
                        <small style={{ gridColumn: '1 / -1' }}>
                          Update each ordering device before activating this method. Windows POS
                          requires RC37 or later. Older apps cannot submit a tray or guest count.
                        </small>
                        <p style={{ gridColumn: '1 / -1' }}>
                          Example · 3 {r.rate.type === 'tray' ? 'trays' : 'people'} ×{' '}
                          {current.currency} {(r.rate.value / 100).toFixed(2)} ={' '}
                          <strong>
                            {current.currency} {((r.rate.value * 3) / 100).toFixed(2)}
                          </strong>
                          . No eligible items means no service charge.
                        </p>
                      </>
                    )}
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
            <LoadingSkeleton label="Loading service charges…" />
          )}
          {feedback && <p role="status">{feedback}</p>}
        </PolicyCard>
      </div>
    </div>
  );
}
