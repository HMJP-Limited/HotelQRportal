import { describe, expect, it } from 'vitest';
import type { PlaceOrderResponse } from '@hotelqr/contracts';
import { buildReceiptPdf } from './receipt-pdf.js';

describe('receipt PDF', () => {
  it('emits a self-contained PDF and tolerates unsupported menu glyphs', async () => {
    const receipt: PlaceOrderResponse = {
      order: {
        id: 'a5199e3c-5a6e-4f58-a4e2-4dd05ab8f925',
        number: 'ORD-101',
        status: 'delivered',
        revision: 2,
        currency: 'NGN',
        scheduledFor: null,
        items: [
          {
            id: 'fb0302f9-39e4-41f0-8301-bc2d96606995',
            name: 'Jollof 🍚',
            quantity: 2,
            lineMinor: '500000',
          },
        ],
        totalsMinor: {
          itemsSubtotal: '500000',
          ofWhichVat: '34884',
          serviceCharge: '50000',
          gratuity: '0',
          total: '550000',
        },
      },
      firs: null,
      etaSeconds: 0,
      status: 'delivered',
    };
    const bytes = await buildReceiptPdf(receipt, 'Example Hotel');
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(700);
  });
});
