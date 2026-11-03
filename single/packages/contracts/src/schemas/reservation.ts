import { z } from '../zod.js';

export const ReservationHandoffResponseSchema = z.object({
  url: z
    .string()
    .url()
    .refine((value) => new URL(value).protocol === 'https:'),
});

export type ReservationHandoffResponse = z.infer<typeof ReservationHandoffResponseSchema>;
