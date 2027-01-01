import { describe, expect, it } from 'vitest';
import { renderEscPosTicket } from './printer.service.js';

describe('FR-KT-008 ESC/POS ticket rendering', () => {
  it('renders prominent allergens, modifiers, instructions, and a cut command safely', () => {
    const payload = renderEscPosTicket({
      kind: 'kot',
      number: 'K-104',
      dailyNumber: '0104',
      outletName: 'Palm Kitchen',
      destination: 'Room 402',
      placedAt: new Date('2026-09-05T10:00:00.000Z'),
      notes: 'Guest called kitchen\u001b@ twice',
      items: [
        {
          quantity: 2,
          lineMinor: 600000,
          name: 'Jollof rice',
          modifiers: ['Extra chicken'],
          allergens: ['peanuts', 'milk'],
          notes: 'No pepper',
        },
      ],
    });
    expect([...payload.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...payload.subarray(-4)]).toEqual([0x1d, 0x56, 0x41, 0x03]);
    const text = payload.toString('utf8');
    expect(text).toContain('TICKET TOTAL NGN 6000.00');
    expect(text).toContain('Signature:');
    expect(text).toContain('I certify');
    expect(text).toContain('ORDER #K-104\nRecord ID: 0104');
    expect(text).toContain('2 x Jollof rice');
    expect(text).toContain('+ Extra chicken');
    expect(text).toContain('ALLERGENS: PEANUTS, MILK');
    expect(text).toContain('SPECIAL: No pepper');
    expect(text.indexOf('\u001b@')).toBe(0);
    expect(text.lastIndexOf('\u001b@')).toBe(0);
  });
});
