import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, PrismaClient, type SmsChannelConfig } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { randomInt, timingSafeEqual } from 'node:crypto';
import {
  SmsProviderConfigSchema,
  type SaveSmsChannel,
  type SmsChannelView,
  type SmsProvider,
} from '@hotelqr/contracts';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { TermiiAdapter } from './termii.adapter.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { NotificationLedgerService } from './notification-ledger.service.js';
import type { NotificationTransportResult } from './notification-delivery.types.js';
type ProviderConfig = SaveSmsChannel['config'];
type Configs = Partial<Record<SmsProvider, ProviderConfig>>;
const providers: SmsProvider[] = ['termii', 'twilio', 'africastalking'];
@Injectable()
export class SmsSettingsService {
  constructor(
    private readonly db: PrismaClient,
    private readonly config: ConfigService,
    private readonly vault: PhoneEncryptionService,
    private readonly legacy: TermiiAdapter,
    private readonly audit: AuditService,
    @Optional() private readonly ledger?: NotificationLedgerService,
  ) {}
  private environment() {
    return {
      config: SmsProviderConfigSchema.parse({
        senderId: this.config.get('sms.senderId') || 'HotelQR',
        baseUrl: this.config.get('sms.baseUrl') || 'https://v3.api.termii.com',
        channel: this.config.get('sms.channel') || 'dnd',
      }),
      credential: this.config.get<string>('sms.apiKey') || '',
      enabled: this.config.get('sms.provider') !== 'none',
    };
  }
  async view(propertyId: string): Promise<SmsChannelView> {
    const row = await this.db.smsChannelConfig.findUnique({ where: { propertyId } });
    const env = this.environment();
    if (!row)
      return {
        propertyId,
        provider: 'termii',
        enabled: !!env.credential && env.enabled,
        revision: 0,
        config: env.config,
        configs: { termii: env.config },
        configuredProviders: env.credential ? ['termii'] : [],
        testedAt: null,
        verified: false,
        source: 'environment',
      };
    const provider = row.provider as SmsProvider,
      configs = row.configs as Configs,
      credentials = row.credentialsEnc as Record<string, string>;
    return {
      propertyId,
      provider,
      enabled: row.enabled,
      revision: row.revision,
      config: configs[provider]!,
      configs,
      configuredProviders: providers.filter((p) => !!credentials[p]),
      testedAt: row.testedAt?.toISOString() ?? null,
      verified: row.testedRevision === row.revision,
      source: 'saved',
    };
  }
  private seal(propertyId: string, provider: SmsProvider, value: string) {
    return this.vault.encrypt(JSON.stringify({ propertyId, provider, value }));
  }
  private credential(row: SmsChannelConfig, provider: SmsProvider) {
    const encrypted = (row.credentialsEnc as Record<string, string>)[provider];
    if (!encrypted) throw new BadRequestException('Save credentials for the selected SMS provider');
    const data = JSON.parse(this.vault.decrypt(encrypted));
    if (
      data.propertyId !== row.propertyId ||
      data.provider !== provider ||
      typeof data.value !== 'string'
    )
      throw new BadRequestException('SMS credential binding is invalid');
    return data.value as string;
  }
  async save(propertyId: string, input: SaveSmsChannel, actor: StaffUserData) {
    const before = await this.db.smsChannelConfig.findUnique({ where: { propertyId } });
    if (input.revision !== (before?.revision ?? 0))
      throw new ConflictException('SMS settings changed. Reload before saving.');
    const configs: Configs = { ...((before?.configs as Configs) ?? {}) },
      credentials = { ...((before?.credentialsEnc as Record<string, string>) ?? {}) };
    if (!before) {
      const env = this.environment();
      if (env.credential) {
        configs.termii = env.config;
        credentials.termii = this.seal(propertyId, 'termii', env.credential);
      }
    }
    const changed =
      !before ||
      before.provider !== input.provider ||
      !Object.entries(input.config).every(
        ([key, value]) => configs[input.provider]?.[key as keyof ProviderConfig] === value,
      ) ||
      !!input.credential;
    if (input.credential)
      credentials[input.provider] = this.seal(propertyId, input.provider, input.credential);
    if (!credentials[input.provider])
      throw new BadRequestException('Provider credentials are required');
    if (input.enabled && (changed || before?.testedRevision !== before?.revision))
      throw new BadRequestException(
        'Save disabled, send a test and confirm receipt before enabling SMS',
      );
    configs[input.provider] = input.config;
    const revision = (before?.revision ?? 0) + 1;
    const data = {
      provider: input.provider,
      enabled: input.enabled,
      configs: configs as Prisma.InputJsonValue,
      credentialsEnc: credentials,
      revision,
      testedRevision: changed ? null : revision,
      ...(changed
        ? {
            testedAt: null,
            verificationHash: null,
            verificationExpiresAt: null,
            verificationActorId: null,
          }
        : {}),
    };
    try {
      if (before) {
        const result = await this.db.smsChannelConfig.updateMany({
          where: { propertyId, revision: before.revision },
          data,
        });
        if (!result.count)
          throw new ConflictException('SMS settings changed. Reload before saving.');
      } else await this.db.smsChannelConfig.create({ data: { propertyId, ...data } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('SMS settings changed. Reload before saving.');
      throw error;
    }
    await this.log(actor, propertyId, 'notification_sms.saved', {
      provider: input.provider,
      enabled: input.enabled,
      connectionChanged: changed,
    });
    return this.view(propertyId);
  }
  async test(propertyId: string, actor: StaffUserData, input: { phone: string; message: string }) {
    const row = await this.db.smsChannelConfig.findUnique({ where: { propertyId } });
    if (!row) throw new BadRequestException('Save SMS settings before testing');
    const code = randomInt(0, 100000000).toString().padStart(8, '0');
    const hash = this.vault.blindIndex(
      'sms-verification',
      propertyId + ':' + actor.id + ':' + code,
    );
    const claimed = await this.db.smsChannelConfig.updateMany({
      where: {
        propertyId,
        revision: row.revision,
        OR: [{ testSentAt: null }, { testSentAt: { lte: new Date(Date.now() - 60000) } }],
      },
      data: {
        testSentAt: new Date(),
        verificationHash: hash,
        verificationActorId: actor.id,
        verificationExpiresAt: new Date(Date.now() + 900000),
        verificationAttempts: 0,
      },
    });
    if (!claimed.count)
      throw new ConflictException(
        'Wait one minute before another test, then reload if settings changed',
      );
    const tracked = await this.ledger?.observeStart(
      propertyId,
      'system.sms_verification',
      'sms',
      row.provider,
      input.phone,
    );
    const outcome = await this.detailedSend(
      row,
      input.phone,
      `${input.message ? input.message + '\n' : ''}HotelQR SMS verification: ${code}. Expires in 15 minutes. Enter it in QR Admin Notification Settings.`,
    );
    if (tracked)
      await this.ledger!.observeFinish(
        tracked.id,
        propertyId,
        outcome.status === 'queued' ? 'failed' : outcome.status,
        outcome.providerMessageId,
        outcome.error,
      );
    const accepted = outcome.status === 'accepted';
    if (!accepted) {
      await this.db.smsChannelConfig.updateMany({
        where: { propertyId, revision: row.revision, verificationHash: hash },
        data: { verificationHash: null },
      });
      throw new ServiceUnavailableException(
        'The SMS provider did not confirm acceptance. Check the connection and sender approval before retrying.',
      );
    }
    await this.log(actor, propertyId, 'notification_sms.test_requested', {
      provider: row.provider,
    });
    return {
      message:
        'Test accepted by the provider. Confirm the code received on your phone; provider acceptance does not confirm delivery.',
    };
  }
  async verify(propertyId: string, actor: StaffUserData, code: string) {
    const row = await this.db.smsChannelConfig.findUnique({ where: { propertyId } });
    if (
      !row?.verificationHash ||
      row.verificationActorId !== actor.id ||
      !row.verificationExpiresAt ||
      row.verificationExpiresAt < new Date() ||
      row.verificationAttempts >= 5
    )
      throw new BadRequestException('Request a new SMS test');
    const claimed = await this.db.smsChannelConfig.updateMany({
      where: {
        propertyId,
        revision: row.revision,
        verificationHash: row.verificationHash,
        verificationAttempts: { lt: 5 },
      },
      data: { verificationAttempts: { increment: 1 } },
    });
    if (!claimed.count) throw new ConflictException('The SMS test is no longer valid');
    const hash = this.vault.blindIndex(
      'sms-verification',
      propertyId + ':' + actor.id + ':' + code,
    );
    if (!timingSafeEqual(Buffer.from(hash), Buffer.from(row.verificationHash)))
      throw new BadRequestException('The verification code is invalid');
    const updated = await this.db.smsChannelConfig.updateMany({
      where: {
        propertyId,
        revision: row.revision,
        verificationHash: row.verificationHash,
        verificationExpiresAt: { gt: new Date() },
      },
      data: {
        testedAt: new Date(),
        testedRevision: row.revision,
        verificationHash: null,
        verificationExpiresAt: null,
      },
    });
    if (!updated.count) throw new ConflictException('SMS settings changed. Send a new test.');
    await this.log(actor, propertyId, 'notification_sms.verified', { provider: row.provider });
    return { message: 'SMS receipt confirmed. You can now enable this connection.' };
  }
  async sendForOutlet(outletId: string, phone: string, message: string) {
    const outlet = await this.db.outlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true },
    });
    if (!outlet) return false;
    const row = await this.db.smsChannelConfig.findUnique({
      where: { propertyId: outlet.propertyId },
    });
    if (!row)
      return this.config.get('sms.provider') === 'none'
        ? false
        : this.legacy.sendSms(phone, message);
    if (!row.enabled || row.testedRevision !== row.revision) return false;
    return this.send(row, phone, message);
  }
  async sendDetailedForOutlet(
    outletId: string,
    phone: string,
    message: string,
  ): Promise<NotificationTransportResult> {
    const outlet = await this.db.outlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true },
    });
    if (!outlet) return { status: 'skipped', provider: 'none', error: 'Outlet is unavailable' };
    const row = await this.db.smsChannelConfig.findUnique({
      where: { propertyId: outlet.propertyId },
    });
    if (row) {
      if (!row.enabled || row.testedRevision !== row.revision)
        return {
          status: 'skipped',
          provider: row.provider,
          error: 'SMS channel is disabled or unverified',
        };
      return this.detailedSend(row, phone, message);
    }
    const env = this.environment();
    if (!env.enabled || !env.credential)
      return { status: 'skipped', provider: 'termii', error: 'SMS channel is not configured' };
    return this.requestSms('termii', env.config, env.credential, phone, message);
  }
  private async send(row: SmsChannelConfig, phone: string, message: string): Promise<boolean> {
    return (await this.detailedSend(row, phone, message)).status === 'accepted';
  }
  private async detailedSend(
    row: SmsChannelConfig,
    phone: string,
    message: string,
  ): Promise<NotificationTransportResult> {
    try {
      return await this.requestSms(
        row.provider as SmsProvider,
        (row.configs as Configs)[row.provider as SmsProvider]!,
        this.credential(row, row.provider as SmsProvider),
        phone,
        message,
      );
    } catch {
      return { status: 'failed', provider: row.provider, error: 'SMS credentials are unavailable' };
    }
  }
  private async requestSms(
    provider: SmsProvider,
    c: ProviderConfig,
    credential: string,
    phone: string,
    message: string,
  ): Promise<NotificationTransportResult> {
    try {
      let url: string, headers: Record<string, string>, body: string;
      if (provider === 'termii') {
        const base = new URL(c.baseUrl);
        if (
          base.protocol !== 'https:' ||
          !/(^|\.)termii\.com$/.test(base.hostname) ||
          base.username ||
          base.password ||
          (base.port && base.port !== '443')
        )
          return { status: 'failed', provider, error: 'Invalid Termii account URL' };
        url = c.baseUrl.replace(/\/$/, '') + '/api/sms/send';
        headers = { 'content-type': 'application/json' };
        body = JSON.stringify({
          api_key: credential,
          to: phone.replace(/^\+/, ''),
          from: c.senderId,
          sms: message,
          type: 'plain',
          channel: c.channel,
        });
      } else if (provider === 'twilio') {
        url = `https://api.twilio.com/2010-04-01/Accounts/${c.accountSid}/Messages.json`;
        headers = {
          'content-type': 'application/x-www-form-urlencoded',
          Authorization: 'Basic ' + Buffer.from(c.accountSid + ':' + credential).toString('base64'),
        };
        body = new URLSearchParams({ To: phone, From: c.senderId, Body: message }).toString();
      } else {
        url = 'https://api.africastalking.com/version1/messaging';
        headers = {
          'content-type': 'application/x-www-form-urlencoded',
          apiKey: credential,
          Accept: 'application/json',
        };
        body = new URLSearchParams({
          username: c.username,
          to: phone,
          from: c.senderId,
          message,
          bulkSMSMode: '1',
        }).toString();
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 429)
        return { status: 'queued', provider, error: 'Provider rate limit; retry scheduled' };
      if (!response.ok)
        return {
          status: response.status >= 500 || response.status === 408 ? 'unknown' : 'failed',
          provider,
          error:
            response.status >= 500 || response.status === 408
              ? 'Provider acceptance is unknown. Review before retrying.'
              : 'Provider rejected the sender or destination',
        };
      const result = (await response.json()) as any;
      const accepted =
        provider === 'termii'
          ? String(result.code) === 'ok' || String(result.code) === '200' || !!result.message_id
          : provider === 'twilio'
            ? typeof result.sid === 'string' && result.sid.startsWith('SM') && !result.error_code
            : Array.isArray(result.SMSMessageData?.Recipients) &&
              result.SMSMessageData.Recipients.length === 1 &&
              Number(result.SMSMessageData.Recipients[0].statusCode) === 101;
      const id =
        provider === 'termii'
          ? result.message_id
          : provider === 'twilio'
            ? result.sid
            : result.SMSMessageData?.Recipients?.[0]?.messageId;
      return {
        status: accepted ? 'accepted' : 'failed',
        provider,
        ...(typeof id === 'string' ? { providerMessageId: id.slice(0, 200) } : {}),
        ...(accepted ? {} : { error: 'Provider did not accept this message' }),
      };
    } catch {
      return {
        status: 'unknown',
        provider,
        error:
          'Provider acknowledgement was lost. The message may have arrived; review before retrying.',
      };
    }
  }
  private log(
    actor: StaffUserData,
    propertyId: string,
    action: string,
    after: Prisma.InputJsonValue,
  ) {
    return this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action,
      targetType: 'sms_channel',
      targetId: propertyId,
      after,
    });
  }
}
