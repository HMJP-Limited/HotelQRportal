import { z } from 'zod';

export const SsoStatusSchema = z.object({
  enabled: z.boolean(),
  issuer: z.string().nullable(),
});
export type SsoStatus = z.infer<typeof SsoStatusSchema>;

export const SsoExchangeSchema = z.object({
  code: z.string().min(32).max(512),
});
export type SsoExchange = z.infer<typeof SsoExchangeSchema>;
