import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, type ReportEmailChannel } from '@prisma/client';
import nodemailer from 'nodemailer';
import { lookup } from 'node:dns/promises';
import { createHash, randomInt, randomBytes, timingSafeEqual, randomUUID } from 'node:crypto';
import { isPrivateAddress } from '../webhook/webhook-security.js';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import configuration from '../config/configuration.js';
import {
  defaultEmailDesign,
  EmailDesignSchema,
  renderEmail,
  type EmailBrand,
  type EmailLogo,
} from './email-template.js';
import { ReportCrypto } from './report-storage.js';
export const verificationCode = () => String(randomInt(10_000_000, 100_000_000));
export const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');
export function equalHash(value: string, hash: string | null) {
  if (!hash) return false;
  const left = Buffer.from(tokenHash(value)),
    right = Buffer.from(hash);
  return left.length === right.length && timingSafeEqual(left, right);
}
export class ReportEmailError extends Error {
  constructor(
    readonly deliveryState: 'unknown' | 'failed' | 'pending',
    readonly retryAfterSeconds = 0,
  ) {
    super('Email provider could not confirm acceptance');
  }
}
export function encryptedProviderMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([k, v]) => ['resend', 'brevo'].includes(k) && typeof v === 'string',
    ),
  ) as Record<string, string>;
}
@Injectable()
export class ReportMail {
  constructor(
    private readonly db: PrismaClient,
    private readonly crypto: ReportCrypto,
    @Optional() private readonly ledger?: NotificationLedgerService,
    @Optional() private readonly config?: ConfigService,
  ) {}
  async emailPresentation(propertyId: string) {
    const property = await this.db.property.findUnique({
      where: { id: propertyId },
      select: {
        name: true,
        emailTemplate: { select: { design: true } },
        brandAssets: {
          where: { kind: { in: ['logo', 'logo_dark'] }, contentType: 'image/png' },
          select: { kind: true, width: true, height: true, sha256: true },
        },
      },
    });
    const brand: EmailBrand = { name: property?.name ?? 'HotelQR' };
    const design = EmailDesignSchema.catch(defaultEmailDesign).parse(
      property?.emailTemplate?.design,
    );
    if (!property?.brandAssets.length) return { brand, design };

    const configured =
      this.config?.get<string>('hotel.guestOrigin') ?? configuration().hotel.guestOrigin;
    let origin: URL;
    try {
      origin = new URL(configured);
    } catch {
      return { brand, design };
    }
    if (origin.protocol !== 'https:' || origin.username || origin.password)
      return { brand, design };

    function logo(kind: 'logo' | 'logo_dark'): EmailLogo | undefined {
      const asset = property?.brandAssets.find((row) => row.kind === kind);
      if (!asset || !/^[0-9a-f]{64}$/.test(asset.sha256) || asset.width <= 0 || asset.height <= 0)
        return;
      return {
        width: asset.width,
        height: asset.height,
        url: `${origin.origin}/api/v1/brand-assets/${encodeURIComponent(propertyId)}/${kind}/${asset.sha256}.png`,
      };
    }

    brand.logo = logo('logo');
    brand.lightLogo = logo('logo_dark');
    return { brand, design };
  }

