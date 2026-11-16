import { describe, it, expect } from 'vitest';
import {
  NOTIFICATION_EVENTS,
  SaveNotificationRuleSchema,
  SaveNotificationTemplateSchema,
  NotificationHistoryQuerySchema,
} from '@hotelqr/contracts';
import {
  defaultNotificationTemplate,
  validateNotificationTemplate,
  renderNotificationTemplate,
  notificationLocale,
} from './notification-catalogue.js';
describe('safe notification catalogue', () => {
  it('renders all supported events, channels and languages without unresolved variables', () => {
    for (const event of NOTIFICATION_EVENTS)
      for (const channel of event.channels)
        for (const locale of ['en', 'pcm', 'fr'] as const) {
          const t = defaultNotificationTemplate(event.id, channel, locale);
          validateNotificationTemplate(t);
          const r = renderNotificationTemplate(t, event.sample, channel);
          expect(r.body).not.toContain('{{');
          expect(r.body.length).toBeGreaterThan(10);
        }
  });
  it.each([
    '{{password}}',
    '{{constructor}}',
    '{{order_number',
    '{{order-number}}',
    '{{process.env}}',
  ])('rejects unsafe or malformed variable %s', (body) => {
    expect(() =>
      validateNotificationTemplate({
        event: 'order.ready',
        channel: 'email',
        subject: 'Ready',
        body,
      }),
    ).toThrow();
  });
  it('rejects unsupported channels and channel limits', () => {
    expect(() =>
      validateNotificationTemplate({
        event: 'report.ready',
        channel: 'sms',
        subject: '',
        body: 'Test',
      }),
    ).toThrow();
    expect(() =>
      validateNotificationTemplate({
        event: 'order.ready',
        channel: 'sms',
        subject: '',
        body: 'x'.repeat(481),
      }),
    ).toThrow();
    expect(() =>
      validateNotificationTemplate({
        event: 'order.ready',
        channel: 'push',
        subject: 'x'.repeat(101),
        body: 'Test',
      }),
    ).toThrow();
  });
  it('strips injected controls from substituted data and treats text as inert text', () => {
    expect(
      renderNotificationTemplate(
        { subject: '{{hotel_name}}', body: '{{hotel_name}}' },
        { hotel_name: 'Hotel\r\nBcc: attacker' },
        'email',
      ).subject,
    ).not.toMatch(/[\r\n]/);
    expect(
      renderNotificationTemplate(
        { subject: 'Test', body: '{{hotel_name}}' },
        { hotel_name: '<script>alert(1)</script>' },
        'email',
      ).body,
    ).toBe('<script>alert(1)</script>');
  });
  it('validates routing, selected recipients, unknown fields and date ranges', () => {
    expect(
      SaveNotificationRuleSchema.safeParse({
        event: 'order.ready',
        enabled: true,
        channels: ['email'],
        emailRecipientIds: [],
        revision: 0,
      }).success,
    ).toBe(false);
    expect(
      SaveNotificationRuleSchema.safeParse({
        event: 'report.ready',
        enabled: true,
        channels: ['push'],
        revision: 0,
      }).success,
    ).toBe(false);
    expect(NotificationHistoryQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(
      NotificationHistoryQuerySchema.safeParse({
        from: '2026-11-20T00:00:00Z',
        to: '2026-11-01T00:00:00Z',
      }).success,
    ).toBe(false);
    expect(
      SaveNotificationTemplateSchema.safeParse({
        event: 'order.ready',
        channel: 'email',
        locale: 'en',
        subject: 'a\nb',
        body: 'Test',
        revision: 0,
      }).success,
    ).toBe(false);
  });
  it('selects only supported language variants', () => {
    expect(notificationLocale('fr-FR')).toBe('fr');
    expect(notificationLocale('pcm-NG')).toBe('pcm');
    expect(notificationLocale('xx')).toBe('en');
  });
});
