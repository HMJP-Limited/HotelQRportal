import { z, partialWithoutDefaults } from '../zod.js';

export const SchedulableStaffRoleSchema = z.enum([
  'manager',
  'hotel_manager',
  'supervisor',
  'security',
  'kitchen',
  'bar',
  'waiter',
  'runner',
  'front_desk',
]);

const StaffShiftFieldsSchema = z.object({
  userId: z.string().uuid(),
  outletId: z.string().uuid().nullable().default(null),
  role: SchedulableStaffRoleSchema,
  section: z.string().trim().min(1).max(80).nullable().default(null),
  floor: z.string().trim().min(1).max(80).nullable().default(null),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  notes: z.string().trim().max(500).nullable().default(null),
});

export const CreateStaffShiftSchema = StaffShiftFieldsSchema.refine(
  (value) => value.startsAt < value.endsAt,
  {
    path: ['endsAt'],
    message: 'Shift end must be after its start',
  },
);
export type CreateStaffShift = z.infer<typeof CreateStaffShiftSchema>;

export const UpdateStaffShiftSchema = partialWithoutDefaults(StaffShiftFieldsSchema).extend({
  status: z.enum(['scheduled', 'completed']).optional(),
});
export type UpdateStaffShift = z.infer<typeof UpdateStaffShiftSchema>;

export const ScheduleRangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((value) => value.from <= value.to, {
    path: ['to'],
    message: 'Analytics end date must not precede the start date',
  });
export type ScheduleRange = z.infer<typeof ScheduleRangeSchema>;

export const AnalyticsRangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    outletId: z.string().uuid().optional(),
  })
  .refine((value) => value.from <= value.to, {
    path: ['to'],
    message: 'Analytics end date must not precede the start date',
  });
export type AnalyticsRange = z.infer<typeof AnalyticsRangeSchema>;

export const StaffShiftSchema = z.object({
  id: z.string().uuid(),
  propertyId: z.string().uuid(),
  outletId: z.string().uuid().nullable(),
  userId: z.string().uuid(),
  role: SchedulableStaffRoleSchema,
  section: z.string().nullable(),
  floor: z.string().nullable(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  status: z.enum(['scheduled', 'completed', 'cancelled']),
  notes: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const PropertyAnalyticsSchema = z.object({
  propertyId: z.string().uuid(),
  currency: z.string().length(3),
  timeZone: z.string(),
  from: z.string(),
  to: z.string(),
  totalOrders: z.number().int().nonnegative(),
  completedOrders: z.number().int().nonnegative(),
  cancelledOrders: z.number().int().nonnegative(),
  grossRevenueMinor: z.number().int(),
  refundMinor: z.number().int(),
  netRevenueMinor: z.number().int(),
  averageOrderMinor: z.number().int(),
  cartStarts: z.number().int().nonnegative(),
  placedCarts: z.number().int().nonnegative(),
  abandonedCarts: z.number().int().nonnegative(),
  conversionRate: z.number().min(0).max(1),
  averageRating: z.number().min(1).max(5).nullable(),
  ratingCount: z.number().int().nonnegative(),
  recommendationOpportunities: z.number().int().nonnegative(),
  recommendationAttachments: z.number().int().nonnegative(),
  recommendationAttachmentRate: z.number().min(0).max(1),
  reservationHandoffs: z.number().int().nonnegative(),
  reservationHandoffSources: z.array(
    z.object({ source: z.enum(['guest_qr', 'native_app']), count: z.number().int().nonnegative() }),
  ),
  daily: z.array(z.object({ date: z.string(), orders: z.number(), revenueMinor: z.number() })),
  peakHours: z.array(z.object({ hour: z.string(), orderCount: z.number() })),
  outlets: z.array(
    z.object({
      outletId: z.string().uuid(),
      name: z.string(),
      orders: z.number(),
      revenueMinor: z.number(),
    }),
  ),
  paymentMethods: z.array(z.object({ method: z.string(), orderCount: z.number() })),
  items: z.array(
    z.object({
      outletMenuItemId: z.string().uuid(),
      name: z.string(),
      quantity: z.number(),
      revenueMinor: z.number(),
      orderCount: z.number(),
    }),
  ),
});
