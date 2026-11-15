'use client';

import type { CurrencyCode } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { guestClient } from '../lib/guest-client';

export function CurrencySwitcher({
  currency,
  currencies,
}: {
  currency: CurrencyCode;
  currencies: CurrencyCode[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (currencies.length < 2) return null;
  return (
    <div className="menu-select-control">
      <label className="currency-select">
        <span className="sr-only">Display currency</span>
        <select
          aria-label="Display currency"
          value={currency}
          disabled={busy}
          onChange={async (event) => {
            setBusy(true);
            setError('');
            try {
              await guestClient('session/currency', {
                method: 'PATCH',
                body: JSON.stringify({ currency: event.currentTarget.value }),
              });
              router.refresh();
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : 'Could not update display currency. Please retry.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {currencies.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
