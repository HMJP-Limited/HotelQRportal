import { describe, it, expect, vi, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID } from 'node:crypto';
import type { PrismaClient, ReportEmailChannel } from '@prisma/client';
import { ReportMail, ReportEmailError } from './report-mail.js';
import { ReportCrypto } from './report-storage.js';
import { nativeEmailEvent } from './report-provider-events.js';
const crypto = new ReportCrypto(
  new ConfigService({ privacy: { encryptionKey: Buffer.alloc(32, 9).toString('base64') } }),
);
const propertyId = randomUUID(),
  deliveryId = randomUUID(),
  darkLogoHash = 'a'.repeat(64),
  lightLogoHash = 'b'.repeat(64),
  brandOrigin = 'https://guest.example.test',
  logoUrl = `${brandOrigin}/api/v1/brand-assets/${propertyId}/logo_dark/${lightLogoHash}.png`,
  mail = new ReportMail(
    {
      property: {
        findUnique: async () => ({
          name: 'Test Hotel',
          emailTemplate: { design: 'navy' },
          brandAssets: [
            { kind: 'logo', width: 3000, height: 1026, sha256: darkLogoHash },
            { kind: 'logo_dark', width: 3000, height: 1026, sha256: lightLogoHash },
          ],
        }),
      },
    } as unknown as PrismaClient,
    crypto,
    undefined,
    new ConfigService({ hotel: { guestOrigin: brandOrigin } }),
  );
const channel = (provider: 'resend' | 'brevo') =>
  ({
    propertyId,
    provider,
    fromName: 'Hotel reports',
    fromEmail: 'reports@example.test',
    apiKeysEnc: {
      [provider]: crypto.encrypt('provider-test-api-key', `email-api:${propertyId}:${provider}`),
    },
  }) as unknown as ReportEmailChannel;
