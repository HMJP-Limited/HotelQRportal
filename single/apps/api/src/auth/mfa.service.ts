import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

@Injectable()
export class MfaService {
  private readonly key: Buffer;
  private readonly issuer: string;

  constructor(config: ConfigService) {
    const encoded = config.get<string>('mfa.encryptionKey');
    if (!encoded && config.get<string>('nodeEnv') === 'production') {
      throw new Error('MFA_ENCRYPTION_KEY must be configured in production');
    }
    this.key = encoded
      ? decodeKey(encoded)
      : createHash('sha256')
          .update('hotelqr-development-mfa-key-change-before-production')
          .digest();
    this.issuer = config.get<string>('mfa.issuer') ?? 'HotelQR';
  }

  generate(email: string) {
    const secret = base32Encode(randomBytes(20));
    const label = encodeURIComponent(`${this.issuer}:${email}`);
    const issuer = encodeURIComponent(this.issuer);
    return {
      secret,
      provisioningUri: `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`,
    };
  }

  verify(secret: string, code: string, now = Date.now()) {
    if (!/^\d{6}$/.test(code)) return false;
    const supplied = Buffer.from(code);
    for (const offset of [-1, 0, 1]) {
      const expected = Buffer.from(totp(secret, Math.floor(now / 30_000) + offset));
      if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return true;
    }
    return false;
  }

  encrypt(secret: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [
      'mfa:v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  decrypt(envelope: string) {
    const [marker, version, iv, tag, ciphertext] = envelope.split(':');
    if (`${marker}:${version}` !== 'mfa:v1' || !iv || !tag || !ciphertext)
      throw new Error('Invalid MFA secret envelope');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}

function totp(secret: string, counter: number) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(binary).padStart(6, '0');
}

function base32Encode(input: Buffer) {
  let bits = '';
  for (const byte of input) bits += byte.toString(2).padStart(8, '0');
  let output = '';
  for (let index = 0; index < bits.length; index += 5) {
    output += ALPHABET[Number.parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)];
  }
  return output;
}

function base32Decode(input: string) {
  let bits = '';
  for (const char of input) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('Invalid MFA secret');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8)
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

function decodeKey(value: string) {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw new Error('MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
  }
  return key;
}
