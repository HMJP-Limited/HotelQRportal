import { describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { WebhookSecretService } from './webhook-secret.service.js';

describe('WebhookSecretService', () => {
  it('encrypts subscriber secrets with authenticated encryption', () => {
    const service = new WebhookSecretService(
      new ConfigService({ privacy: { encryptionKey: Buffer.alloc(32, 7).toString('base64') } }),
    );
    const secret = service.generate();
    const envelope = service.encrypt(secret);
    expect(envelope).not.toContain(secret);
    expect(service.decrypt(envelope)).toBe(secret);
  });
});