afterEach(() => vi.unstubAllGlobals());
describe('native report email providers', () => {
  it('passes the active design and plain-text fallback through the SMTP relay', async () => {
    const sendMail = vi.fn().mockResolvedValue({
      accepted: ['staff@example.test'],
      messageId: '<receipt@example.test>',
    });
    const transport = vi.spyOn(mail, 'transporter').mockResolvedValue({
      sendMail,
      close: vi.fn(),
    } as unknown as Awaited<ReturnType<ReportMail['transporter']>>);
    try {
      const smtp = { ...channel('brevo'), provider: 'smtp' };
      await expect(
        mail.send(smtp, 'staff@example.test', 'Staff notice', 'Hello staff'),
      ).resolves.toBe('<receipt@example.test>');
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          text: 'Hello staff',
          html: expect.stringContaining(`<img src="${logoUrl}" alt="Test Hotel"`),
        }),
      );
    } finally {
      transport.mockRestore();
    }
  });

  it.each(['resend', 'brevo'] as const)(
    'sends %s using only its fixed HTTPS endpoint with stable idempotency',
    async (provider) => {
      const fetch = vi
        .fn()
        .mockImplementation(
          async () =>
            new Response(
              JSON.stringify(
                provider === 'resend'
                  ? { id: 'provider-receipt' }
                  : { messageId: 'provider-receipt' },
              ),
              { status: 201 },
            ),
        );
      vi.stubGlobal('fetch', fetch);
      const id = `<hotelqr-report-${deliveryId}@example.test>`;
      expect(
        await mail.send(
          channel(provider),
          'owner@example.test',
          'Report ready',
          'Private sign-in link',
          id,
        ),
      ).toBe('provider-receipt');
      await mail.send(
        channel(provider),
        'owner@example.test',
        'Report ready',
        'Private sign-in link',
        id,
      );
      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe(
        provider === 'resend'
          ? 'https://api.resend.com/emails'
          : 'https://api.brevo.com/v3/smtp/email',
      );
      expect(init.redirect).toBe('error');
      expect(init.body).not.toContain('provider-test-api-key');
      const body = JSON.parse(init.body);
      expect(provider === 'resend' ? body.html : body.htmlContent).toContain(logoUrl);
      expect(provider === 'resend' ? body.text : body.textContent).toBe('Private sign-in link');
      if (provider === 'resend') {
        expect(init.headers.authorization).toBe('Bearer provider-test-api-key');
        expect(init.headers['idempotency-key']).toBe(
          fetch.mock.calls[1][1].headers['idempotency-key'],
        );
        expect(body.tags).toContainEqual({ name: 'hotelqr_delivery_id', value: deliveryId });
      } else {
        expect(init.headers['api-key']).toBe('provider-test-api-key');
        expect(body.headers.IdempotencyKey).toBe(
          JSON.parse(fetch.mock.calls[1][1].body).headers.IdempotencyKey,
        );
        expect(body.tags).toContain(`hotelqr_delivery_id:${deliveryId}`);
      }
    },
  );
  it('separates throttling, rejected credentials and ambiguous API acceptance', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'retry-after': '120' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockRejectedValueOnce(new Error('timeout'));
    vi.stubGlobal('fetch', fetch);
    await expect(
      mail.send(channel('resend'), 'owner@example.test', 'Report', 'Link'),
    ).rejects.toMatchObject({ deliveryState: 'pending', retryAfterSeconds: 120 });
    await expect(
      mail.send(channel('resend'), 'owner@example.test', 'Report', 'Link'),
    ).rejects.toMatchObject({ deliveryState: 'failed' });
    await expect(
      mail.send(channel('brevo'), 'owner@example.test', 'Report', 'Link'),
    ).rejects.toMatchObject({ deliveryState: 'unknown' });
    await expect(
      mail.send(channel('brevo'), 'owner@example.test', 'Report', 'Link'),
    ).rejects.toBeInstanceOf(ReportEmailError);
  });
  it('verifies the published Svix signature vector and rejects changed bytes and stale signatures', () => {
    const body = Buffer.from('{"event_type":"ping","data":{"success":true}}'),
      headers = {
        'svix-id': 'msg_loFOjxBNrRLzqYUf',
        'svix-timestamp': '1731705121',
        'svix-signature': 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
      };
    expect(
      nativeEmailEvent('resend', 'whsec_plJ3nmyCDGBKInavdOK15jsl', body, headers, 1731705121000),
    ).toBeNull();
    expect(() =>
      nativeEmailEvent(
        'resend',
        'whsec_plJ3nmyCDGBKInavdOK15jsl',
        Buffer.from(body + ' '),
        headers,
        1731705121000,
      ),
    ).toThrow();
    expect(() =>
      nativeEmailEvent('resend', 'whsec_plJ3nmyCDGBKInavdOK15jsl', body, headers, 1731705422000),
    ).toThrow();
  });
  it('maps authenticated Resend and Brevo delivery and suppression events without storing addresses', () => {
    const secret = 'whsec_' + Buffer.alloc(32, 4).toString('base64'),
      stamp = String(Math.floor(Date.now() / 1000)),
      raw = Buffer.from(
        JSON.stringify({
          type: 'email.bounced',
          data: {
            email_id: 'receipt',
            tags: { hotelqr_delivery_id: deliveryId },
            to: ['private@example.test'],
          },
        }),
      );
    const signature = createHmac('sha256', Buffer.alloc(32, 4))
      .update(`event.${stamp}.`)
      .update(raw)
      .digest('base64');
    const event = nativeEmailEvent('resend', secret, raw, {
      'svix-id': 'event',
      'svix-timestamp': stamp,
      'svix-signature': 'v1,' + signature,
    });
    expect(event).toMatchObject({ status: 'bounced', deliveryId, providerMessageId: 'receipt' });
    expect(JSON.stringify(event)).not.toContain('private@example.test');
    const brevo = Buffer.from(
      JSON.stringify({
        event: 'delivered',
        'message-id': '<receipt>',
        ts_event: 123,
        id: 4,
        tags: [`hotelqr_delivery_id:${deliveryId}`],
      }),
    );
    expect(
      nativeEmailEvent('brevo', 'strong-bearer-secret', brevo, {
        authorization: 'Bearer strong-bearer-secret',
      }),
    ).toMatchObject({ status: 'delivered', deliveryId });
    expect(() =>
      nativeEmailEvent('brevo', 'strong-bearer-secret', brevo, { authorization: 'Bearer wrong' }),
    ).toThrow();
  });
});
