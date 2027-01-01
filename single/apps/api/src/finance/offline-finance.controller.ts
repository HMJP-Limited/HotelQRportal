import { assertCollectionWindow } from './shift-balances.js';
import { manual as recordDistribution } from '../payment/distribution-ledger.js';
import { available } from '../payment/collections-policy.js';
import { retiredReference } from './recorded-method.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { CASHIER_ROLES } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { androidProfile, checkTerminal } from '../auth/terminal.js';
import { digest } from '../auth/mobile-device.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import {
  assertNoPendingCorrection,
  billLocation,
  billPayments,
  billDestination,
  dueOnBill,
} from './bill-balance.js';
import { clock } from './pos-day.js';
import { seal } from './pos-summary.js';

const id = z.string().uuid(),
  minor = z.int().nonnegative().max(2147483647),
  time = z.int().positive().max(8640000000000000);
const ref = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9./_-]{3,79}$/);
const evidence = z
  .object({
    id,
    at: time,
    amount: minor.positive(),
    order: id.nullable(),
    request: id.nullable(),
    revision: z.int().positive(),
    method: z.enum(['cash_on_delivery', 'manual_transfer', 'manual_pos']),
    tendered: minor.nullable(),
    reference: ref.nullable(),
  })
  .strict()
  .refine(
    (e) =>
      !!e.order !== !!e.request &&
      (e.method === 'cash_on_delivery'
        ? e.reference === null && e.tendered !== null && e.tendered >= e.amount
        : !!e.reference && e.tendered === null),
  );
