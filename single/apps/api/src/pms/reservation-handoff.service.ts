import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

export type ReservationHandoffSource = 'guest_qr' | 'native_app';

@Injectable()
export class ReservationHandoffService {
  constructor(private readonly prisma: PrismaClient) {}

  async create(propertyId: string, source: ReservationHandoffSource) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { reservationUrl: true },
    });
    const url = this.httpsUrl(property?.reservationUrl);
    if (!url) {
      throw new NotFoundException({
        error: {
          code: 'RESERVATION_HANDOFF_UNAVAILABLE',
          message: 'Online reservations are not configured for this property',
        },
      });
    }
    await this.prisma.reservationHandoff.create({ data: { propertyId, source } });
    return { url };
  }

  private httpsUrl(value?: string | null) {
    if (!value) return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.toString() : null;
    } catch {
      return null;
    }
  }
}
