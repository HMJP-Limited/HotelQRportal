import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { z } from 'zod';
import { instruction, type Attempt } from './collections-policy.js';

export function checkSignature(
  raw: Buffer,
  header: string | undefined,
  legacy: string | undefined,
  keys: Record<string, string>,
  now = Date.now(),
) {
  const deny = () => {
    throw new UnauthorizedException('Invalid Paystack signature');
  };
  const match = (expected: Buffer, value: string) =>
    /^[0-9a-f]{128}$/.test(value) && timingSafeEqual(expected, Buffer.from(value, 'hex'));
  if (keys.webhookSecret) {
    const fields = (header ?? '').split(',').map((v) => v.trim());
    const times = fields.filter((f) => f.startsWith('t='));
    const t = times[0]?.slice(2);
    if (
      times.length !== 1 ||
      !/^\d+$/.test(t) ||
      Math.abs(Math.floor(now / 1000) - Number(t)) > 300
    )
      deny();
    const valid = [
      keys.webhookSecret,
      ...(keys.previousWebhookSecret ? [keys.previousWebhookSecret] : []),
    ].some((secret) => {
      const mac = createHmac('sha512', secret)
        .update(t + '.')
        .update(raw)
        .digest();
      return fields.some(
        (v) => /^v1=whk_[^:]+:/.test(v) && match(mac, v.slice(v.indexOf(':') + 1)),
      );
    });
    if (!valid) deny();
  } else if (
    !keys.secretKey ||
    !match(createHmac('sha512', keys.secretKey).update(raw).digest(), legacy ?? '')
  )
    deny();
}
const id = z.union([z.string().min(1), z.number().int().safe()]).transform(String);
export const verified = z.object({
  id,
  reference: z.string().min(1).max(200),
  amount: z.number().int().positive().max(2147483647),
  currency: z.literal('NGN'),
  status: z.literal('success'),
  channel: z.string(),
  fees: z.number().int().nonnegative().max(2147483647).nullish(),
  paid_at: z.string().datetime({ offset: true }),
  authorization: z
    .object({
      sender_bank: z.string().nullish(),
      sender_bank_account_number: z.string().nullish(),
      receiver_bank_account_number: z.string().nullish(),
      receiver_bank: z.string().nullish(),
      narration: z.string().nullish(),
    })
    .nullish(),
  customer: z.object({ customer_code: z.string().nullish() }).nullish(),
  metadata: z.unknown().optional(),
});
export type Verified = z.infer<typeof verified>;
export const bankAccount = z.object({
  id,
  account_number: z.string().regex(/^\d{10}$/),
  account_name: z.string().min(1),
  bank: z.object({ name: z.string().min(1) }),
  active: z.literal(true),
  assigned: z.literal(true),
  customer: z.object({ customer_code: z.string().min(1) }),
});
export class CollectionGateway {
  constructor(readonly keys: Record<string, string>) {
    if (!keys?.secretKey)
      throw new ServiceUnavailableException('Configure Paystack in Payment Providers.');
  }
  async call(
    path: string,
    body?: unknown,
    observe?: (status: number, data: unknown) => void,
    method?: 'DELETE',
  ) {
    try {
      // Set only the path and query on a fixed origin. Never resolve input as a URL.
      if (!/^[a-zA-Z0-9_-]/.test(path) || /[\\#]/.test(path))
        throw new Error('Invalid Paystack path');
      const endpoint = new URL('https://api.paystack.co/');
      const query = path.indexOf('?');
      endpoint.pathname = query === -1 ? path : path.slice(0, query);
      if (query !== -1) endpoint.search = path.slice(query);
      if (endpoint.origin !== 'https://api.paystack.co') throw new Error('Invalid Paystack origin');
      const res = await fetch(endpoint.href, {
        method: method ?? (body ? 'POST' : 'GET'),
        headers: {
          Authorization: 'Bearer ' + this.keys.secretKey,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8500),
        redirect: 'error',
      });
      observe?.(res.status, null);
      const json = (await res.json()) as { status: boolean; data: unknown };
      observe?.(res.status, json);
      if (!res.ok || json.status !== true) throw Error();
      return json.data;
    } catch {
      throw new BadGatewayException(
        'Paystack did not confirm the request. Reconcile before retrying.',
      );
    }
  }
  async verify(ref: string) {
    const result = verified.safeParse(
      await this.call('transaction/verify/' + encodeURIComponent(ref)),
    );
    if (!result.success || result.data.reference !== ref)
      throw new BadGatewayException('Transfer has not been verified.');
    return result.data;
  }
  async open(
    input: Attempt,
    ref: string,
    amount: number,
    expires: Date,
    beforePush: (data: Record<string, string>) => Promise<void>,
    split_code?: string,
  ) {
    if (input.channel === 'terminal') {
      const customer = z
        .object({ customer_code: z.string().min(1) })
        .parse(await this.call('customer', { email: input.email }));
      const invoice = z
        .object({ id, offline_reference: z.string().min(1), request_code: z.string().optional() })
        .parse(
          await this.call('paymentrequest', {
            customer: customer.customer_code,
            amount,
            currency: 'NGN',
            description: ref,
            send_notification: false,
            split_code,
          }),
        );
      await beforePush({
        terminal: input.terminal!,
        invoice: invoice.offline_reference,
        invoiceId: invoice.request_code ?? invoice.id,
      });
      const event = z.object({ id: z.string().optional(), event_id: z.string().optional() }).parse(
        await this.call('terminal/' + encodeURIComponent(input.terminal!) + '/event', {
          type: 'invoice',
          action: 'process',
          data: { id: invoice.id, reference: invoice.offline_reference },
        }),
      );
      return {
        terminal: input.terminal!,
        invoice: invoice.offline_reference,
        invoiceId: invoice.request_code ?? invoice.id,
        event: event.event_id ?? event.id ?? '',
      };
    }
    const data = z
      .object({
        reference: z.string(),
        display_text: z.string().optional(),
        account_name: z.string().optional(),
        account_number: z.string().optional(),
        bank: z.object({ name: z.string() }).optional(),
        account_expires_at: z.string().optional(),
        ussd_code: z.string().optional(),
      })
      .parse(
        await this.call('charge', {
          email: input.email,
          split_code,
          reference: ref,
          amount,
          currency: 'NGN',
          ...(input.channel === 'ussd'
            ? { ussd: { type: '737' } }
            : { bank_transfer: { account_expires_at: expires.toISOString() } }),
        }),
      );
    if (data.reference !== ref) throw new BadGatewayException('Charge reference mismatch');
    if (input.channel === 'ussd')
      return {
        ussd: z
          .string()
          .min(1)
          .parse(data.ussd_code || data.display_text),
      };
    return {
      ...instruction.parse({
        accountName: data.account_name,
        accountNumber: data.account_number,
        bankName: data.bank?.name,
      }),
      expiry: z.string().datetime({ offset: true }).parse(data.account_expires_at),
    };
  }
}