export const offlineBatch = z
  .object({
    id,
    day: id,
    shift: id.nullable(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    opened: time,
    closed: time,
    opening: minor,
    baseline: minor,
    counted: minor,
    entries: z.array(evidence).max(250),
  })
  .strict()
  .refine(
    (b) =>
      b.closed >= b.opened &&
      (b.shift ? !!b.day : b.opening === b.baseline) &&
      new Set(b.entries.map((e) => e.id)).size === b.entries.length &&
      new Set(b.entries.map((e) => e.request ?? e.order)).size === b.entries.length &&
      b.entries.every((e) => e.at >= b.opened && e.at <= b.closed),
  );
type Batch = z.infer<typeof offlineBatch>;
const decision = z
  .object({
    id,
    checked: z.literal(true),
    reason: z.string().trim().max(200),
    checks: z
      .array(
        z
          .object({
            id,
            reference: ref.nullable(),
            reject: z.string().trim().min(5).max(200).nullable(),
          })
          .strict(),
      )
      .max(250),
  })
  .strict();
type Decision = z.infer<typeof decision>;
const fail = (msg: string): never => {
  throw new ConflictException(msg);
};
const payable = [
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'completed',
  'completed_with_comp',
  'partial_void',
];
type Tx = Prisma.TransactionClient;

@Controller('api/v1/staff/outlets/:outletId/offline-finance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...CASHIER_ROLES)
export class OfflineFinanceController {
  constructor(private db: PrismaClient) {}
  private async site(tx: Tx, outletId: string, actor: StaffUserData) {
    if (!actor.familyId || actor.lockedStation) throw new ForbiddenException();
    const session = await tx.staffRefreshSession.findFirst({
      where: {
        id: actor.familyId,
        userId: actor.id,
        revokedAt: null,
        mobilePlatform: { in: ['windows', 'android'] },
      },
      select: { mobileDeviceId: true, mobilePlatform: true, mobileVersion: true },
    });
    if (!session?.mobileDeviceId) throw new ForbiddenException();
    const device = await tx.staffDevice.findUniqueOrThrow({
      where: { id: session.mobileDeviceId },
    });
    if (device.platform !== session.mobilePlatform) throw new ForbiddenException();
    const policy =
      device.platform === 'android'
        ? androidProfile(device, actor.roles, session.mobileVersion)
        : checkTerminal(device, actor.roles);
    if (
      device.platform === 'android' &&
      (!policy?.cash || Number(session.mobileVersion?.split('.')[0]) < 3)
    )
      throw new ForbiddenException('Use Pilot 31 or later with offline cash enabled.');
    if (
      !policy ||
      (policy.station && policy.station !== 'all') ||
      (policy.outletId && policy.outletId !== outletId)
    )
      throw new ForbiddenException();
    const outlet = await tx.outlet.findFirst({
      where: {
        id: outletId,
        propertyId: device.propertyId,
        status: 'active',
        ...assistedOutletScope(actor, true),
      },
      select: {
        property: {
          select: {
            timeZone: true,
            baseCurrency: true,
            checkoutMethods: true,
            collectionPolicy: true,
          },
        },
      },
    });
    if (!outlet || outlet.property.baseCurrency !== 'NGN') throw new ForbiddenException();
    return {
      deviceId: device.id,
      propertyId: device.propertyId,
      zone: outlet.property.timeZone,
      methods: available(
        outlet.property,
        outletId,
        device.platform === 'windows' ? 'desktop' : 'mobile',
      ).filter(
        (m) =>
          m === 'manual_transfer' ||
          m === 'manual_pos' ||
          (m === 'cash_on_delivery' && policy.cash),
      ),
    };
  }
  private async balance(tx: Tx, shift: { id: string; openingMinor: number }) {
    const receipts = await tx.cashCollection.aggregate({
      where: { shiftId: shift.id },
      _sum: { amountMinor: true },
    });
    const payouts = await tx.cashPayout.aggregate({
      where: { shiftId: shift.id },
      _sum: { amountMinor: true },
    });
    return shift.openingMinor + (receipts._sum.amountMinor ?? 0) - (payouts._sum.amountMinor ?? 0);
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  snapshot(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const { methods, zone, deviceId } = await this.site(tx, outletId, actor);
        const day = await tx.businessDay.findFirst({
          where: { outletId, status: 'open', collectionMode: 'explicit' },
        });
        const shift =
          day &&
          (await tx.tillShift.findFirst({
            where: { businessDayId: day.id, closedAt: null, cashierId: actor.id },
          }));
        const orders = await tx.order.findMany({
          where: {
            outletId,
            isSynthetic: false,
            currency: 'NGN',
            status: { in: payable },
            paymentMethod: { in: methods },
            OR: [
              { idempotencyKey: null },
              { NOT: { idempotencyKey: { startsWith: 'breakfast:' } } },
            ],
            payments: {
              none: {
                status: {
                  in: [
                    'initializing',
                    'pending',
                    'authorised',
                    'refund_pending',
                    'refund_unknown',
                    'refund_initiating',
                  ],
                },
              },
            },
            managerActions: {
              none: { status: { in: ['pending', 'approved', 'executing', 'failed'] } },
            },
          },
          include: { ...billLocation, ...billPayments },
          orderBy: { placedAt: 'desc' },
          take: 250,
        });
        return {
          zone,
          deviceId,
          methods,
          day: day?.id ?? null,
          date: day?.businessDate.toISOString().slice(0, 10) ?? clock(zone).date,
          shift: shift
            ? {
                id: shift.id,
                name: shift.registerName,
                opening: shift.openingMinor,
                baseline: await this.balance(tx, shift),
              }
            : null,
          orders: orders
            .filter(
              (o) =>
                dueOnBill(o) > 0 &&
                (o.paymentMethod !== 'cash_on_delivery' || o.trackCashCollection),
            )
            .map((o) => ({
              order: o.id,
              number: o.number,
              location: billDestination(o),
              method: o.paymentMethod,
              amount: dueOnBill(o),
              revision: o.financialRevision,
            })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  @Post('submit')
  submit(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(offlineBatch)) body: Batch,
  ) {
    return this.db.$transaction(async (tx) => {
      const { propertyId, deviceId, zone } = await this.site(tx, outletId, actor);
      if (
        body.closed > Date.now() + 300000 ||
        clock(zone, new Date(body.opened)).date !== body.date ||
        body.entries.some((e) => clock(zone, new Date(e.at)).date !== body.date)
      )
        throw new BadRequestException('Check the till clock and business date.');
      // Serialize intake against closeout. A late batch remains visible for owner review.
      const day = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM business_days WHERE id=${body.day} AND "propertyId"=${propertyId} AND "outletId"=${outletId} AND "businessDate"=${body.date}::date AND "collectionMode"='explicit' FOR UPDATE`;
      if (!day.length) throw new BadRequestException('Check the original business day.');
      const payload = JSON.stringify(body);
      const written =
        await tx.$executeRaw`INSERT INTO pos_offline_finance(id,"propertyId","outletId","deviceId","cashierId","businessDate",payload) VALUES (${body.id},${propertyId},${outletId},${deviceId},${actor.id},${body.date}::date,${payload}::jsonb) ON CONFLICT DO NOTHING`;
      const [row] = await tx.$queryRaw<
        { result: unknown }[]
      >`SELECT result FROM pos_offline_finance WHERE id=${body.id} AND "deviceId"=${deviceId} AND "cashierId"=${actor.id} AND "outletId"=${outletId} AND payload=${payload}::jsonb`;
      if (!row) throw new ConflictException('Shift details changed. Ask Finance to review.');
      if (written)
        await tx.auditLog.create({
          data: {
            propertyId,
            actorId: actor.id,
            actorType: 'staff',
            action: 'offline.shift.submitted',
            targetId: body.id,
            targetType: 'offline_shift',
            after: { deviceId, outletId, entries: body.entries.length },
          },
        });
      return { result: row.result };
    });
  }
  @Post('reconcile')
  reconcile(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(decision)) input: Decision,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const { propertyId, deviceId, methods } = await this.site(tx, outletId, actor);
        const [record] = await tx.$queryRaw<
          { payload: unknown; result: unknown }[]
        >`SELECT payload,result FROM pos_offline_finance WHERE id=${input.id} AND "deviceId"=${deviceId} AND "outletId"=${outletId} AND "cashierId"=${actor.id} FOR UPDATE`;
        if (!record) throw new ForbiddenException();
        if (record.result) return record.result;
        const b = offlineBatch.parse(record.payload);
        const checks = new Map(input.checks.map((c) => [c.id, c]));
        if (
          checks.size !== input.checks.length ||
          checks.size !== b.entries.filter((e) => e.reference).length
        )
          fail('Verify each electronic payment once.');
        const posted = [];
        const rejected = [];
        const bills = [];
        for (const e of b.entries) {
          if (e.reference) {
            const check = checks.get(e.id);
            if (check?.reject) {
              rejected.push({ id: e.id, reason: check.reject });
              continue;
            }
            if (check?.reference !== e.reference)
              fail('Check the reference against the credited bank entry or terminal approval.');
          }
          if (!methods.includes(e.method))
            fail('Payment method no longer enabled. Ask Finance to review.');
          const found = await tx.order.findFirst({
            where: {
              outletId,
              propertyId,
              ...(e.order
                ? { id: e.order }
                : { idempotencyKey: 'assisted:' + digest(JSON.stringify([actor.id, e.request])) }),
            },
            select: { id: true },
          });
          if (!found)
            throw new ConflictException('Order missing. Sync saved orders first, then retry.');
          bills.push({ id: found.id, e });
        }
        if (new Set(bills.map((x) => x.id)).size !== bills.length)
          fail('Duplicate order. Check the shift.');
        for (const { id } of bills.sort((a, b) => a.id.localeCompare(b.id))) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
          await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${id} FOR UPDATE`;
        }
        const [lock] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM business_days WHERE "outletId"=${outletId} AND "propertyId"=${propertyId} AND "businessDate"=${b.date}::date AND status='open' AND "collectionMode"='explicit' FOR UPDATE`;
        if (!lock || (b.day && lock.id !== b.day))
          throw new ConflictException(
            'Finance must review the original business day. No payments posted.',
          );
        const day = await tx.businessDay.findUniqueOrThrow({ where: { id: lock.id } });
        if (day.currency !== 'NGN') fail('Business day currency changed.');
        const active = await tx.tillShift.findFirst({
          where: { businessDayId: day.id, cashierId: actor.id, closedAt: null },
        });
        if (
          (active?.id ?? null) !== b.shift ||
          (active &&
            (active.openingMinor !== b.opening || (await this.balance(tx, active)) !== b.baseline))
        )
          fail('The online till changed. Ask Finance to review before posting.');
        const shift =
          active ??
          (await tx.tillShift.create({
            data: {
              businessDayId: day.id,
              cashierId: actor.id,
              openingMinor: b.opening,
              registerName: 'Offline ' + b.id.slice(0, 8),
              openedAt: new Date(b.opened),
            },
          }));
        for (const { id, e } of bills) {
          const o = await tx.order.findFirstOrThrow({
            where: { id, outletId, propertyId },
            include: billPayments,
          });
          if (
            o.isSynthetic ||
            !payable.includes(o.status) ||
            o.idempotencyKey?.startsWith('breakfast:') ||
            o.currency !== 'NGN' ||
            o.paymentMethod !== e.method ||
            o.financialRevision !== e.revision ||
            dueOnBill(o) !== e.amount
          )
            fail('Bill ' + o.number + ' changed or was already paid. Review before retrying.');
          await assertNoPendingCorrection(tx, id);
          if (
            await tx.payment.count({
              where: {
                orderId: id,
                status: {
                  in: [
                    'initializing',
                    'pending',
                    'authorised',
                    'refund_pending',
                    'refund_unknown',
                    'refund_initiating',
                  ],
                },
              },
            })
          )
            fail('Payment still in progress. Check settlement first.');
          await assertCollectionWindow(tx, id, actor);
          if (e.method === 'cash_on_delivery') {
            if (
              !o.trackCashCollection ||
              !e.tendered ||
              (await tx.cashCollection.count({ where: { requestId: e.id } }))
            )
              throw new ConflictException('Check this cash collection before retrying.');
            if (
              o.deliveredAt &&
              (await tx.businessDay.count({
                where: { outletId, collectionMode: 'legacy', closedAt: { gte: o.deliveredAt } },
              }))
            )
              fail('Check historical collection with Finance.');
            const cash = await tx.cashCollection.create({
              data: {
                requestId: e.id,
                shiftId: shift.id,
                orderId: id,
                collectorId: actor.id,
                amountMinor: e.amount,
                tenderedMinor: e.tendered,
                collectedAt: new Date(e.at),
              },
            });
            await recordDistribution(
              tx,
              propertyId,
              id,
              cash.id,
              cash.amountMinor,
              'desktop',
              null,
            );
            posted.push({
              id: e.id,
              collectionId: cash.id,
              number: o.number,
              dailyNumber: o.dailyNumber,
            });
          } else {
            const key = ['manual', propertyId, e.method, e.reference].join(':');
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},1))`;
            if (
              (await tx.payment.findUnique({ where: { providerRef: key } })) ||
              (await retiredReference(tx, propertyId, key))
            )
              fail('Reference already recorded. Check the original receipt.');
            const payment = await tx.payment.create({
              data: {
                orderId: id,
                provider: 'hotel_manual',
                method: e.method,
                providerRef: key,
                providerTransactionId: e.reference,
                idempotencyKey: key,
                status: 'captured',
                amountMinor: e.amount,
                currency: 'NGN',
                paidAt: new Date(e.at),
                capturedAt: new Date(),
              },
            });
            await recordDistribution(
              tx,
              propertyId,
              id,
              payment.id,
              payment.amountMinor,
              'desktop',
              payment.id,
            );
            await tx.auditLog.create({
              data: {
                propertyId,
                actorId: actor.id,
                actorType: 'staff',
                action: 'manual.payment.confirmed',
                targetType: 'order',
                targetId: id,
                after: {
                  paymentId: payment.id,
                  outletId,
                  method: e.method,
                  amountMinor: e.amount,
                  currency: 'NGN',
                  reference: e.reference,
                  offlineShift: b.id,
                  verifiedBy: 'cashier',
                },
              },
            });
            posted.push({
              id: e.id,
              paymentId: payment.id,
              number: o.number,
              dailyNumber: o.dailyNumber,
            });
          }
        }
        const expected = await this.balance(tx, shift);
        if (expected > 2147483647 || expected < 0) fail('Till amount outside range.');
        if (expected !== b.counted && input.reason.length < 5)
          fail('Explain the cash variance before posting.');
        const closed = await tx.tillShift.update({
          where: { id: shift.id },
          data: {
            closedAt: new Date(Date.now() + 1),
            countedMinor: b.counted,
            expectedMinor: expected,
          },
        });
        await seal(tx, day, closed);
        const result = {
          shiftId: shift.id,
          expected,
          counted: b.counted,
          variance: b.counted - expected,
          reason: input.reason,
          posted,
          rejected,
        };
        await tx.$executeRaw`UPDATE pos_offline_finance SET result=${JSON.stringify(result)}::jsonb,"finalizedAt"=now() WHERE id=${b.id}`;
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: actor.id,
            propertyId,
            action: 'offline.shift.reconciled',
            targetType: 'offline_shift',
            targetId: b.id,
            after: { ...result, outletId, deviceId },
          },
        });
        return result;
      },
      { timeout: 30000 },
    );
  }
}
