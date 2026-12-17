import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
export const terminalPolicy = z
  .object({
    name: z.string().trim().min(1).max(50),
    outletId: z.union([z.literal(''), z.string().uuid()]),
    printer: z.string().trim().max(220),
    start: z.enum([
      '',
      '/',
      '/assisted-orders',
      '/assisted-orders/cashier',
      '/assisted-orders/table-checks',
      '/runner',
      '/kds',
      '/finance',
      '/manager',
      '/reports',
    ]),
    cash: z.boolean(),
    idleLock: z.boolean().optional(),
    shiftHours: z.number().int().min(1).max(24).optional(),
    station: z.enum(['all', 'general', 'hot', 'cold', 'bar', 'pastry']).optional(),
    channel: z.enum(['pilot', 'stable']).optional(),
  })
  .strict();

type Assignment = { propertyId: string; outletId?: string | null };
// A locked till requires the account itself to be outlet-scoped. Never transform a
// property-wide administrator into an outlet-level administrator.
export function checkTerminal(
  device: { platform: string; terminal: unknown; status: string; propertyId: string },
  roles: Assignment[],
) {
  if (device.platform !== 'windows') return;
  const policy = terminalPolicy.safeParse(device.terminal);
  if (device.status !== 'approved' || !policy.success)
    throw new ForbiddenException('Approve this terminal in QR Admin.');
  if (
    policy.data.outletId &&
    (!roles.length ||
      roles.some((r) => r.propertyId !== device.propertyId || r.outletId !== policy.data.outletId))
  )
    throw new ForbiddenException('This terminal requires an account assigned only to its outlet.');
  return policy.data;
}
