import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { MfaService } from './mfa.service.js';

const encryptionKey = Buffer.alloc(32, 7).toString('base64');

function service() {
  return new MfaService(
    new ConfigService({
      nodeEnv: 'test',
      mfa: { encryptionKey, issuer: 'HotelQR Test' },
    }),
  );
}

describe('MfaService', () => {
  it('verifies RFC 6238 SHA-1 TOTP vectors with a one-step clock tolerance', () => {
    const mfa = service();
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

    expect(mfa.verify(secret, '287082', 59_000)).toBe(true);
    expect(mfa.verify(secret, '287082', 89_000)).toBe(true);
    expect(mfa.verify(secret, '287082', 120_000)).toBe(false);
    expect(mfa.verify(secret, 'not-six-digits', 59_000)).toBe(false);
  });

  it('encrypts authenticator secrets with authenticated encryption', () => {
    const mfa = service();
    const secret = 'JBSWY3DPEHPK3PXP';
    const envelope = mfa.encrypt(secret);

    expect(envelope).toMatch(/^mfa:v1:/);
    expect(envelope).not.toContain(secret);
    expect(mfa.decrypt(envelope)).toBe(secret);
    // Flip authenticated bytes, not a base64 character that may decode identically.
    for (const segment of [2, 3, 4]) {
      const parts = envelope.split(':');
      const bytes = Buffer.from(parts[segment]!, 'base64url');
      bytes[0] = bytes[0]! ^ 1;
      parts[segment] = bytes.toString('base64url');
      expect(() => mfa.decrypt(parts.join(':'))).toThrow();
    }
  });

  it('generates a standards-compatible provisioning URI without exposing the key elsewhere', () => {
    const enrollment = service().generate('manager@example.com');

    expect(enrollment.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(enrollment.provisioningUri).toContain(
      'otpauth://totp/HotelQR%20Test%3Amanager%40example.com',
    );
    expect(enrollment.provisioningUri).toContain(`secret=${enrollment.secret}`);
    expect(enrollment.provisioningUri).toContain('digits=6&period=30');
  });

  it('rejects malformed encryption keys', () => {
    expect(
      () =>
        new MfaService(
          new ConfigService({
            nodeEnv: 'production',
            mfa: { encryptionKey: 'too-short', issuer: 'HotelQR' },
          }),
        ),
    ).toThrow('base64-encoded 32-byte key');
  });
});
