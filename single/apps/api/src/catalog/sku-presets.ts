import { z } from 'zod';
import type { Prisma } from '@prisma/client';

const margin = z.number().int().min(0).max(35);
const preset = z
  .object({
    top: margin,
    bottom: margin,
    left: margin,
    right: margin,
    background: z.enum(['transparent', 'white', 'warm']),
    shadow: z.boolean(),
  })
  .strict();
export const presets = z.object({ red: preset, blue: preset, other: preset }).strict();
const defaults = {
  red: { top: 8, bottom: 8, left: 10, right: 10, background: 'transparent', shadow: true },
  blue: { top: 6, bottom: 6, left: 6, right: 6, background: 'warm', shadow: false },
  other: { top: 10, bottom: 10, left: 10, right: 10, background: 'transparent', shadow: true },
};
export async function readPresets(db: Pick<Prisma.TransactionClient, '$queryRaw'>, p: string) {
  const [record] = await db.$queryRaw<
    { value: unknown; version: number }[]
  >`SELECT settings->'photoPresets' AS value, coalesce((settings->>'photoVersion')::int,0) AS version FROM sku_options WHERE property_id=${p}`;
  return { version: record?.version ?? 0, values: presets.parse(record?.value ?? defaults) };
}
