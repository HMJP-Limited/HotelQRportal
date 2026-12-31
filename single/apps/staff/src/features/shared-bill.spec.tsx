import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OutletAmounts, type SharedBill } from './shared-bill.js';

const money = (value: number) => '₦' + (value / 100).toLocaleString('en-NG');
const portion = (outlet: string, net: number) => ({
  outlet,
  net,
  due: 0,
  code: '',
  section: '',
  voided: false,
  items: [],
});

describe('Order list outlet amounts', () => {
  it('shows the outlet values even after payment and combines multiple sections', () => {
    const bill: SharedBill = {
      total: 2600000,
      remaining: 0,
      portions: [
        portion('Outside Pool Bar', 800000),
        portion('Restaurant', 1500000),
        portion('Restaurant', 300000),
      ],
    };
    const html = renderToStaticMarkup(<OutletAmounts bill={bill} money={money} />);
    expect(html).toContain('Outside Pool Bar <b>₦8,000</b>');
    expect(html).toContain('Restaurant <b>₦18,000</b>');
    expect(html.match(/Restaurant/g)).toHaveLength(1);
  });
  it('omits labels for a regular order', () => {
    expect(renderToStaticMarkup(<OutletAmounts money={money} />)).toBe('');
  });
});
