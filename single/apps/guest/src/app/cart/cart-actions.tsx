'use client';

import type { CartResponse, GuestPropertyContext } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { guestClient } from '../lib/guest-client';
import { displayMoney } from '../lib/display-money';
import { GuestImage } from '../components/guest-image';

export function CartActions({
  cart,
  context,
}: {
  cart: CartResponse;
  context: GuestPropertyContext;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState('');

  async function update(itemId: string, body?: { quantity: number }) {
    setBusyId(itemId);
    setError('');
    try {
      await guestClient(`cart/items/${itemId}`, {
        method: body ? 'PATCH' : 'DELETE',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      startTransition(() => router.refresh());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Cart could not be updated.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="cart-lines">
        {cart.items.map((item) => (
          <article className="cart-line" key={item.id}>
            <GuestImage src={item.imageUrl} alt={item.name} className="commerce-item-photo" />
            <div className="cart-line__body">
              <div className="cart-line__heading">
                <h2>{item.name}</h2>
                <strong>{displayMoney(item.linePriceMinor, context)}</strong>
              </div>
              {item.notes ? <p>{item.notes}</p> : null}
              {item.allergenConflictWarnings.length > 0 ? (
                <p className="warning-copy">
                  Acknowledged: {item.allergenConflictWarnings.join(', ')}
                </p>
              ) : null}
              <div className="cart-line__controls">
                <div
                  className="quantity-stepper"
                  role="group"
                  aria-label={`Quantity for ${item.name}`}
                >
                  <button
                    type="button"
                    aria-label={`Decrease ${item.name}`}
                    disabled={busyId !== null || refreshing || item.quantity <= 1}
                    onClick={() => void update(item.id, { quantity: item.quantity - 1 })}
                  >
                    −
                  </button>
                  <output aria-label={`Quantity for ${item.name}`}>{item.quantity}</output>
                  <button
                    type="button"
                    aria-label={`Increase ${item.name}`}
                    disabled={busyId !== null || refreshing || item.quantity >= 99}
                    onClick={() => void update(item.id, { quantity: item.quantity + 1 })}
                  >
                    +
                  </button>
                </div>
                <button
                  className="text-button"
                  type="button"
                  disabled={busyId !== null || refreshing}
                  onClick={() => void update(item.id)}
                >
                  Remove
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
