import { describe, it, expect } from 'vitest';
import { command, trusted, signedCard, portalOrigin } from './bridge';
describe('staff native bridge', () => {
  it('permits only the configured HTTPS host and port', () => {
    const base = portalOrigin('https://staff.example.org/');
    expect(trusted(base + '/kds', base)).toBe(true);
    for (const url of [
      'http://staff.example.org',
      'https://staff.example.org.evil.test',
      'https://staff.example.org@evil.test',
      'https://staff.example.org:8080',
      'file:///data',
      'javascript:alert(1)',
    ])
      expect(trusted(url, base)).toBe(false);
    expect(() => portalOrigin('http://staff.example.org')).toThrow();
  });
  it('only extracts signed reference candidates and never navigates to scanned links', () => {
    const token = 'v1.' + 'a'.repeat(24) + '.' + 'b'.repeat(43);
    expect(signedCard('https://order.example.org/r/' + token + '?next=menu')).toBe(token);
    expect(signedCard('https://example.org/login')).toBeUndefined();
    expect(signedCard('javascript:alert(1)')).toBeUndefined();
  });
  it('rejects unexpected native actions and invalid print data', () => {
    expect(command('{"type":"scan"}')).toEqual({ type: 'scan' });
    for (const s of [
      '{',
      'null',
      '{"type":"url"}',
      '{"type":"print","pdf":"https://example.org/card"}',
    ])
      expect(command(s)).toBeNull();
  });
});
