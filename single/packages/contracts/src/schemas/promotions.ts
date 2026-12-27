import { z } from '../zod.js';
import { MoneyMinorSchema } from './money.js';

export const PromoCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{2,31}$/);
export const PromoChannelSchema = z.enum(['guest_qr', 'guest_app', 'staff']);
const section = z.enum(['food', 'drinks', 'services']);
const money = z.int().positive().max(2147483647);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);

export const PromotionCampaignSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(100),
    enabled: z.boolean(),
    code: PromoCodeSchema.nullable(),
    kind: z.enum(['fixed', 'percent']),
    value: money,
    outletIds: z.array(z.uuid()).max(100),
    menuSections: z.array(section).max(3),
    menuItemIds: z.array(z.uuid()).max(200),
    channels: z.array(PromoChannelSchema).max(3),
    startsAt: local.nullable(),
    endsAt: local.nullable(),
    daysOfWeek: z.array(z.int().min(0).max(6)).max(7),
    dailyStart: time.nullable(),
    dailyEnd: time.nullable(),
    minimumMinor: money.nullable(),
    maximumMinor: money.nullable(),
    maxUses: z.int().positive().max(1000000).nullable(),
    budgetMinor: money.nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'percent' && value.value > 10000)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter a percentage up to 100%.' });
    if (value.startsAt && value.endsAt && value.endsAt <= value.startsAt)
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'End must come after start.' });
    if (!!value.dailyStart !== !!value.dailyEnd)
      ctx.addIssue({ code: 'custom', path: ['dailyEnd'], message: 'Enter both daily times.' });
  });

export const CampaignDiscountSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  amountMinor: MoneyMinorSchema,
  listSubtotalMinor: MoneyMinorSchema,
});
export const PromoCodeStateSchema = z.object({
  code: PromoCodeSchema,
  status: z.enum(['applied', 'better_offer', 'unavailable']),
});
export type PromotionCampaign = z.infer<typeof PromotionCampaignSchema>;
export type PromoChannel = z.infer<typeof PromoChannelSchema>;
export type CampaignDiscount = z.infer<typeof CampaignDiscountSchema>;
export type PromoCodeState = z.infer<typeof PromoCodeStateSchema>;
