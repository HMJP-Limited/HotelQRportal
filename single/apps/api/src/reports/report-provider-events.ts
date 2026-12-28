import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
export type NativeEmailEvent = {
  eventId: string;
  providerMessageId: string;
  deliveryId?: string;
  smtpDetail?: 'deferred' | 'soft bounce' | 'blocked';
  status: 'delivered' | 'bounced' | 'complained' | 'failed';
  recipientAddressHash?: string;
};
const same = (a: string, b: string) => {
  const left = createHash('sha256').update(a).digest(),
    right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
};
export function nativeEmailEvent(
  provider: 'resend' | 'brevo',
  secret: string,
  raw: Buffer,
  headers: Record<string, unknown>,
  now = Date.now(),
): NativeEmailEvent | null {
  if (raw.length > 1_000_000) throw new BadRequestException('Email event exceeds the limit');
  const header = (name: string) =>
    typeof headers[name] === 'string' ? (headers[name] as string) : '';
  let id = '';
  if (provider === 'resend') {
    id = header('svix-id');
    const stamp = header('svix-timestamp'),
      timestamp = Number(stamp);
    if (
      !id ||
      id.length > 200 ||
      !/^\d+$/.test(stamp) ||
      !Number.isFinite(timestamp) ||
      Math.abs(now / 1000 - timestamp) > 300
    )
      throw new ForbiddenException('Invalid or expired provider event');
    const expected = createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64'))
      .update(`${id}.${stamp}.`)
      .update(raw)
      .digest('base64');
    if (
      !header('svix-signature')
        .split(' ')
        .some((item) => item.startsWith('v1,') && same(item.slice(3), expected))
    )
      throw new ForbiddenException('Invalid provider event signature');
  } else if (!same(header('authorization'), `Bearer ${secret}`))
    throw new ForbiddenException('Invalid provider event authorization');
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(raw.toString());
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw Error();
  } catch {
    throw new BadRequestException('Invalid provider event JSON');
  }
  const data = provider === 'resend' ? (event.data as Record<string, unknown>) : event;
  if (!data || typeof data !== 'object') return null;
  const type = String(provider === 'resend' ? event.type : event.event);
  const statuses: Record<string, NativeEmailEvent['status']> =
    provider === 'resend'
      ? {
          'email.delivered': 'delivered',
          'email.bounced': 'bounced',
          'email.complained': 'complained',
          'email.failed': 'failed',
        }
      : {
          delivered: 'delivered',
          hard_bounce: 'bounced',
          invalid_email: 'bounced',
          spam: 'complained',
          blocked: 'failed',
          error: 'failed',
        };
  const status = statuses[type];
  if (!status) return null;
  const providerMessageId = String(
    provider === 'resend' ? (data.email_id ?? '') : (data['message-id'] ?? ''),
  );
  if (!providerMessageId || providerMessageId.length > 512)
    throw new BadRequestException('Provider event message ID missing');
  let deliveryId: string | undefined;
  if (provider === 'resend') {
    const tags = data.tags;
    if (Array.isArray(tags))
      deliveryId =
        String(tags.find((t) => t?.name === 'hotelqr_delivery_id')?.value ?? '') || undefined;
    else if (tags && typeof tags === 'object')
      deliveryId = String((tags as Record<string, unknown>).hotelqr_delivery_id ?? '') || undefined;
  } else {
    const custom = String(data['X-Mailin-custom'] ?? '');
    deliveryId = custom.match(/hotelqr_delivery_id:([0-9a-f-]{36})/)?.[1];
    if (!deliveryId && Array.isArray(data.tags))
      deliveryId = data.tags
        .map(String)
        .map((tag) => tag.match(/^hotelqr_delivery_id:([0-9a-f-]{36})$/)?.[1])
        .find(Boolean);
    id = createHash('sha256')
      .update(
        JSON.stringify([
          providerMessageId,
          type,
          data.ts_epoch ?? data.ts_event ?? data.ts,
          data.id,
        ]),
      )
      .digest('hex');
  }
  if (deliveryId && !/^[0-9a-f-]{36}$/.test(deliveryId)) deliveryId = undefined;
  const address =
    provider === 'resend' && Array.isArray(data.to)
      ? data.to[0]
      : provider === 'brevo'
        ? data.email
        : undefined;
  const recipientAddressHash =
    typeof address === 'string'
      ? createHash('sha256').update(address.trim().toLowerCase()).digest('hex')
      : undefined;
  return {
    eventId: `${provider}:${id}`,
    providerMessageId,
    deliveryId,
    status,
    recipientAddressHash,
  };
}
