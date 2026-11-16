import { z } from '../zod.js';
export const NotificationChannelSchema = z.enum(['email', 'sms', 'push']);
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;
export const NotificationEventSchema = z.enum([
  'order.accepted',
  'order.cancelled',
  'order.ready',
  'runner.at_door',
  'order.delivered',
  'delivery.missing',
  'delivery.substituted',
  'report.ready',
]);
export type NotificationEvent = z.infer<typeof NotificationEventSchema>;
export const NOTIFICATION_EVENTS = [
  {
    id: 'order.accepted',
    name: 'Order accepted',
    description: 'The kitchen confirms the order.',
    channels: ['email', 'sms', 'push'],
    defaults: ['sms'],
    variables: ['hotel_name', 'outlet_name', 'order_number', 'eta_minutes'],
    sample: {
      hotel_name: 'Ternopil Dew',
      outlet_name: 'Palm Court',
      order_number: 'HQ-1042',
      eta_minutes: '20',
    },
  },
  {
    id: 'order.cancelled',
    name: 'Order cancelled',
    description: 'An active order is cancelled.',
    channels: ['email', 'sms', 'push'],
    defaults: ['sms'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'order.ready',
    name: 'Order ready',
    description: 'The kitchen finishes preparing an order.',
    channels: ['email', 'sms', 'push'],
    defaults: ['sms', 'push'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'runner.at_door',
    name: 'Runner on the way',
    description: 'The runner dispatches the order.',
    channels: ['email', 'sms', 'push'],
    defaults: ['sms', 'push'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'order.delivered',
    name: 'Order delivered',
    description: 'The runner confirms delivery.',
    channels: ['email', 'sms', 'push'],
    defaults: ['push'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'delivery.missing',
    name: 'Missing item resolved',
    description: 'A missing-item adjustment is recorded.',
    channels: ['email', 'sms', 'push'],
    defaults: ['push'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'delivery.substituted',
    name: 'Item substituted',
    description: 'An agreed substitution is recorded.',
    channels: ['email', 'sms', 'push'],
    defaults: ['push'],
    variables: ['hotel_name', 'outlet_name', 'order_number'],
    sample: { hotel_name: 'Ternopil Dew', outlet_name: 'Palm Court', order_number: 'HQ-1042' },
  },
  {
    id: 'report.ready',
    name: 'Report ready',
    description:
      'A report is ready for its authorized recipients. Schedules and recipient preferences still apply.',
    channels: ['email'],
    defaults: ['email'],
    variables: ['hotel_name', 'report_title', 'period', 'quality', 'version', 'report_url'],
    sample: {
      hotel_name: 'Ternopil Dew',
      report_title: 'Daily operations',
      period: '15 November 2026',
      quality: 'Final',
      version: '1',
      report_url: 'https://qr-admin.example.invalid/reports/library?report=sample',
    },
  },
] as const;
export const NotificationLocaleSchema = z.enum(['en', 'pcm', 'fr']);
export type NotificationLocale = z.infer<typeof NotificationLocaleSchema>;
const text = z
  .string()
  .trim()
  .min(1)
  .max(3000)
  .refine(
    (v) =>
      Array.from(v).every((character) => {
        const code = character.charCodeAt(0);
        return (code >= 32 && code !== 127) || code === 9 || code === 10 || code === 13;
      }),
    'Control characters are not allowed',
  );
export const SaveNotificationTemplateSchema = z
  .object({
    event: NotificationEventSchema,
    channel: NotificationChannelSchema,
    locale: NotificationLocaleSchema,
    subject: z
      .string()
      .trim()
      .max(150)
      .refine((v) => !/[\r\n]/.test(v), 'Use a single-line subject'),
    body: text,
    revision: z.number().int().nonnegative(),
  })
  .strict();
export type SaveNotificationTemplate = z.infer<typeof SaveNotificationTemplateSchema>;
export const PreviewNotificationTemplateSchema = SaveNotificationTemplateSchema.omit({
  revision: true,
});
export const SaveNotificationRuleSchema = z
  .object({
    event: NotificationEventSchema,
    enabled: z.boolean(),
    channels: z
      .array(NotificationChannelSchema)
      .max(3)
      .refine((a) => new Set(a).size === a.length, 'Duplicate channels'),
    emailRecipientIds: z
      .array(z.string().uuid())
      .max(50)
      .refine((a) => new Set(a).size === a.length, 'Duplicate recipients')
      .default([]),
    revision: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((v, c) => {
    const event = NOTIFICATION_EVENTS.find((e) => e.id === v.event)!;
    if (v.channels.some((channel) => !(event.channels as readonly string[]).includes(channel)))
      c.addIssue({
        code: 'custom',
        path: ['channels'],
        message: 'A channel is unavailable for this event',
      });
    if (v.enabled && !v.channels.length)
      c.addIssue({ code: 'custom', path: ['channels'], message: 'Select at least one channel' });
    if (
      v.event !== 'report.ready' &&
      v.enabled &&
      v.channels.includes('email') &&
      !v.emailRecipientIds.length
    )
      c.addIssue({
        code: 'custom',
        path: ['emailRecipientIds'],
        message: 'Select verified staff email recipients',
      });
  });
export type SaveNotificationRule = z.infer<typeof SaveNotificationRuleSchema>;
export const NotificationHistoryQuerySchema = z
  .object({
    channel: z.enum(['email', 'sms', 'push']).optional(),
    status: z
      .enum([
        'queued',
        'sending',
        'accepted',
        'delivered',
        'failed',
        'unknown',
        'skipped',
        'cancelled',
        'bounced',
        'complained',
      ])
      .optional(),
    event: z.string().max(80).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict()
  .superRefine((v, c) => {
    if (v.from && v.to && new Date(v.from) > new Date(v.to))
      c.addIssue({ code: 'custom', path: ['to'], message: 'End must follow start' });
  });
export type NotificationHistoryQuery = z.infer<typeof NotificationHistoryQuerySchema>;
export const NotificationRetrySchema = z
  .object({ acknowledgeDuplicateRisk: z.boolean().default(false) })
  .strict();
export interface NotificationTemplateView {
  event: NotificationEvent;
  channel: NotificationChannel;
  locale: NotificationLocale;
  subject: string;
  body: string;
  revision: number;
  custom: boolean;
  updatedAt: string | null;
}
export interface NotificationRuleView extends SaveNotificationRule {
  custom: boolean;
  updatedAt: string | null;
}
export interface NotificationHistoryItem {
  id: string;
  event: string;
  channel: string;
  status: string;
  recipient: string;
  provider: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
  source: 'notification' | 'report';
  canRetry: boolean;
}
export interface NotificationHistoryView {
  items: NotificationHistoryItem[];
  nextCursor: string | null;
}
