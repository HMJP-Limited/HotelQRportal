import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';

describe('NFR-SEC-004 staff passwords', () => {
  it('stores a salted scrypt hash and verifies it', async () => {
    const encoded = await hashPassword('correct horse battery staple');

    expect(encoded).toMatch(/^scrypt\$/);
    await expect(verifyPassword('correct horse battery staple', encoded)).resolves.toBe(true);
    await expect(verifyPassword('wrong', encoded)).resolves.toBe(false);
  });
});
