import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const positive = z.number().int().min(1);
const method = z.enum([
  'cash_on_delivery',
  'manual_pos',
  'manual_transfer',
  'room_charge',
  'card',
  'transfer',
  'ussd',
  'terminal',
]);
export const policySchema = z
  .object({
    version: z.number().int().nonnegative().default(0),
    mode: z.enum(['pool', 'instant', 'off']).default('pool'),
    settlements: z.boolean().default(false),
    rulesOnly: z.boolean().default(false),
    enabled: z.boolean().default(false),
    wallets: z.boolean().default(false),
    critical: positive.max(1000).default(20),
    windows: z
      .array(
        z
          .object({
            outlet: z.union([z.literal('*'), z.string().uuid()]),
            type: z.enum(['guest', 'pickup', 'table', 'room', 'breakfast', 'any']),
            minutes: positive.min(15).max(480),
          })
          .strict(),
      )
      .max(500)
      .default([]),
    validity: positive.min(15).max(480).default(30),
    paid: positive.max(10080).default(15),
    unpaid: positive.max(43200).default(720),
    same: positive.max(43200).default(1440),
    target: positive.max(1000).default(200),
    limit: positive.max(1000).default(500),
    batch: positive.max(100).default(25),
    low: positive.max(1000).default(50),
    autoExpand: z.boolean().default(false),
    provider: z.enum(['titan-paystack', 'wema-bank']).default('titan-paystack'),
    autoAssign: z.boolean().default(true),
    printSender: z.boolean().default(true),
    printReference: z.boolean().default(true),
    largeExcessPercent: positive.max(10000).default(20),
    print: z.boolean().default(true),
    code: z.enum(['off', 'qr', 'barcode']).default('barcode'),
    terminals: z
      .array(
        z.object({
          outlet: z.string().uuid(),
          terminal: z.string().regex(/^TERM_[a-zA-Z0-9_-]{1,80}$/),
        }),
      )
      .max(100)
      .default([]),
    rules: z
      .array(
        z
          .object({
            outlet: z.union([z.literal('*'), z.string().uuid()]),
            surface: z.enum(['guest', 'staff', 'desktop', 'mobile']),
            methods: z.array(method).max(8),
          })
          .strict(),
      )
      .max(500)
      .default([]),
  })
  .strict()
  .refine(
    (p) =>
      new Set(p.windows.map((w) => w.outlet + w.type)).size === p.windows.length &&
      p.target <= p.limit &&
      p.low <= p.limit &&
      new Set(p.rules.map((r) => r.outlet + r.surface)).size === p.rules.length &&
      new Set(p.terminals.map((t) => t.terminal)).size === p.terminals.length,
    'Check limits and duplicate rules or terminals',
  );
export type Policy = z.infer<typeof policySchema>;
export const policyOf = (value: unknown) => policySchema.parse(value ?? {});
export type Surface = Policy['rules'][number]['surface'];
export async function staffSurface(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
): Promise<Surface> {
  if (!actor.familyId) return 'staff';
  const s = await db.staffRefreshSession.findFirst({
    where: { id: actor.familyId, userId: actor.id, revokedAt: null },
    select: { mobilePlatform: true },
    orderBy: { createdAt: 'desc' },
  });
  return s?.mobilePlatform === 'windows' ? 'desktop' : s?.mobilePlatform ? 'mobile' : 'staff';
}
// Classic methods still respect the hotel-wide switches in Payment Providers.
export function available(
  property: { collectionPolicy?: unknown; checkoutMethods: string[] },
  outlet: string,
  surface: Surface,
) {
  const p = policyOf(property.collectionPolicy);
  if (!p.enabled && !p.rulesOnly) return property.checkoutMethods;
  const rule = (id: string) => p.rules.find((r) => r.surface === surface && r.outlet === id);
  const methods = rule(outlet)?.methods ?? rule('*')?.methods ?? property.checkoutMethods;
  return [
    ...new Set(
      methods.filter((m) =>
        m === 'transfer'
          ? p.enabled && p.mode !== 'off'
          : m === 'terminal'
            ? p.enabled && surface !== 'guest' && p.terminals.some((t) => t.outlet === outlet)
            : m === 'ussd'
              ? p.enabled
              : property.checkoutMethods.includes(m),
      ),
    ),
  ];
}
export const minute = 60000;
export function releaseAt(p: Policy, closed: Date, paid: boolean) {
  return new Date(+closed + (paid ? p.paid : p.unpaid) * minute);
}
export const instruction = z.object({
  accountName: z.string().min(1),
  accountNumber: z.string().regex(/^\d{10}$/),
  bankName: z.string().min(1),
});
export const attempt = z
  .object({
    replacePoolRef: z
      .string()
      .regex(/^HQ[A-F0-9]{18}$/)
      .optional(),
    channel: z.enum(['transfer', 'ussd', 'terminal']),
    renewRef: z
      .string()
      .regex(/^HQ[A-F0-9]{18}$/)
      .optional(),
    email: z.string().email().max(254).optional(),
    terminal: z.string().max(100).optional(),
  })
  .strict();
export type Attempt = z.infer<typeof attempt>;
export function lookupCode(id: string) {
  return 'HQ' + id.replaceAll('-', '').slice(0, 16).toUpperCase();
}

// Code 128 C packs two digits per module group, so the same 64-bit
// reference fits narrow thermal rolls without truncating the identifier.
export function slipBarcode(id: string) {
  return BigInt('0x' + lookupCode(id).slice(2))
    .toString()
    .padStart(20, '0');
}

export function slipOrderFilter(input: unknown) {
  if (typeof input !== 'string') return;
  const code = input.trim();
  const legacy =
    /^hotelqr:receipt:([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(code);
  if (legacy) return legacy[1]!.toLowerCase();
  const hex = /^HQ[a-f0-9]{16}$/i.test(code)
    ? code.slice(2).toLowerCase()
    : /^\d{20}$/.test(code)
      ? BigInt(code).toString(16).padStart(16, '0')
      : '';
  if (hex.length !== 16) return;
  return { startsWith: hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12) + '-' };
}

export function validityFor(
  cfg: Policy,
  o: {
    outletId: string;
    roomId: string | null;
    tableId: string | null;
    idempotencyKey: string | null;
  },
  surface: Surface,
) {
  const type =
    surface === 'guest'
      ? 'guest'
      : o.idempotencyKey?.startsWith('breakfast:')
        ? 'breakfast'
        : o.roomId
          ? 'room'
          : o.tableId
            ? 'table'
            : 'pickup';
  for (const outlet of [o.outletId, '*'])
    for (const k of [type, 'any']) {
      const rule = cfg.windows.find((w) => w.outlet === outlet && w.type === k);
      if (rule) return rule.minutes;
    }
  return cfg.validity;
}

export function mismatch(expected: number, amount: number, threshold: number) {
  return amount < expected
    ? 'Short payment'
    : (amount - expected) * 100 >= expected * threshold
      ? 'Large excess payment · priority verification'
      : 'Excess payment';
}
