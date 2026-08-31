'use client';

import type { CartResponse } from '@hotelqr/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { guestClient } from '../lib/guest-client';

export function CartActions({ cart }: { cart: CartResponse }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function update(itemId: string, body?: { quantity: number }) {
    setBusyId(itemId);
    setError('');
    try {
      await guestClient(`cart/items/${itemId}`, {
        method: body ? 'PATCH' : 'DELETE',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      router.refresh();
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
            <div>
              <h2>{item.name}</h2>
              {item.notes ? <p>{item.notes}</p> : null}
              {item.allergenConflictWarnings.length > 0 ? (
                <p className="warning-copy">
                  Acknowledged: {item.allergenConflictWarnings.join(', ')}
                </p>
              ) : null}
            </div>
            <strong>{money(item.linePriceMinor, cart.currency)}</strong>
            <label>
              <span className="sr-only">Quantity for {item.name}</span>
              <select
                value={item.quantity}
                disabled={busyId === item.id}
                onChange={(event) =>
                  void update(item.id, { quantity: Number(event.currentTarget.value) })
                }
              >
                {Array.from({ length: 10 }, (_, index) => index + 1).map((quantity) => (
                  <option key={quantity} value={quantity}>
                    {quantity}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="text-button"
              type="button"
              disabled={busyId === item.id}
              onClick={() => void update(item.id)}
            >
              Remove
            </button>
          </article>
        ))}
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {cart.items.length > 0 ? (
        <Link className="primary-link" href="/checkout">
          Continue to checkout
        </Link>
      ) : (
        <Link className="primary-link" href="/menu">
          Browse the menu
        </Link>
      )}
    </>
  );
}

function money(value: string, currency: string) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(
    Number(value) / 100,
  );
}
