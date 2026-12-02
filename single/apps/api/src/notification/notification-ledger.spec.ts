import { describe, expect, it } from 'vitest';
import { maskNotificationRecipient } from './notification-ledger.service.js';

describe('notification recipient masking', () => {
  it.each([
    ['staff@example.test', 's***@example.test'],
    ['a@example.test', 'a***@example.test'],
    ['First.Last+reports@example.test', 'F***@example.test'],
    ['"staff@hotel"@example.test', '"***@example.test'],
    ['+2348012345678', '••••5678'],
    ['push-subscription-id', 'Private recipient'],
    ['', 'Private recipient'],
    ['@example.test', 'Private recipient'],
    ['staff@', 'Private recipient'],
  ])('masks %s without revealing the full recipient', (recipient, expected) => {
    expect(maskNotificationRecipient(recipient)).toBe(expected);
  });

  it(
    'handles adversarial input with repeated separators in bounded time',
    { timeout: 1000 },
    () => {
      const prefix = 'staff' + '@'.repeat(250_000);
      expect(maskNotificationRecipient(prefix + 'example.test')).toBe('s***@example.test');
      expect(maskNotificationRecipient(prefix)).toBe('Private recipient');
      expect(maskNotificationRecipient('staff'.repeat(250_000))).toBe('Private recipient');
    },
  );
});
