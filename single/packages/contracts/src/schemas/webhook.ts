import { z, partialWithoutDefaults } from '../zod.js';

export const PublicWebhookEventSchema = z.enum([
  'order.placed',
  'order.status_changed',
  'order.delivered',
  'payment.captured',
  'payment.refunded',
  'pms.posted',
  'pms.failed',
  'transfer.queued',
  'transfer.checking',
  'transfer.attention',
  'transfer.cleared',
  'transfer.rejected',
  'payroll.submitted',
  'payroll.approved',
  'payroll.declined',
  'workforce.submitted',
  'workforce.approved',
  'workforce.declined',
  'ledger.posted',
  'inventory.document',
  'hotel.control',
  'support.changed',
  'shift.changed',
  'stock.moved',
  'report.changed',
  'expense.changed',
  'access.changed',
  'audit.recorded',
  'breakfast.recorded',
  'notification.created',
  'split.changed',
  'delivery.exception',
  'transfer.disputed',
  'executive.changed',
  'reservation.changed',
  'guest.request',
  'payment.reversal',
  'staff.group',
  'staff.help',
  'staff.task',
  'inventory.operation',
  'inventory.count',
  'rostering.changed',
  'room.service',
  'ledger.closed',
  'desk.closed',
  'access.duty',
  'desktop.release',
  'campaign.changed',
  'manager.request',
  'menu.changed',
  'outlet.changed',
  'printer.changed',
  'reports.schedule',
  'room.changed',
  'service.changed',
  'department.changed',
  'device.changed',
  'shift.extension',
  'inventory.reserved',
  'supplier.changed',
  'delivery.proof',
]);

export const CreateWebhookSubscriptionSchema = z.object({
  status: z.enum(['active', 'disabled']).default('active'),
  name: z.string().trim().min(1).max(100),
  url: z.string().url().max(2048),
  events: z
    .array(PublicWebhookEventSchema)
    .min(1)
    .max(PublicWebhookEventSchema.options.length)
    .transform((events) => [...new Set(events)]),
});

export const UpdateWebhookSubscriptionSchema = partialWithoutDefaults(
  CreateWebhookSubscriptionSchema,
).extend({
  status: z.enum(['active', 'disabled']).optional(),
});

export type PublicWebhookEvent = z.infer<typeof PublicWebhookEventSchema>;
export type CreateWebhookSubscription = z.infer<typeof CreateWebhookSubscriptionSchema>;
export type UpdateWebhookSubscription = z.infer<typeof UpdateWebhookSubscriptionSchema>;
