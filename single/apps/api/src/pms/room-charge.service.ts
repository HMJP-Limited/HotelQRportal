import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import {
  ForbiddenException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import type { RoomChargeVerification, SyncRoomStay } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

export async function guardDiary(tx: Prisma.TransactionClient, roomId: string) {
  const blocked = await tx.$queryRaw<
    unknown[]
  >`select 1 from rooms r join properties p on p.id=r."propertyId" where r.id=${roomId} and
 (exists(select from hotel_bookings b where b.room=r.id and b.property_id=p.id and b.departure>(now() at time zone p."timeZone")::date and (b.state='Confirmed' or (b.state='Held' and b.expires>now())))
 or exists(select from booking_restrictions m where m.room=r.id and m.cleared is null)
 or exists(select from booking_room_status v where v.room=r.id and v.legacy_id is not null and (v.approved is not true or v.cleaning<>'Released'))
 or exists(select from hotel_controls h where h.property_id=p.id and h.kind='RoomBlock' and h.code=r.id and h.data->>'condition'='Maintenance'))`;
  if (blocked?.length)
    throw new ConflictException('Review the reservation diary or maintenance block first.');
}
@Injectable()
export class RoomChargeService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly encryption: PhoneEncryptionService,
    private readonly audit: AuditService,
    private readonly config?: ConfigService,
  ) {}

  private permit(propertyId: string, user: StaffUserData) {
    if (
      !user.roles.some(
        (r) =>
          r.propertyId === propertyId &&
          ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
      )
    )
      throw new ForbiddenException('Room outside assigned property');
  }

  private async unresolved(tx: Prisma.TransactionClient, roomId: string) {
    const stay = await tx.roomStay.findFirst({ where: { roomId, checkedOutAt: null } });
    if (!stay) return;
    if (stay.source === 'desk_pilot')
      throw new ConflictException('Check out the registered booking in Reservations.');
    const root = stay.folioGroupId ?? stay.id;
    const orders = await tx.order.findMany({
      where: {
        roomStay: { OR: [{ id: root }, { folioGroupId: root }] },
        paymentMethod: 'room_charge',
        isSynthetic: false,
        status: { notIn: ['cancelled', 'voided', 'expired'] },
      },
      include: billPayments,
    });
    if (orders.some((o) => dueOnBill(o) > 0))
      throw new ConflictException(
        'Resolve outstanding room postings before checking out or replacing the stay.',
      );
  }

  /** Replace the active occupancy record without persisting the guest name itself. */
  async syncStay(input: SyncRoomStay, user: StaffUserData) {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new NotFoundException('Room not found');
    this.permit(room.propertyId, user);
    const now = new Date();
    const stay = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rooms WHERE id=${room.id} FOR UPDATE`;
      await guardDiary(tx, room.id);
      await this.unresolved(tx, room.id);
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
    this.permit(room.propertyId, user);
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rooms WHERE id=${room.id} FOR UPDATE`;
      await this.unresolved(tx, room.id);
      return tx.roomStay.updateMany({
        where: { roomId, checkedOutAt: null },
        data: { checkedOutAt: now },
      });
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
    return this.matchOccupant(this.prisma, session.room.id, input.guestName);
  }

  async matchOccupant(db: Prisma.TransactionClient, roomId: string, guestName: string) {
    const stay = await db.roomStay.findFirst({
      where: { roomId, checkedOutAt: null },
      orderBy: { checkedInAt: 'desc' },
    });
    const digest = this.encryption.blindIndex('room-charge-guest-name', guestName);
    if (!stay || !stay.canCharge || stay.guestNameDigest !== digest)
      return this.verificationFailed();
    return stay;
  }

  async assistedVerification(
    db: Prisma.TransactionClient,
    roomId: string,
    actorId: string,
    outletId: string,
    checkoutId: string,
    itemsHash: string,
    payment: { guestName: string } | { verification: string },
  ) {
    // Bind review to the occupant, employee and outlet. The browser only retains the proof.
    const key = this.config?.get<string>('jwt.secret');
    if (!key || Buffer.byteLength(key) < 32)
      throw new ConflictException('Room verification is unavailable');
    const sign = (stayId: string, expires: number) =>
      createHmac('sha256', key)
        .update(
          JSON.stringify([
            'assisted-room-review-v1',
            actorId,
            outletId,
            roomId,
            stayId,
            expires,
            checkoutId,
            itemsHash,
          ]),
        )
        .digest('base64url');
    if ('guestName' in payment) {
      const stay = await this.matchOccupant(db, roomId, payment.guestName);
      const expires = Date.now() + 5 * 60000;
      return { stayId: stay.id, verification: expires + '.' + sign(stay.id, expires) };
    }
    const [stamp, signature] = payment.verification.split('.');
    const expires = Number(stamp);
    const stay = await db.roomStay.findFirst({
      where: { roomId, checkedOutAt: null },
      orderBy: { checkedInAt: 'desc' },
      select: { id: true },
    });
    if (
      !stay ||
      expires <= Date.now() ||
      !signature ||
      signature.length !== 43 ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(stay.id, expires)))
    )
      throw new ConflictException(
        'Room verification expired or the stay changed. Review the order again.',
      );
    return { stayId: stay.id, verification: payment.verification };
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
