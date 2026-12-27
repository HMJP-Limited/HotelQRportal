import { appOutletTypes, handoffDigest } from '../promotion/app-order-handoff.js';
import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, type Prisma } from '@prisma/client';
import { CurrencyCodeSchema, LanguageTagSchema } from '@hotelqr/contracts';
import type {
  CurrencyCode,
  GuestDietaryPreferences,
  LanguageTag,
  QrToken,
  SessionResponse,
} from '@hotelqr/contracts';
import { resolvePropertyContext } from '../common/property-context.js';
import { verifyQrPublicRef } from './qr-token.js';
import { QrRateLimitService } from './qr-rate-limit.service.js';
import { signGuestSessionToken } from './session-token.js';

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly signingSecret: string;
  private readonly sessionSigningSecret: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @Optional() private readonly rateLimit?: QrRateLimitService,
  ) {
    const configuredSecret = this.config.get<string>('qr.signingSecret');
    if (this.config.get<string>('nodeEnv') === 'production' && !configuredSecret) {
      throw new Error('QR_SIGNING_SECRET must be configured in production');
    }
    this.signingSecret =
      configuredSecret ?? 'hotelqr-development-qr-secret-change-before-production';
    const configuredSessionSecret = this.config.get<string>('session.signingSecret');
    if (this.config.get<string>('nodeEnv') === 'production' && !configuredSessionSecret) {
      throw new Error('SESSION_SIGNING_SECRET must be configured in production');
    }
    this.sessionSigningSecret =
      configuredSessionSecret ?? 'hotelqr-development-session-secret-change-before-production';
  }

  /**
   * Exchange a signed, stable QR reference for a guest session (FR-GS-001).
   * The printed value contains no outlet, room, table, or guest PII.
   */
  async createSession(
    dto: QrToken,
    acceptLanguage?: string,
    sourceIp = 'unknown',
  ): Promise<SessionResponse> {
    const publicRef = verifyQrPublicRef(dto.qrToken, this.signingSecret);
    if (!publicRef) return this.invalidQr();
    await this.rateLimit?.consume(publicRef, sourceIp);

    const token = await this.prisma.qrToken.findFirst({
      where: { publicRef, status: 'active', revokedAt: null },
      include: { outlet: { include: { property: true } }, room: true, table: true },
      orderBy: { issuedAt: 'desc' },
    });

    if (!token || token.outlet.status !== 'active') return this.invalidQr();
    if (token.room && token.room.propertyId !== token.outlet.propertyId) return this.invalidQr();
    if (token.table && token.table.outletId !== token.outletId) return this.invalidQr();

    const language = this.resolveLanguage(acceptLanguage);
    const context = resolvePropertyContext(
      token.outlet.property,
      null,
      acceptLanguage,
      token.outletId,
    );
    return this.issueSession({
      propertyId: token.outlet.propertyId,
      outletId: token.outletId,
      roomId: token.roomId,
      tableId: token.tableId,
      outletName: this.localisedName(token.outlet.nameI18n, language),
      outletType: token.outlet.type as SessionResponse['outletType'],
      qrTokenHash: token.tokenHash,
      language,
      context,
    });
  }

  async appOrderOutlets(token: string) {
    const handoff = await this.prisma.appOrderHandoff.findFirst({
      where: { digest: handoffDigest(token), expiresAt: { gt: new Date() } },
      include: { property: { select: { name: true } } },
    });
    if (!handoff) throw new NotFoundException('Open ordering again from the Rewards app.');
    const outlets = await this.prisma.outlet.findMany({
      where: {
        propertyId: handoff.propertyId,
        status: 'active',
        isAcceptingOrders: true,
        type: { in: appOutletTypes },
      },
      select: { id: true, nameI18n: true },
    });
    return {
      property: handoff.property.name,
      outlets: outlets.map((outlet) => ({
        id: outlet.id,
        name: this.localisedName(outlet.nameI18n, 'en'),
      })),
    };
  }

  async exchangeAppOrder(token: string, outletId: string, acceptLanguage?: string) {
    const digest = handoffDigest(token);
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const handoff = await tx.appOrderHandoff.findFirst({
        where: { digest, expiresAt: { gt: now } },
      });
      if (!handoff) throw new NotFoundException('Open ordering again from the Rewards app.');
      const outlet = await tx.outlet.findFirst({
        where: {
          id: outletId,
          propertyId: handoff.propertyId,
          status: 'active',
          isAcceptingOrders: true,
          type: { in: appOutletTypes },
        },
        include: { property: true },
      });
      if (!outlet) throw new NotFoundException('This outlet is unavailable.');
      if (
        !(await tx.appOrderHandoff.deleteMany({ where: { digest, expiresAt: { gt: now } } })).count
      )
        throw new NotFoundException('Open ordering again from the Rewards app.');
      const language = this.resolveLanguage(acceptLanguage);
      return this.issueSession(
        {
          propertyId: outlet.propertyId,
          outletId,
          roomId: null,
          tableId: null,
          outletName: this.localisedName(outlet.nameI18n, language),
          outletType: outlet.type as SessionResponse['outletType'],
          qrTokenHash: digest,
          orderChannel: 'guest_app',
          language,
          context: resolvePropertyContext(outlet.property, null, acceptLanguage, outletId),
        },
        tx,
      );
    });
  }

  async updateLanguage(sessionId: string, language: LanguageTag) {
    const supported = this.supportedLanguages();
    if (!supported.includes(language)) {
      throw new NotFoundException({
        error: { code: 'LANGUAGE_NOT_SUPPORTED', message: 'Language is not enabled' },
      });
    }
    await this.prisma.guestSession.update({
      where: { id: sessionId },
      data: { deviceLanguage: language, lastSeenAt: new Date() },
    });
    return { language, languages: supported };
  }

  async getContext(sessionId: string) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      include: { outlet: { include: { property: true } }, room: true, table: true },
    });
    if (!session) throw new NotFoundException('Guest session not found');
    if (
      (session.room && session.room.propertyId !== session.outlet.propertyId) ||
      (session.table && session.table.outletId !== session.outletId)
    ) {
      throw new NotFoundException('Guest location not found');
    }
    const language = this.resolveLanguage(session.deviceLanguage);
    return {
      ...resolvePropertyContext(
        session.outlet.property,
        session.displayCurrency,
        undefined,
        session.outletId,
      ),
      locale: language,
      outletName: this.localisedName(session.outlet.nameI18n, language),
      posCollection: session.outlet.property.posCollection,
      transferAccount: session.outlet.property.checkoutMethods.includes('manual_transfer')
        ? session.outlet.property.transferAccount
        : null,
      location: session.room
        ? { type: 'room' as const, label: session.room.number }
        : session.table
          ? { type: 'table' as const, label: session.table.label }
          : {
              type: 'outlet' as const,
              label: this.localisedName(session.outlet.nameI18n, language),
            },
    };
  }

  async updateCurrency(sessionId: string, currency: CurrencyCode) {
    const context = await this.getContext(sessionId);
    if (!context.displayCurrencies.includes(currency)) {
      throw new NotFoundException({
        error: { code: 'CURRENCY_NOT_SUPPORTED', message: 'Display currency is not enabled' },
      });
    }
    const parsed = CurrencyCodeSchema.parse(currency);
    await this.prisma.guestSession.update({
      where: { id: sessionId },
      data: { displayCurrency: parsed, lastSeenAt: new Date() },
    });
    return this.getContext(sessionId);
  }

  async updatePreferences(sessionId: string, preferences: GuestDietaryPreferences) {
    const saved = await this.prisma.guestSession.findUnique({
      where: { id: sessionId },
      select: {
        dietaryPref: true,
        outlet: { select: { property: { select: { allergensEnabled: true } } } },
      },
    });
    const previous = (saved?.dietaryPref ?? {}) as Partial<GuestDietaryPreferences>;
    const normalised = {
      allergenExclusions:
        saved?.outlet.property.allergensEnabled === false
          ? (previous.allergenExclusions ?? [])
          : [...new Set(preferences.allergenExclusions)].sort(),
      dietaryRequirements: [...new Set(preferences.dietaryRequirements)].sort(),
    };
    await this.prisma.guestSession.update({
      where: { id: sessionId },
      data: { dietaryPref: normalised, lastSeenAt: new Date() },
    });
    return normalised;
  }

  private async issueSession(
    params: {
      propertyId: string;
      outletId: string;
      roomId: string | null;
      tableId: string | null;
      outletName: string;
      outletType: SessionResponse['outletType'];
      qrTokenHash: string;
      orderChannel?: 'guest_app';
      language: LanguageTag;
      context: SessionResponse['context'];
    },
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<SessionResponse> {
    const session = await db.guestSession.create({
      data: {
        outletId: params.outletId,
        roomId: params.roomId,
        tableId: params.tableId,
        qrToken: params.qrTokenHash,
        signedTokenHash: params.qrTokenHash,
        orderChannel: params.orderChannel,
        deviceLanguage: params.language,
        displayCurrency: params.context.displayCurrency,
      },
    });

    this.logger.log(`Session created: ${session.id} for outlet ${params.outletId}`);

    return {
      guestSessionId: session.id,
      guestSessionToken: signGuestSessionToken(session.id, this.sessionSigningSecret),
      propertyId: params.propertyId,
      outletId: params.outletId,
      roomId: params.roomId,
      tableId: params.tableId,
      outletName: params.outletName,
      outletType: params.outletType,
      language: params.language,
      languages: this.supportedLanguages(),
      context: params.context,
    };
  }

  private invalidQr(): never {
    throw new NotFoundException({
      error: { code: 'INVALID_QR', message: 'QR code is invalid or has been revoked' },
    });
  }

  private resolveLanguage(acceptLanguage?: string): LanguageTag {
    const supported = this.supportedLanguages();
    if (!acceptLanguage) return supported[0] ?? 'en';

    const requested = acceptLanguage
      .split(',')
      .map((entry) => entry.split(';')[0]?.trim())
      .filter((entry): entry is string => Boolean(entry));
    for (const language of requested) {
      const exact = supported.find(
        (candidate) => candidate.toLowerCase() === language.toLowerCase(),
      );
      if (exact) return exact;
      const base = language.split('-')[0];
      const baseMatch = supported.find((candidate) => candidate.split('-')[0] === base);
      if (baseMatch) return baseMatch;
    }
    return supported[0] ?? 'en';
  }

  private supportedLanguages(): LanguageTag[] {
    const configured = this.config.get<string[]>('hotel.guestLanguages') ?? ['en', 'pcm'];
    const valid = configured.flatMap((language) => {
      const result = LanguageTagSchema.safeParse(language.trim());
      return result.success ? [result.data] : [];
    });
    return valid.length > 0 ? [...new Set(valid)] : ['en'];
  }

  private localisedName(value: unknown, language: string) {
    const names = value as Record<string, string>;
    return (
      names[language] ??
      names[language.split('-')[0] ?? ''] ??
      names.en ??
      names['en-NG'] ??
      Object.values(names)[0] ??
      'Hotel outlet'
    );
  }
}
