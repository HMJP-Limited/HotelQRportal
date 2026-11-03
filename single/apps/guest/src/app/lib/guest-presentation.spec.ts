import { describe, expect, it } from 'vitest';
import { GuestPresentationSchema } from '@hotelqr/contracts';
import { featuredMenuItem, guestWelcome, searchMenu } from './guest-presentation';

describe('guest presentation behaviour', () => {
  it('shares regional English welcome copy and keeps Arabic independent', () => {
    const settings = GuestPresentationSchema.parse({
      copy: {
        'en-NG': { heading: 'Welcome to the pool', subheading: 'Take your time' },
        ar: { heading: 'مرحباً' },
      },
    });
    expect(guestWelcome(settings, { language: 'en', daypart: 'lunch' }).heading).toBe(
      'Welcome to the pool',
    );
    expect(guestWelcome(settings, { language: 'ar', daypart: 'lunch' }).heading).toBe('مرحباً');
    expect(guestWelcome(settings, { language: 'fr', daypart: 'lunch' }).heading).toBe('Menu');
  });
  it('uses the current daypart for Express and a preset welcome for Resort', () => {
    expect(
      guestWelcome(GuestPresentationSchema.parse({}), { language: 'en', daypart: 'breakfast' })
        .heading,
    ).toBe('Breakfast, delivered.');
    expect(
      guestWelcome(GuestPresentationSchema.parse({ design: 'resort' }), {
        language: 'en',
        daypart: 'lunch',
      }).heading,
    ).toBe('A taste of the good life.');
  });
  it('handles an empty menu when choosing a featured item or searching', () => {
    expect(featuredMenuItem([], null)).toBeUndefined();
    expect(searchMenu([], 'jollof')).toEqual([]);
  });
});
