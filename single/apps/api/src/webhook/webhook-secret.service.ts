import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'whsec:v1';

@Injectable()
export class WebhookSecretService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const configured = config.get<string>('privacy.encryptionKey');
    const base = configured
      ? Buffer.from(configured, 'base64')
      : Buffer.from('hotelqr-development-webhook-key-change-before-production');
    if (configured && base.length !== 32) {
      throw new Error('PII_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
    }
    this.key = createHash('sha256').update(base).update('\0public-webhook-secrets').digest();
  }

  generate() {
    return `whsec_${randomBytes(32).toString('base64url')}`;
  }

  encrypt(secret: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(PREFIX));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [
      PREFIX,
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      encrypted.toString('base64url'),
    ].join(':');
  }

  decrypt(envelope: string) {
    const [marker, version, iv, tag, ciphertext] = envelope.split(':');
    if (`${marker}:${version}` !== PREFIX || !iv || !tag || !ciphertext)
      throw new Error('Unsupported webhook secret envelope');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(PREFIX));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}
