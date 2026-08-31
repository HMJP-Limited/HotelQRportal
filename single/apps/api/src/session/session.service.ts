import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { QrToken, SessionResponse } from '@hotelqr/contracts';
import { ConfigService } from '@nestjs/config';
import { hashQrToken } from './qr-token.js';

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  /**
   * Exchange a QR token for a guest session (FR-GS-001).
   * Resolves the token to {outletId, roomId?, tableId?} by checking
   * Room.qrToken, Table.qrToken, then Outlet.qrToken.
   */
  async createSession(dto: QrToken, acceptLanguage?: string): Promise<SessionResponse> {
    const tokenHash = hashQrToken(dto.qrToken);
    // 1. Try Room (in-room dining)
    const room = await this.prisma.room.findFirst({
      where: { qrToken: tokenHash },
      include: {
        property: {
          include: { outlets: { where: { type: 'in_room_dining', status: 'active' } } },
        },
      },
    });

    if (room && room.property.outlets.length > 0) {
      const outlet = room.property.outlets[0];
      return this.issueSession({
        outletId: outlet.id,
        roomId: room.id,
        tableId: null,
        outletName: (outlet.nameI18n as Record<string, string>)?.en ?? 'In-Room Dining',
        outletType: outlet.type as SessionResponse['outletType'],
        qrTokenHash: tokenHash,
        language: this.resolveLanguage(acceptLanguage),
      });
    }

    // 2. Try Table (restaurant / seated outlet)
    const table = await this.prisma.table.findFirst({
      where: { qrToken: tokenHash, outlet: { status: 'active' } },
      include: { outlet: true },
    });

    if (table) {
      return this.issueSession({
        outletId: table.outletId,
        roomId: null,
        tableId: table.id,
        outletName: (table.outlet.nameI18n as Record<string, string>)?.en ?? 'Restaurant',
        outletType: table.outlet.type as SessionResponse['outletType'],
        qrTokenHash: tokenHash,
        language: this.resolveLanguage(acceptLanguage),
      });
    }

    // 3. Try Outlet directly (standing outlet — pool bar, lobby bar)
    const outlet = await this.prisma.outlet.findFirst({
      where: { qrToken: tokenHash, status: 'active' },
    });

    if (outlet) {
      return this.issueSession({
        outletId: outlet.id,
        roomId: null,
        tableId: null,
        outletName: (outlet.nameI18n as Record<string, string>)?.en ?? 'Outlet',
        outletType: outlet.type as SessionResponse['outletType'],
        qrTokenHash: tokenHash,
        language: this.resolveLanguage(acceptLanguage),
      });
    }

    throw new NotFoundException({
      error: { code: 'INVALID_QR', message: 'QR code is invalid or has been revoked' },
    });
  }

  private async issueSession(params: {
    outletId: string;
    roomId: string | null;
    tableId: string | null;
    outletName: string;
    outletType: SessionResponse['outletType'];
    qrTokenHash: string;
    language: string;
  }): Promise<SessionResponse> {
    const session = await this.prisma.guestSession.create({
      data: {
        outletId: params.outletId,
        roomId: params.roomId,
        tableId: params.tableId,
        qrToken: params.qrTokenHash,
        signedTokenHash: params.qrTokenHash,
        deviceLanguage: params.language,
      },
    });

    this.logger.log(`Session created: ${session.id} for outlet ${params.outletId}`);

    return {
      guestSessionId: session.id,
      outletId: params.outletId,
      roomId: params.roomId,
      tableId: params.tableId,
      outletName: params.outletName,
      outletType: params.outletType,
      languages: this.config.get<SessionResponse['languages']>('hotel.guestLanguages') ?? [
        'en',
        'pcm',
      ],
    };
  }

  private resolveLanguage(acceptLanguage?: string): string {
    if (!acceptLanguage) return 'en';
    const supported = ['en', 'en-NG', 'pcm', 'yo', 'ha', 'ig', 'fr', 'de', 'es'];
    const primary = acceptLanguage.split(',')[0]?.split(';')[0]?.trim();
    return supported.includes(primary ?? '') ? primary! : 'en';
  }
}
