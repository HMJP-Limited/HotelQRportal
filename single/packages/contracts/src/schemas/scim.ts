import { z } from '../zod.js';

export const ScimUserInputSchema = z.object({
  schemas: z.array(z.string()).optional(),
  externalId: z.string().trim().min(1).max(255).optional(),
  userName: z.string().trim().email(),
  active: z.boolean().default(true),
  name: z.object({ formatted: z.string().trim().min(1).max(160) }).optional(),
});
export type ScimUserInput = z.infer<typeof ScimUserInputSchema>;

export const ScimPatchSchema = z.object({
  schemas: z.array(z.string()).optional(),
  Operations: z
    .array(
      z.object({
        op: z
          .string()
          .transform((value) => value.toLowerCase())
          .pipe(z.enum(['add', 'replace', 'remove'])),
        path: z.string().optional(),
        value: z.unknown().optional(),
      }),
    )
    .min(1)
    .max(50),
});
export type ScimPatch = z.infer<typeof ScimPatchSchema>;

export const ScimUserResourceSchema = z.object({
  schemas: z.array(z.string()),
  id: z.string().uuid(),
  externalId: z.string().optional(),
  userName: z.string().email(),
  active: z.boolean(),
  name: z.object({ formatted: z.string() }),
  meta: z.object({ resourceType: z.literal('User'), created: z.string().datetime() }),
});

export const ScimListResponseSchema = z.object({
  schemas: z.array(z.string()),
  totalResults: z.number().int().nonnegative(),
  startIndex: z.number().int().positive(),
  itemsPerPage: z.number().int().nonnegative(),
  Resources: z.array(ScimUserResourceSchema),
});
