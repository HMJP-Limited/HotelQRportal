import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import {
  checkoutLabels,
  PaymentMethodSchema,
  type PaymentMethod,
  type TransferAccount,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { PolicyCard } from './policy-ui.js';
type Settings = {
  posCollection: 'at_delivery' | 'at_cashier' | null;
  transferAccount: TransferAccount | null;
  checkoutMethods: PaymentMethod[];
  checkoutMethodsRevision: number;
};

export function CheckoutMethods({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/checkout-methods';
  const key = ['checkout-methods', propertyId],
    client = useQueryClient();
  const saved = useQuery({ queryKey: key, queryFn: () => ownerApi<Settings>(path) });
  const [draft, setDraft] = useState<Settings | null>(null),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState('');
  const current = draft ?? saved.data;
  return (
    <PolicyCard
      title="Checkout payment methods"
      description="Choose how guests and staff can place new orders at every outlet in this hotel."
      icon={CreditCard}
    >
      {current ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draft || busy) return;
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
          <fieldset disabled={busy}>
            <legend>Available at checkout</legend>
            {PaymentMethodSchema.options.map((method) => (
              <div key={method}>
                <label>
                  <input
                    type="checkbox"
                    checked={current.checkoutMethods.includes(method)}
                    onChange={(e) => {
                      setFeedback('');
                      setDraft({
                        ...current,
                        checkoutMethods: e.target.checked
                          ? [...current.checkoutMethods, method]
                          : current.checkoutMethods.filter((m) => m !== method),
                      });
                    }}
                  />{' '}
                  {checkoutLabels[method]}
                </label>
              </div>
            ))}
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Bank transfer instructions for guests</legend>
            <p>
              Publish the hotel’s verified Nigerian receiving account. Changes require MFA and apply
              to new orders.
            </p>
            <label>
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
              <div className="field-grid">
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
                      maxLength={field === 'accountNumber' ? 10 : field === 'bankName' ? 100 : 140}
                      pattern={field === 'accountNumber' ? '[0-9]{10}' : undefined}
                      inputMode={field === 'accountNumber' ? 'numeric' : 'text'}
                      value={current.transferAccount![field]}
                      onChange={(e) =>
                        setDraft({
                          ...current,
                          transferAccount: { ...current.transferAccount!, [field]: e.target.value },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <label>
            POS terminal collection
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
              <option value="at_cashier">
                Guest pays at the outlet cashier after placing the order
              </option>
            </select>
          </label>
          {!current.checkoutMethods.length && (
            <p role="status">
              Saving this selection will pause new orders at checkout for every outlet.
            </p>
          )}
          <button type="submit" className="primary-button" disabled={!draft || busy}>
            Save checkout methods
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
              Reload saved methods
            </button>
          )}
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
