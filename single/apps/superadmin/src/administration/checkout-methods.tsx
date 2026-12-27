import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSettingsGuard } from './settings-studio.js';
import {
  CreditCard,
  Banknote,
  Landmark,
  Hotel,
  Monitor,
  Globe,
  Save,
  RotateCcw,
} from 'lucide-react';
import {
  checkoutLabels,
  PaymentMethodSchema,
  type PaymentMethod,
  type TransferAccount,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { PolicyCard } from './policy-ui.js';
const methods = {
  manual_transfer: [Landmark, 'Confirm the credit in the hotel account.'],
  manual_pos: [Monitor, 'Verify the terminal receipt and reference.'],
  cash_on_delivery: [Banknote, 'Record the amount received in an open till.'],
  card: [Globe, 'Use the selected online gateway.'],
  room_charge: [Hotel, 'Post to a verified guest folio.'],
} as const;
type Settings = {
  posCollection: 'at_delivery' | 'at_cashier' | null;
  transferAccount: TransferAccount | null;
  checkoutMethods: PaymentMethod[];
  checkoutMethodsRevision: number;
};

export function useCheckoutSettings(propertyId: string, enabled: boolean) {
  const path = '/api/v1/admin/properties/' + propertyId + '/checkout-methods';
  const key = ['checkout-methods', propertyId];
  const saved = useQuery({ queryKey: key, queryFn: () => ownerApi<Settings>(path), enabled });
  return { path, key, saved };
}
export function CheckoutMethods({
  settings,
}: {
  settings: ReturnType<typeof useCheckoutSettings>;
}) {
  const { path, key, saved } = settings;
  const client = useQueryClient();
  const [draft, setDraft] = useState<Settings | null>(null),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState('');
  const current = draft ?? saved.data;
  useSettingsGuard(!!draft, busy);
  return (
    <PolicyCard
      className="checkout-panel"
      actions={
        current ? (
          <strong className="method-count">
            {current.checkoutMethods.length} of {PaymentMethodSchema.options.length} selected
          </strong>
        ) : undefined
      }
      title="Checkout payment methods"
      description="Choose how guests and staff can place new orders at every outlet in this hotel."
      icon={CreditCard}
    >
      {current ? (
        <form
          className="checkout-form"
          onChange={() => setFeedback('')}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draft || busy) return;
            if (
              !draft.checkoutMethods.length &&
              !window.confirm('Pause all new orders for this hotel?')
            )
              return;
            setBusy(true);
            setFeedback('');
            try {
              const applied = await ownerApi<Settings>(path, {
                method: 'PUT',
                body: JSON.stringify(draft),
              });
              client.setQueryData(key, applied);
              setDraft(null);
              setFeedback('Checkout methods saved for all outlets.');
            } catch (error) {
              setFeedback(
                error instanceof Error ? error.message : 'Could not save payment methods.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset id="checkout-options" className="checkout-options" disabled={busy}>
            <legend className="policy-sr-only">Available at checkout</legend>
            {PaymentMethodSchema.options.map((method) => {
              const [Icon, hint] = methods[method];
              const checked = current.checkoutMethods.includes(method);
              return (
                <label key={method} data-selected={checked}>
                  <span className="method-icon">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{checkoutLabels[method]}</strong>
                    <small>{hint}</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={checkoutLabels[method]}
                    checked={checked}
                    onChange={(e) => {
                      setFeedback('');
                      setDraft({
                        ...current,
                        checkoutMethods: e.target.checked
                          ? [...current.checkoutMethods, method]
                          : current.checkoutMethods.filter((m) => m !== method),
                      });
                    }}
                  />
                </label>
              );
            })}
          </fieldset>
          <div className="collection-grid">
            <fieldset id="bank-instructions" className="bank-instructions" disabled={busy}>
              <legend>
                <Landmark aria-hidden="true" /> Guest transfer instructions
              </legend>
              <p>
                Publish the hotel’s verified Nigerian receiving account. Changes require MFA and
                apply to new orders.
              </p>
              <label className="bank-switch">
                <input
                  type="checkbox"
                  checked={!!current.transferAccount}
                  onChange={(e) =>
                    setDraft({
                      ...current,
                      transferAccount: e.target.checked
                        ? { bankName: '', accountName: '', accountNumber: '' }
                        : null,
                    })
                  }
                />{' '}
                Show approved receiving account
              </label>
              {current.transferAccount && (
                <div className="receiving-account">
                  {(
                    [
                      ['bankName', 'Bank name'],
                      ['accountName', 'Account holder'],
                      ['accountNumber', 'Account number'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field}>
                      {label}
                      <input
                        required
                        maxLength={
                          field === 'accountNumber' ? 10 : field === 'bankName' ? 100 : 140
                        }
                        pattern={field === 'accountNumber' ? '[0-9]{10}' : undefined}
                        inputMode={field === 'accountNumber' ? 'numeric' : 'text'}
                        value={current.transferAccount![field]}
                        onChange={(e) =>
                          setDraft({
                            ...current,
                            transferAccount: {
                              ...current.transferAccount!,
                              [field]: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <label id="terminal-choice" className="terminal-choice">
              <Monitor aria-hidden="true" /> POS terminal collection
              <small>Choose who brings the terminal or where guests pay.</small>
              <select
                disabled={busy}
                value={current.posCollection ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...current,
                    posCollection: (e.target.value as Settings['posCollection']) || null,
                  })
                }
              >
                <option value="">Confirm with outlet staff</option>
                <option value="at_delivery">Staff bring the terminal at delivery</option>
                <option value="at_cashier">Pay at the outlet cashier</option>
              </select>
            </label>
          </div>
          <div className="method-footer">
            {!current.checkoutMethods.length && (
              <p role="status">
                Saving this selection will pause new orders at checkout for every outlet.
              </p>
            )}
            {current.checkoutMethods.length > 0 && (
              <small>
                {draft
                  ? 'Review and save the checkout changes.'
                  : 'Saved methods apply to new orders across all outlets.'}
              </small>
            )}
            <button type="submit" className="primary-button" disabled={!draft || busy}>
              <Save aria-hidden="true" /> Save checkout methods
            </button>
            {draft && (
              <button
                className="policy-secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setFeedback('');
                  void saved.refetch();
                }}
              >
                <RotateCcw aria-hidden="true" /> Reload saved methods
              </button>
            )}
          </div>
        </form>
      ) : saved.isError ? (
        <button onClick={() => void saved.refetch()}>Retry loading payment methods</button>
      ) : (
        <LoadingSkeleton label="Loading checkout methods…" />
      )}
      {feedback && <p role="status">{feedback}</p>}
    </PolicyCard>
  );
}
