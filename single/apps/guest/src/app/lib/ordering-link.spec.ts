import { describe, expect, it } from 'vitest';
import { orderingLink } from './ordering-link';
const origin = 'https://order.example.test';
describe('guest ordering link destinations', () => {
  it('accepts an ordering link or signed reference for this hotel', () => {
    expect(orderingLink('/r/fixture-reference', origin)).toEqual({
      url: origin + '/r/fixture-reference',
    });
    expect(orderingLink('v1.fixture.signature', origin)).toEqual({
      url: origin + '/r/v1.fixture.signature',
    });
  });
  it('rejects external URLs, unexpected paths, credentials and empty references', () => {
    for (const value of [
      '',
      '/menu',
      '/r/',
      'https://other.test/r/ref',
      '//other.test/r/ref',
      'javascript:alert(1)',
      'https://u:p@order.example.test/r/ref',
      'x'.repeat(4097),
    ])
      expect(orderingLink(value, origin)).toHaveProperty('error');
  });
});
