import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { RoomChargeVerification, SyncRoomStay } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

@Injectable()
export class RoomChargeService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly encryption: PhoneEncryptionService,
    private readonly audit: AuditService,
  ) {}

  /** Replace the active occupancy record without persisting the guest name itself. */
  async syncStay(input: SyncRoomStay, user: StaffUserData) {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new NotFoundException('Room not found');
    const now = new Date();
    const stay = await this.prisma.$transaction(async (tx) => {
      await tx.roomStay.updateMany({
        where: { roomId: room.id, checkedOutAt: null },
        data: { checkedOutAt: now },
      });
      return tx.roomStay.create({
        data: {
          roomId: room.id,
          guestNameDigest: this.encryption.blindIndex('room-charge-guest-name', input.guestName),
          folioRef: input.folioRef,
          source: 'local_ledger',
          checkedInAt: input.checkedInAt ? new Date(input.checkedInAt) : now,
        },
      });
    });
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff',
      propertyId: room.propertyId,
      action: 'room_stay.synced',
      targetType: 'room_stay',
      targetId: stay.id,
      after: { roomId: room.id, folioRef: input.folioRef, source: stay.source },
    });
    return this.publicStay(stay);
  }

  async checkout(roomId: string, user: StaffUserData) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Room not found');
    const now = new Date();
    const result = await this.prisma.roomStay.updateMany({
      where: { roomId, checkedOutAt: null },
      data: { checkedOutAt: now },
    });
    await this.audit.log({
      actorId: user.id,
      actorType: 'staff',
      propertyId: room.propertyId,
      action: 'room_stay.checked_out',
      targetType: 'room',
      targetId: roomId,
      after: { checkedOutAt: now, closedStays: result.count },
    });
    return { checkedOut: result.count > 0 };
  }

  async verify(guestSessionId: string, input: RoomChargeVerification) {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: guestSessionId },
      include: { room: true },
    });
    if (!session?.room || normalizeRoom(input.roomNumber) !== normalizeRoom(session.room.number)) {
      return this.verificationFailed();
    }
    const stay = await this.prisma.roomStay.findFirst({
      where: { roomId: session.room.id, checkedOutAt: null },
      orderBy: { checkedInAt: 'desc' },
    });
    const digest = this.encryption.blindIndex('room-charge-guest-name', input.guestName);
    if (!stay || stay.guestNameDigest !== digest) return this.verificationFailed();
    return stay;
  }

  private verificationFailed(): never {
    throw new ConflictException({
      error: {
        code: 'ROOM_CHARGE_VERIFICATION_FAILED',
        message: 'Room number and guest name could not be verified',
      },
    });
  }

  private publicStay(stay: {
    id: string;
    roomId: string;
    folioRef: string;
    source: string;
    checkedInAt: Date;
    checkedOutAt: Date | null;
  }) {
    return {
      id: stay.id,
      roomId: stay.roomId,
      folioRef: stay.folioRef,
      source: stay.source,
      checkedInAt: stay.checkedInAt,
      checkedOutAt: stay.checkedOutAt,
    };
  }
}

function normalizeRoom(value: string) {
  return value.normalize('NFKC').trim().toLocaleUpperCase('en');
}
