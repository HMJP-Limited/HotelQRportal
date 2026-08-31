import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { PhoneEncryptionService } from './phone-encryption.service.js';

describe('FR-GS-007 phone envelope encryption', () => {
  it('round-trips without exposing the phone in the stored envelope', () => {
    const service = new PhoneEncryptionService(
      new ConfigService({
        nodeEnv: 'test',
        privacy: {
          encryptionKey: Buffer.alloc(32, 7).toString('base64'),
          encryptionKeyId: 'test-v1',
        },
      }),
    );
    const phone = '+2348012345678';
    const encrypted = service.encrypt(phone);

    expect(encrypted).toMatch(/^enc:v1:test-v1:/);
    expect(encrypted).not.toContain(phone);
    expect(service.decrypt(encrypted)).toBe(phone);
  });

  it('rejects malformed keys before any PII can be accepted', () => {
    expect(
      () =>
        new PhoneEncryptionService(
          new ConfigService({
            nodeEnv: 'production',
            privacy: { encryptionKey: 'not-a-32-byte-key', encryptionKeyId: 'test-v1' },
          }),
        ),
    ).toThrow(/32-byte key/);
  });
});
