import { z } from 'zod';

export const PosHeaderLayoutSchema = z.enum(['command_row', 'title_bar', 'compact']);
export type PosHeaderLayout = z.infer<typeof PosHeaderLayoutSchema>;

export const posHeaderLabels: Record<PosHeaderLayout, string> = {
  command_row: 'Corrected command row',
  title_bar: 'Top title-bar menu',
  compact: 'Compact menu',
};

export const PosHeaderPolicyEditSchema = z.strictObject({
  revision: z.int().nonnegative(),
  defaultLayout: PosHeaderLayoutSchema,
  overrides: z
    .record(z.uuid(), PosHeaderLayoutSchema)
    .refine((value) => Object.keys(value).length <= 500),
});
export type PosHeaderPolicyEdit = z.infer<typeof PosHeaderPolicyEditSchema>;

export const defaultPosHeaderLayout: PosHeaderLayout = 'command_row';
