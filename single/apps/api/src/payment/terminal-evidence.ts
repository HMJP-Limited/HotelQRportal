import { z } from 'zod';
export const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{3,48}$/);
export const bankRef = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9.|/_-]{3,79}$/);
export const slipReference = bankRef.refine(
  (v) => !/^\d{13,19}$/.test(v) && !v.includes('//'),
  'Use a complete transaction reference. Never enter a payment card number.',
);
export const evidence = z.strictObject({
  terminal: code,
  channel: z.enum(['transfer', 'card']),
  checked: z.literal(true),
});
