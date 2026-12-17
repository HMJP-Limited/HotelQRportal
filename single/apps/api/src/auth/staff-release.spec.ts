import { it, expect } from 'vitest';
import { releaseSchema, checkVersion } from './staff-release.js';
const policy = {
  platform: 'android' as const,
  minimum: '1.0.3',
  latest: '1.0.10',
  url: 'https://play.google.com/store/apps/details?id=com.hotelqr.staffnative',
};
it('requires an approved HTTPS host and ordered version limits', () => {
  expect(releaseSchema.safeParse({ ...policy, minimum: '1.0.11' }).success).toBe(false);
  for (const url of [
    'https://play.google.com.bad.example',
    'http://play.google.com',
    'https://user@play.google.com',
    'javascript:alert(1)',
  ])
    expect(releaseSchema.safeParse({ ...policy, url }).success).toBe(false);
});
it('applies numeric version thresholds at sign-in and on subsequent checks', () => {
  for (const installed of [null, '', '1.0.2', '1.0.4-bad'])
    expect(() => checkVersion(policy, installed)).toThrow();
  expect(checkVersion(policy, '1.0.3')).toEqual(policy);
  expect(checkVersion(policy, '1.0.10')).toBeUndefined();
  expect(checkVersion(undefined, '1.0.0')).toBeUndefined();
});
