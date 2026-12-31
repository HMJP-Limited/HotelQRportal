import { checkoutOrders, dirtyRoom, checkoutRight } from '../foundation/checkout.js';
import { stayStatement } from './folio-pdf.js';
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

import { expectedDeparture, guardDiary, saveWindow } from './stay-window.js';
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
          !r.outletId &&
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
    const room = await tx.room.findUniqueOrThrow({
      where: { id: roomId },
      include: { property: { select: { baseCurrency: true } } },
    });
    const p = room.propertyId;
    const posted = await checkoutOrders(tx, p, root);
    const first = await tx.roomStay.findUniqueOrThrow({ where: { id: root } });
    const base = first.stayCharges ? stayStatement.parse(first.stayCharges) : null;
    if (!base) throw new ConflictException('Confirm the accommodation statement before checkout.');
    const [credit] = await tx.$queryRaw<
      { amount: number }[]
    >`select coalesce(sum((data->>'total')::numeric*100),0)::float8 amount from store_documents where property_id=${p} and kind='CompanyBill' and state='Closed' and data->>'rootStay'=${root}`;
    if (
      base.currency !== room.property.baseCurrency ||
      posted + base.accommodation + base.other - base.paid !== credit.amount
    )
      throw new ConflictException(
        'Settle the full stay balance or approve company billing before checkout.',
      );
    return { root, segment: stay.id, base, posted, company: credit.amount };
  }

  /** Register a vacant room without persisting the guest name itself. */
  async syncStay(input: SyncRoomStay, user: StaffUserData) {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new NotFoundException('Room not found');
    this.permit(room.propertyId, user);
    const stay = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rooms WHERE id=${room.id} FOR UPDATE`;
      const [controlled] = await tx.$queryRaw<
        unknown[]
      >`select 1 from hotel_controls where property_id=${room.propertyId} and kind='GuestPolicy' and code='arrival' and (data->>'json')::jsonb->>'enabled'='true'`;
      if (controlled)
        throw new ConflictException('Use the controlled reservation check-in for this hotel.');
      const now = new Date(),
        start = input.checkedInAt ? new Date(input.checkedInAt) : now;
      if (start > now) throw new ConflictException('Use Reservations for future arrivals.');
      const end = input.expectedDeparture
        ? await expectedDeparture(tx, user, room.propertyId, input.expectedDeparture)
        : null;
      // Legacy sync may acknowledge the same active segment. A different
      // identity, folio or interval requires an explicit checkout or change.
      const active = await tx.roomStay.findFirst({
        where: { roomId: room.id, checkedOutAt: null },
      });
      if (active) {
        const [window] = await tx.$queryRaw<
          { at: Date }[]
        >`select expected_at as at from booking_stay_windows where stay=${active.id}`;
        if (
          active.source === 'local_ledger' &&
          active.folioRef === input.folioRef &&
          active.guestNameDigest ===
            this.encryption.blindIndex('room-charge-guest-name', input.guestName) &&
          (!input.checkedInAt || active.checkedInAt.getTime() === start.getTime()) &&
          window?.at.getTime() === end?.getTime()
        )
          return active;
        throw new ConflictException(
          'An active guest already occupies this room. Refresh and check out the current stay explicitly.',
        );
      }
      await guardDiary(tx, room.propertyId, room.id, start, end);
      const registered = await tx.roomStay.create({
        data: {
          roomId: room.id,
          guestNameDigest: this.encryption.blindIndex('room-charge-guest-name', input.guestName),
          folioRef: input.folioRef,
          source: 'local_ledger',
          checkedInAt: start,
        },
      });
      if (end) await saveWindow(tx, registered.id, end);
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorType: 'staff',
          propertyId: room.propertyId,
          action: 'room_stay.synced',
          targetType: 'room_stay',
          targetId: registered.id,
          after: {
            roomId: room.id,
            folioRef: registered.folioRef,
            source: registered.source,
            expectedDeparture: end?.toISOString() ?? null,
          },
        },
      });
      return registered;
    });
    return this.publicStay(stay);
  }

  async checkout(roomId: string, user: StaffUserData, expectedStay?: string) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Room not found');
    this.permit(room.propertyId, user);
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rooms WHERE id=${room.id} FOR UPDATE`;
      if (
        expectedStay &&
        !(await tx.roomStay.findFirst({ where: { id: expectedStay, roomId, checkedOutAt: null } }))
      )
        throw new ConflictException('Room occupancy changed. Refresh before checkout.');
      await checkoutRight(tx, room.propertyId, user.id);
      const cleared = await this.unresolved(tx, room.id);
      const changed = await tx.roomStay.updateMany({
        where: { roomId, checkedOutAt: null },
        data: { checkedOutAt: now, canCharge: false },
      });
      if (changed.count && cleared)
        await dirtyRoom(
          tx,
          room.propertyId,
          cleared.root,
          room.id,
          cleared.segment,
          user.id,
          now,
          cleared,
        );
      return changed;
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
