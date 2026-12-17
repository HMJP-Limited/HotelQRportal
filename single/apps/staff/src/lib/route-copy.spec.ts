import { describe, expect, it } from 'vitest';
import { translateRouteText } from './route-copy.js';

describe('operational route copy', () => {
  it('translates high-frequency operational and accessibility phrases', () => {
    expect(translateRouteText('Live tickets', 'fr')).toBe('Tickets en direct');
    expect(translateRouteText('Why is this item unavailable?', 'pcm')).toBe(
      'Why this item no dey?',
    );
    expect(translateRouteText('Welcome, Ada', 'fr')).toBe('Bienvenue, Ada');
  });
  it('preserves dynamic domain values and English source copy', () => {
    expect(translateRouteText('ORD-1042', 'fr')).toBe('ORD-1042');
    expect(translateRouteText('Live tickets', 'en')).toBe('Live tickets');
    expect(translateRouteText('Live tickets', 'ar')).toBe('التذاكر الحالية');
    expect(translateRouteText('My orders', 'ar')).toBe('طلباتي');
    expect(translateRouteText('constructor', 'fr')).toBe('constructor');
  });
});
