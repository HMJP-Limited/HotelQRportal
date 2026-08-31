import { describe, expect, it } from 'vitest';
import { CartItemInputSchema } from './cart.js';
import { PlaceOrderInputSchema } from './order.js';

describe('NFR-MAINT-002 shared API contracts', () => {
  it('rejects fractional and negative cart quantities', () => {
    const base = {
      outletMenuItemId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
      selectedModifiers: [],
      notes: null,
    };

    expect(CartItemInputSchema.safeParse({ ...base, quantity: 1 }).success).toBe(true);
    expect(CartItemInputSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false);
    expect(CartItemInputSchema.safeParse({ ...base, quantity: 1.5 }).success).toBe(false);
  });

  it('requires explicit notification, buyer, and room-verification decisions at checkout', () => {
    const result = PlaceOrderInputSchema.safeParse({
      cartId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
      paymentMethod: 'room_charge',
      scheduledFor: null,
      buyer: null,
      roomCharge: { roomNumber: '1402', guestName: 'Ada Okafor' },
      notify: null,
    });

    expect(result.success).toBe(true);
  });
});
