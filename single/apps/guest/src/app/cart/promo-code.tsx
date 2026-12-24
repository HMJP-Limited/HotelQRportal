'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PromoCodeSchema, type PromoCodeState } from '@hotelqr/contracts';
import { guestClient } from '../lib/guest-client';

export function PromoCode({ code }: { code?: PromoCodeState }) {
  const router = useRouter();
  const [value, edit] = useState(code?.code ?? '');
  const [status, setStatus] = useState(code?.status);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setStatus(code?.status);
  }, [code?.code, code?.status]);
  async function apply(next: string | null) {
    setError('');
    const parsed = next === null ? null : PromoCodeSchema.safeParse(next);
    if (parsed && !parsed.success) {
      setError('Enter a valid promo code.');
      return;
    }
    setBusy(true);
    try {
      const result = await guestClient<{ promoCode?: PromoCodeState }>('cart/promotion', {
        method: 'PUT',
        body: JSON.stringify({ code: parsed?.data ?? null }),
      });
      edit(result.promoCode?.code ?? '');
      setStatus(result.promoCode?.status);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The code could not be checked.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="guest-promo-code"
      onSubmit={(event) => {
        event.preventDefault();
        void apply(value);
      }}
    >
      <label>
        Promo code
        <input
          value={value}
          disabled={busy}
          onChange={(event) => edit(event.target.value)}
          maxLength={32}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
      </label>
      <button type="submit" disabled={busy || !value.trim()}>
        Apply code
      </button>
      {status && (
        <button type="button" disabled={busy} onClick={() => void apply(null)}>
          Remove code
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {status && (
        <p role="status">
          {status === 'applied'
            ? 'Promo code applied.'
            : status === 'better_offer'
              ? 'A better offer is already applied.'
              : 'This code is unavailable for the current order.'}
        </p>
      )}
    </form>
  );
}
