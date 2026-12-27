import { createHmac } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { authLookupDigest } from './auth-digest.js';
import { hashPassword, verifyPassword } from './password.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('keeps existing lookup keys, recovery codes and salted profile PINs usable', async () => {
  const secret = 'test-lookup-key';
  vi.stubEnv('AUTH_LOOKUP_SECRET', secret);
  const legacy = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  for (const value of ['password:staff@example.test', 'badge:42', 'id:RECOVERY', 'équipe']) {
    expect(await authLookupDigest(value)).toEqual(legacy(value));
  }
  const input = 'pos:station:employee:stored-hash:391564';
  const stored = await hashPassword(legacy(input));
  expect(await verifyPassword(await authLookupDigest(input), stored)).toBe(true);
  expect(await verifyPassword(await authLookupDigest(input + '1'), stored)).toBe(false);
});

it('fails closed without a production lookup key', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  for (const name of ['AUTH_LOOKUP_SECRET', 'SESSION_SIGNING_SECRET', 'JWT_SECRET'])
    vi.stubEnv(name, undefined);
  await expect(authLookupDigest('badge:42')).rejects.toThrow('must be configured');
});
