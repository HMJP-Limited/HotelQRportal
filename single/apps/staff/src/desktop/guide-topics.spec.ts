import { describe, expect, it } from 'vitest';
import { staffNavigation } from '../lib/staff-navigation.js';
import { guideTopics } from './guide-topics.js';

function titles(...roles: string[]) {
  const pages = staffNavigation({
    id: 'operator',
    name: 'Operator',
    email: 'operator@example.invalid',
    roles: roles.map((role) => ({ role, propertyId: 'hotel' })),
  }).map((item) => item.to);
  return guideTopics(pages, pages.includes('/assisted-orders')).map((topic) => topic.title);
}

describe('POS guide', () => {
  it('only offers account and device help before sign-in', () => {
    expect(guideTopics().map((topic) => topic.title)).toEqual([
      'Sign in to the POS',
      'Terminal approval',
    ]);
  });
  it('includes payment instructions only when Till is available', () => {
    for (const role of [
      'front_desk',
      'waiter',
      'kitchen',
      'runner',
      'bar',
      'accountant',
      'manager',
      'property_admin',
    ]) {
      expect(titles(role)).not.toContain('Collect cash');
    }
    expect(titles('group_admin')).toContain('Collect cash');
    const combined = titles('front_desk', 'cashier');
    expect(combined).toEqual(
      expect.arrayContaining([
        'Collect cash',
        'Bank transfer',
        'POS terminal payment',
        'My orders',
      ]),
    );
    expect(new Set(combined).size).toBe(combined.length);
  });
  it('matches instructions to operational workspaces', () => {
    expect(titles('bar')).toContain('Kitchen and bar');
    expect(titles('runner')).toContain('Deliver an order');
    expect(titles('accountant')).toContain('Open a business day');
    expect(titles('kitchen')).not.toContain('Place an order');
    expect(titles('front_desk')).toContain('Incoming orders');
  });
});