  async transporter(channel: ReportEmailChannel) {
    if (!channel.host || !channel.passwordEnc)
      throw new BadRequestException('Save an SMTP connection before testing email');
    const addresses = await lookup(channel.host, { all: true, verbatim: true });
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))
      throw new BadRequestException('SMTP must resolve to a public mail server');
    return nodemailer.createTransport({
      host: addresses[0].address,
      port: channel.port,
      secure: channel.secure,
      requireTLS: true,
      tls: { servername: channel.host, minVersion: 'TLSv1.2', rejectUnauthorized: true },
      auth: {
        user: channel.username,
        pass: this.crypto.decrypt(channel.passwordEnc, `smtp:${channel.propertyId}`),
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    });
  }
  async send(
    channel: ReportEmailChannel,
    to: string,
    subject: string,
    text: string,
    messageId?: string,
  ) {
    const managed =
      messageId?.startsWith('<hotelqr-report-') || messageId?.startsWith('<hotelqr-notification-');
    const row = !managed
      ? await this.ledger?.observeStart(
          channel.propertyId,
          'system.email_verification',
          'email',
          channel.provider,
          to,
        )
      : null;
    try {
      const id = await this.sendUntracked(channel, to, subject, text, messageId);
      if (row) await this.ledger!.observeFinish(row.id, channel.propertyId, 'accepted', id);
      return id;
    } catch (error) {
      if (row)
        await this.ledger!.observeFinish(
          row.id,
          channel.propertyId,
          error instanceof ReportEmailError && error.deliveryState === 'failed'
            ? 'failed'
            : 'unknown',
          undefined,
          'The email provider could not confirm this verification message',
        );
      throw error;
    }
  }
  private async sendUntracked(
    channel: ReportEmailChannel,
    to: string,
    subject: string,
    text: string,
    messageId?: string,
  ) {
    const { brand, design } = await this.emailPresentation(channel.propertyId);
    const html = renderEmail(design, brand, subject, text);
    if (channel.provider === 'resend' || channel.provider === 'brevo')
      return this.sendApi(channel, to, subject, text, html, messageId);
    const transport = await this.transporter(channel);
    try {
      const info = await transport.sendMail({
        from: { name: channel.fromName, address: channel.fromEmail },
        to: { address: to, name: '' },
        subject,
        text,
        html,
        messageId,
        ...(messageId ? { headers: { 'X-HotelQR-Delivery': messageId } } : {}),
      });
      if (!info.accepted?.length) throw Error('SMTP did not accept the recipient');
      return String(info.messageId);
    } finally {
      transport.close();
    }
  }
  private async sendApi(
    channel: ReportEmailChannel,
    to: string,
    subject: string,
    text: string,
    html: string,
    messageId?: string,
  ) {
    const provider = channel.provider;
    const saved = encryptedProviderMap(channel.apiKeysEnc)[provider];
    if (!saved) throw new ReportEmailError('failed');
    const key = this.crypto.decrypt(saved, `email-api:${channel.propertyId}:${provider}`);
    const deliveryId = messageId?.match(/^<hotelqr-(?:report|notification)-([0-9a-f-]{36})@/)?.[1];
    const idempotency = tokenHash(messageId ?? randomUUID());
    const payload =
      provider === 'resend'
        ? {
            from: `${JSON.stringify(channel.fromName)} <${channel.fromEmail}>`,
            to: [to],
            subject,
            text,
            html,
            ...(deliveryId ? { tags: [{ name: 'hotelqr_delivery_id', value: deliveryId }] } : {}),
          }
        : {
            sender: { name: channel.fromName, email: channel.fromEmail },
            to: [{ email: to }],
            subject,
            textContent: text,
            htmlContent: html,
            headers: {
              IdempotencyKey: idempotency,
              ...(deliveryId ? { 'X-Mailin-custom': `hotelqr_delivery_id:${deliveryId}` } : {}),
            },
            ...(deliveryId ? { tags: [`hotelqr_delivery_id:${deliveryId}`] } : {}),
          };
    let response: Response;
    try {
      response = await fetch(
        provider === 'resend'
          ? 'https://api.resend.com/emails'
          : 'https://api.brevo.com/v3/smtp/email',
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(20_000),
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            ...(provider === 'resend'
              ? { authorization: `Bearer ${key}`, 'idempotency-key': idempotency }
              : { 'api-key': key }),
          },
          body: JSON.stringify(payload),
        },
      );
    } catch {
      throw new ReportEmailError('unknown');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 429) {
        const wait = Number(response.headers.get('retry-after'));
        throw new ReportEmailError(
          'pending',
          Number.isFinite(wait) ? Math.min(86400, Math.max(60, wait)) : 60,
        );
      }
      throw new ReportEmailError(
        response.status >= 500 || response.status === 408 ? 'unknown' : 'failed',
      );
    }
    let data: Record<string, unknown>;
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new ReportEmailError('unknown');
    }
    const id = provider === 'resend' ? data.id : data.messageId;
    if (typeof id !== 'string' || id.length > 512 || !id) throw new ReportEmailError('unknown');
    return id;
  }
  secret() {
    return randomBytes(32).toString('base64url');
  }
}
