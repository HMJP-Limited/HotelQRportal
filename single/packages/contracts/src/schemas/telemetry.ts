import { z } from '../zod.js';

export const WebVitalSchema = z.object({
  id: z.string().max(120),
  name: z.enum(['CLS', 'FCP', 'FID', 'INP', 'LCP', 'TTFB']),
  value: z.number().finite().nonnegative(),
  rating: z.enum(['good', 'needs-improvement', 'poor']),
  navigationType: z.string().max(80),
  path: z.string().startsWith('/').max(300),
});
export type WebVital = z.infer<typeof WebVitalSchema>;
