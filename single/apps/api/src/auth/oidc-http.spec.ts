import { describe, expect, it } from 'vitest';
import { isPublicOidcAddress, oidcUrl } from './oidc-http.js';
describe('corporate identity endpoint network boundary', () => {
  it.each([
    'https://localhost:3000',
    'http://identity.example.com',
    'https://127.0.0.1',
    'https://[::1]',
    'https://user:pass@identity.example.com',
    'https://identity.example.com:8443',
    'https://identity.example.com/#secret',
  ])('rejects unsafe provider URL %s', (value) => expect(() => oidcUrl(value)).toThrow());
  it.each([
    '10.1.2.3',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.2.1',
    '192.168.0.1',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
  ])('rejects private or reserved IPv4 %s', (address) =>
    expect(isPublicOidcAddress(address, 4)).toBe(false),
  );
  it.each([
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
  ])('rejects private and mapped IPv6 %s', (address) =>
    expect(isPublicOidcAddress(address, 6)).toBe(false),
  );
  it('accepts public IPv4 and IPv6 provider addresses', () => {
    expect(isPublicOidcAddress('64.233.164.84', 4)).toBe(true);
    expect(isPublicOidcAddress('2a00:1450:4010:c07::54', 6)).toBe(true);
    expect(oidcUrl('https://accounts.google.com').origin).toBe('https://accounts.google.com');
  });
});
