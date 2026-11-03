import { z } from '../zod.js';

/** FIRS e-invoicing — `12` §3.2.12 Domain FE, `14` §1.1. */
export const FirsInvoiceTypeSchema = z.enum(['b2c', 'b2b', 'b2g']);
export type FirsInvoiceType = z.infer<typeof FirsInvoiceTypeSchema>;

export const FirsRecordStatusSchema = z.enum([
  'pending',
  'transmitted',
  'cleared',
  'reported',
  'rejected',
  'failed',
]);
export type FirsRecordStatus = z.infer<typeof FirsRecordStatusSchema>;

export const FirsBuyerSchema = z
  .object({
    tin: z.string().min(1).max(20),
    name: z.string().min(1).max(200),
  })
  .nullable();
export type FirsBuyer = z.infer<typeof FirsBuyerSchema>;

export const FirsBlockSchema = z.object({
  provider: z.string().min(1),
  invoiceType: FirsInvoiceTypeSchema,
  status: FirsRecordStatusSchema,
  invoiceNumber: z.string().min(1),
  merchantTin: z.string().min(1).max(20),
  buyer: FirsBuyerSchema,
  firsReference: z.string().nullable(),
  firsQr: z.string().nullable(),
  transmittedAt: z.string().datetime().nullable(),
  clearedAt: z.string().datetime().nullable(),
  reportedAt: z.string().datetime().nullable(),
});
export type FirsBlock = z.infer<typeof FirsBlockSchema>;

/** Per-hotel adapter configuration (admin-managed) — `FR-FE-001/010/011`. */
export const FirsProviderModeSchema = z.enum(['live', 'sandbox', 'disabled']);
export type FirsProviderMode = z.infer<typeof FirsProviderModeSchema>;

export const FirsClearanceOverrideSchema = z.object({
  reason: z.string().trim().min(10).max(500),
});
export type FirsClearanceOverride = z.infer<typeof FirsClearanceOverrideSchema>;

export const FirsRecordQuerySchema = z.object({
  propertyId: z.string().uuid(),
  status: FirsRecordStatusSchema.optional(),
  orderId: z.string().uuid().optional(),
});
export type FirsRecordQuery = z.infer<typeof FirsRecordQuerySchema>;
