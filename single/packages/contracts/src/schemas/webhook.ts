import { z, partialWithoutDefaults } from '../zod.js';

export const PublicWebhookEventSchema = z.enum([
  'order.placed',
  'order.status_changed',
  'order.delivered',
  'payment.captured',
  'payment.refunded',
  'pms.posted',
  'pms.failed',
]);

export const CreateWebhookSubscriptionSchema = z.object({
  status: z.enum(['active', 'disabled']).default('active'),
  name: z.string().trim().min(1).max(100),
  url: z.string().url().max(2048),
  events: z
    .array(PublicWebhookEventSchema)
    .min(1)
    .max(7)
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
