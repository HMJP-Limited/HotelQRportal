import { z } from 'zod';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { PmsPostingInput, PmsPostingResult } from '../pms/pms.service.js';

const endpoint = z
  .string()
  .url()
  .refine((value) => {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
  });
const connection = z.object({
  propertyId: z.string().uuid(),
  url: endpoint,
  token: z.string().min(32),
});
const pms = connection.extend({
  token: connection.shape.token.optional(),
  vendor: z.enum(['opera', 'protel', 'cloudbeds', 'mews']),
  start: z.string().datetime(),
});
const terminal = connection.extend({
  outletId: z.string().uuid(),
  target: z.string().min(1),
  terminalId: z.string().min(1),
  provider: z.enum(['paystack', 'interswitch', 'moniepoint', 'custom']),
});
function find<T extends { propertyId: string }>(
  schema: z.ZodType<T>,
  raw: string | undefined,
  match: (v: T) => boolean,
) {
  if (!raw) return;
  try {
    const rows = z.array(schema).parse(JSON.parse(raw)).filter(match);
    return rows.length === 1 ? rows[0] : undefined;
  } catch {
    return;
  }
}
export const folioDestination = (propertyId: string, vendor: string) =>
  find(
    pms,
    process.env.HOTELQR_FOLIO_BRIDGES,
    (v) => v.propertyId === propertyId && v.vendor === vendor && Date.parse(v.start) <= Date.now(),
  );
export function folioBridge(propertyId: string, vendor: string, managedToken?: string) {
  const target = folioDestination(propertyId, vendor);
  const token = managedToken ?? target?.token;
  if (target && token) return { ...target, token };
}
export const terminalBridge = (propertyId: string, outletId: string, target: string) =>
  find(
    terminal,
    process.env.HOTELQR_TERMINAL_BRIDGES,
    (v) => v.propertyId === propertyId && v.target === target && v.outletId === outletId,
  );

async function call(config: z.infer<typeof connection>, key: string, body: object) {
  try {
    const res = await fetch(config.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + config.token,
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error();
    const data = z.record(z.string(), z.unknown()).parse(await res.json());
    if (!data || !Object.entries(body).every(([k, v]) => data[k] === v)) throw Error();
    return data;
  } catch {
    throw new ServiceUnavailableException(
      'Bridge could not verify the transaction. Reconcile before retrying.',
    );
  }
}

export async function postToHotel(
  propertyId: string,
  vendor: string,
  key: string,
  posting: PmsPostingInput,
  reverse = false,
  config = folioBridge(propertyId, vendor),
): Promise<PmsPostingResult> {
  if (
    !config ||
    config.propertyId !== propertyId ||
    config.vendor !== vendor ||
    !posting.folioRef ||
    !Number.isSafeInteger(posting.amountMinor) ||
    posting.amountMinor <= 0
  )
    return { success: false, error: 'Missing verified PMS connection or folio' };
  const operation = reverse ? 'reverse' : 'post';
  const reference = reverse ? 'reverse:' + key : key;
  try {
    const result = await call(config, reference, {
      vendor,
      propertyId,
      operation,
      reference,
      original: key,
      orderId: posting.orderId,
      folioRef: posting.folioRef,
      currency: posting.currency,
      amountMinor: posting.amountMinor,
    });
    if (
      result.status !== (reverse ? 'reversed' : 'posted') ||
      !z.string().min(1).max(128).safeParse(result.transactionId).success
    )
      throw Error();
    return {
      success: true,
      folioRef: posting.folioRef,
      rawResponse: { transactionId: result.transactionId },
    };
  } catch {
    return {
      success: false,
      error: 'PMS posting unconfirmed. Reconcile using the original reference.',
    };
  }
}
export async function terminalSettlement(
  config: z.infer<typeof terminal>,
  sale: { amountMinor: number; currency: string; orderId: string; reference: string },
) {
  const { provider, propertyId, outletId, target, terminalId } = config;
  const reply = await call(config, 'lookup:' + sale.reference, {
    operation: 'lookup',
    provider,
    propertyId,
    outletId,
    target,
    terminalId,
    ...sale,
  });
  if (reply.status === 'pending') return;
  if ((reply.status === 'declined' || reply.status === 'expired') && reply.final === true)
    return { final: reply.status } as const;
  if (
    reply.status !== 'captured' ||
    !z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{3,79}$/)
      .safeParse(reply.transactionId)
  )
    throw new ConflictException('No confirmed terminal payment. Check the original transaction.');
  return String(reply.transactionId);
}
