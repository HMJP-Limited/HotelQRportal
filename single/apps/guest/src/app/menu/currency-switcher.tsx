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
  if (currencies.length < 2) return null;
  return (
    <label className="currency-select">
      <span className="sr-only">Display currency</span>
      <select
        aria-label="Display currency"
        value={currency}
        disabled={busy}
        onChange={async (event) => {
          setBusy(true);
          try {
            await guestClient('session/currency', {
              method: 'PATCH',
              body: JSON.stringify({ currency: event.currentTarget.value }),
            });
            router.refresh();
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
  );
}
