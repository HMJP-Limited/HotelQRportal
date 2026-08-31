import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1';

/** AES-256-GCM envelope for the only guest PII stored by the platform. */
@Injectable()
export class PhoneEncryptionService {
  private readonly key: Buffer;
  private readonly keyId: string;

  constructor(config: ConfigService) {
    const configured = config.get<string>('privacy.encryptionKey');
    const nodeEnv = config.get<string>('nodeEnv') ?? 'development';
    if (!configured && nodeEnv === 'production') {
      throw new Error('PII_ENCRYPTION_KEY must be configured in production');
    }
    this.key = configured
      ? this.decodeKey(configured)
      : createHash('sha256')
          .update('hotelqr-development-pii-key-change-before-production')
          .digest();
    this.keyId = config.get<string>('privacy.encryptionKeyId') ?? 'hotelqr-local-v1';
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(this.keyId)) {
      throw new Error('PII_ENCRYPTION_KEY_ID contains unsupported characters');
    }
  }

  encrypt(phone: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`${PREFIX}:${this.keyId}`));
    const ciphertext = Buffer.concat([cipher.update(phone, 'utf8'), cipher.final()]);
    return [
      PREFIX,
      this.keyId,
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  isEnvelope(value: string): boolean {
    return value.startsWith(`${PREFIX}:${this.keyId}:`);
  }

  /** Keyed deterministic lookup for transient verification values; not reversible. */
  blindIndex(purpose: string, value: string): string {
    const normalized = value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
    return createHmac('sha256', this.key).update(`${purpose}\0${normalized}`).digest('base64url');
  }

  decrypt(envelope: string): string {
    const [marker, version, keyId, ivText, tagText, ciphertextText] = envelope.split(':');
    if (`${marker}:${version}` !== PREFIX || keyId !== this.keyId || !ivText || !tagText) {
      throw new Error('Unsupported phone encryption envelope');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivText, 'base64url'));
    decipher.setAAD(Buffer.from(`${PREFIX}:${keyId}`));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextText ?? '', 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  private decodeKey(value: string) {
    const key = Buffer.from(value, 'base64');
    if (
      key.length !== 32 ||
      key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')
    ) {
      throw new Error('PII_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
    }
    return key;
  }
}
