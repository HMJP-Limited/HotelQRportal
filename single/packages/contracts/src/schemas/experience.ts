import { z } from '../zod.js';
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

export const ServiceRequestTypeSchema = z.enum([
  'waiter',
  'bill',
  'housekeeping',
  'towels',
  'concierge',
  'spa',
]);
export type ServiceRequestType = z.infer<typeof ServiceRequestTypeSchema>;

export const ServiceOfferSchema = z.object({
  type: ServiceRequestTypeSchema,
  available: z.boolean(),
  priceMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  outletMenuItemId: z.string().uuid().nullable(),
});
export type ServiceOffer = z.infer<typeof ServiceOfferSchema>;

export const CreateServiceRequestSchema = z
  .object({
    type: ServiceRequestTypeSchema,
    details: z.string().trim().min(3).max(1000).nullable().default(null),
    quantity: z.number().int().min(1).max(10).nullable().default(null),
    requestedFor: z.string().datetime().nullable().default(null),
  })
  .superRefine((value, context) => {
    if (value.type === 'towels' && value.quantity === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'Towel quantity is required',
      });
    }
    if (value.type === 'concierge' && value.details === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['details'],
        message: 'Tell the concierge what you need',
      });
    }
    if (value.type === 'spa' && (value.details === null || value.requestedFor === null)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: value.details === null ? ['details'] : ['requestedFor'],
        message: 'Spa requests require a treatment and preferred time',
      });
    }
  });
export type CreateServiceRequest = z.infer<typeof CreateServiceRequestSchema>;

export const ServiceRequestSchema = z.object({
  id: z.string().uuid(),
  outletId: z.string().uuid(),
  type: ServiceRequestTypeSchema,
  status: z.enum(['open', 'claimed', 'completed']),
  locationLabel: z.string().min(1),
  assignedSection: z.string().nullable(),
  assignedStaffId: z.string().uuid().nullable(),
  details: z.string().nullable(),
  quantity: z.number().int().positive().nullable(),
  requestedFor: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type ServiceRequest = z.infer<typeof ServiceRequestSchema>;

export const DeliveryProofContentTypeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']);
export const CreateDeliveryProofUploadSchema = z.object({
  contentType: DeliveryProofContentTypeSchema,
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(5 * 1024 * 1024),
});
export type CreateDeliveryProofUpload = z.infer<typeof CreateDeliveryProofUploadSchema>;

export const DeliveryProofUploadResponseSchema = z.object({
  proofId: z.string().uuid(),
  uploadUrl: z.string().url(),
  expiresAt: z.string().datetime(),
  requiredHeaders: z.record(z.string(), z.string()),
});
export type DeliveryProofUploadResponse = z.infer<typeof DeliveryProofUploadResponseSchema>;

export const ConfirmDeliveryProofSchema = z.object({ proofId: z.string().uuid() });
export type ConfirmDeliveryProof = z.infer<typeof ConfirmDeliveryProofSchema>;

export const DeliveryProofSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  contentType: DeliveryProofContentTypeSchema,
  sizeBytes: z.number().int().positive(),
  status: z.enum(['pending', 'confirmed']),
  confirmedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime(),
});

export const AllergyMessageInputSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});
export type AllergyMessageInput = z.infer<typeof AllergyMessageInputSchema>;

export const AllergyMessageSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  senderType: z.enum(['guest', 'kitchen']),
  senderName: z.string().min(1).max(160),
  body: z.string().min(1).max(1000),
  createdAt: z.string().datetime(),
});
export type AllergyMessage = z.infer<typeof AllergyMessageSchema>;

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
