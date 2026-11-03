import { z } from '../zod.js';

export const WarehouseDatasetSchema = z.enum([
  'order_events',
  'payments',
  'service_requests',
  'loyalty_entries',
]);
export type WarehouseDataset = z.infer<typeof WarehouseDatasetSchema>;

export const WarehouseExportQuerySchema = z.object({
  dataset: WarehouseDatasetSchema,
  cursor: z.string().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
export type WarehouseExportQuery = z.infer<typeof WarehouseExportQuerySchema>;

export const WarehouseExportResponseSchema = z.object({
  schemaVersion: z.literal('2026-09-01'),
  propertyId: z.string().uuid(),
  dataset: WarehouseDatasetSchema,
  generatedAt: z.string().datetime(),
  records: z.array(z.record(z.string(), z.unknown())),
  nextCursor: z.string().nullable(),
});
export type WarehouseExportResponse = z.infer<typeof WarehouseExportResponseSchema>;
