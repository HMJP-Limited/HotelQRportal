import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Envelope encryption with explicit version/key ID and property/kind/version associated data. */
export class CredentialVault {
  private readonly keys = new Map<string, Buffer>();

  constructor(keyringJson: string | undefined, private readonly activeKeyId: string | undefined) {
    if (!keyringJson) return;
    let keys: unknown;
    try { keys = JSON.parse(keyringJson); } catch { throw new Error('Invalid vault keyring'); }
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) throw new Error('Invalid vault keyring');
    for (const [id, encoded] of Object.entries(keys)) {
      if (!/^[a-zA-Z0-9_-]{1,40}$/.test(id) || typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw new Error('Invalid vault key encoding');
      const key = Buffer.from(encoded, 'base64');
      if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('Vault keys must contain exactly 32 bytes');
      this.keys.set(id, key);
    }
    if (!activeKeyId || !this.keys.has(activeKeyId)) throw new Error('Vault active key is unavailable');
  }

  get available() { return Boolean(this.activeKeyId && this.keys.has(this.activeKeyId)); }

  seal(value: Record<string, string>, binding: string): string {
    const key = this.activeKeyId && this.keys.get(this.activeKeyId);
    if (!key) throw new Error('Vault encryption is not configured');
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.from(binding, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return ['v1', this.activeKeyId, nonce.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  open(envelope: string, binding: string): Record<string, string> {
    try {
      if (envelope.length > 32768) throw new Error();
      const [version, id, nonceText, tagText, ciphertext, extra] = envelope.split('.');
      if (version !== 'v1' || extra !== undefined || !id || !nonceText || !tagText || !ciphertext) throw new Error();
      if (![nonceText, tagText, ciphertext].every((value) => /^[A-Za-z0-9_-]+$/.test(value))) throw new Error();
      if (![nonceText, tagText, ciphertext].every((value) => Buffer.from(value, 'base64url').toString('base64url') === value)) throw new Error();
      const key = this.keys.get(id);
      const nonce = Buffer.from(nonceText, 'base64url');
      const tag = Buffer.from(tagText, 'base64url');
      if (!key || nonce.length !== 12 || tag.length !== 16) throw new Error();
      const decipher = createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(Buffer.from(binding, 'utf8'));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]);
      const value: unknown = JSON.parse(plaintext.toString('utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some((entry) => typeof entry !== 'string')) throw new Error();
      return value as Record<string, string>;
    } catch {
      // Intentionally omit ciphertext, key IDs and native crypto/provider errors.
      throw new Error('Vault credential authentication failed');
    }
  }
}
