import { z } from 'zod';
import { AllergenTagSchema } from './menu.js';

export const OrderReviewInputSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback: z.string().trim().max(2000).nullable().default(null),
});
export type OrderReviewInput = z.infer<typeof OrderReviewInputSchema>;

export const OrderReviewSchema = OrderReviewInputSchema.extend({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OrderReview = z.infer<typeof OrderReviewSchema>;

export const ServiceRequestTypeSchema = z.enum(['waiter', 'bill']);
export type ServiceRequestType = z.infer<typeof ServiceRequestTypeSchema>;

export const ServiceRequestSchema = z.object({
  id: z.string().uuid(),
  outletId: z.string().uuid(),
  type: ServiceRequestTypeSchema,
  status: z.enum(['open', 'claimed', 'completed']),
  locationLabel: z.string().min(1),
  assignedSection: z.string().nullable(),
  assignedStaffId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type ServiceRequest = z.infer<typeof ServiceRequestSchema>;

export const DeliveryExceptionInputSchema = z
  .object({
    itemId: z.string().uuid(),
    type: z.enum(['missing', 'substituted']),
    reason: z.string().trim().min(3).max(500),
    substituteOutletMenuItemId: z.string().uuid().nullable().default(null),
    allergenAcknowledgements: z.array(AllergenTagSchema).default([]),
  })
  .superRefine((value, context) => {
    if (value.type === 'substituted' && !value.substituteOutletMenuItemId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['substituteOutletMenuItemId'],
        message: 'A replacement item is required for a substitution',
      });
    }
    if (value.type === 'missing' && value.substituteOutletMenuItemId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['substituteOutletMenuItemId'],
        message: 'A missing-item report cannot include a replacement',
      });
    }
    if (value.type === 'missing' && value.allergenAcknowledgements.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allergenAcknowledgements'],
        message: 'Allergen acknowledgements apply only to a replacement item',
      });
    }
  });
export type DeliveryExceptionInput = z.infer<typeof DeliveryExceptionInputSchema>;
