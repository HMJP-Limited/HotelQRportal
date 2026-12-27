import { z } from '../zod.js';

export const serviceUnitsSchema = z.number().int().min(1).max(99);
export const waiverSchema = z.string().trim().min(5).max(200);
const counted = {
  value: z
    .number()
    .int()
    .min(1)
    .max(Math.floor(2147483647 / 99)),
  scope: z.enum(['all', 'food', 'categories']),
  categoryIds: z.array(z.string().uuid()).max(200),
};
const percent = z.number().int().min(0).max(10000); // hundredths of one percent
export const ServiceChargePlanSchema = z
  .object({
    outlets: z.record(
      z.string().uuid(),
      z
        .object({
          enabled: z.boolean(),
          percentBps: percent.nullable(),
          specialRateId: z.string().uuid().nullable(),
        })
        .strict(),
    ),
    specialRates: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string().trim().min(1).max(80),
            enabled: z.boolean(),
            rate: z.discriminatedUnion('type', [
              z.object({ type: z.literal('tray'), ...counted }).strict(),
              z.object({ type: z.literal('person'), ...counted }).strict(),
              z.object({ type: z.literal('percent'), value: percent.positive() }).strict(),
              z
                .object({
                  type: z.literal('fixed'),
                  value: z.number().int().min(1).max(2147483647),
                })
                .strict(),
            ]),
          })
          .strict(),
      )
      .max(100),
  })
  .strict()
  .superRefine((plan, ctx) => {
    for (const { rate } of plan.specialRates) {
      if (
        'scope' in rate &&
        ((rate.scope === 'categories') !== rate.categoryIds.length > 0 ||
          new Set(rate.categoryIds).size !== rate.categoryIds.length)
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Select at least one eligible category for a category rate.',
        });
    }
    const ids = new Set(plan.specialRates.map((r) => r.id));
    if (
      ids.size !== plan.specialRates.length ||
      Object.values(plan.outlets).some((o) => o.specialRateId && !ids.has(o.specialRateId))
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'Each special rate must be unique and assignments must reference an existing rate.',
      });
  });
export type ServiceChargePlan = z.infer<typeof ServiceChargePlanSchema>;
export const defaultOutletCharge = {
  enabled: true,
  percentBps: null,
  specialRateId: null,
} as const;
