import { createHash } from 'node:crypto';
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
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { PricingService } from '../cart/pricing.service.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import { localToday, dateWindow } from '../reports/report-calendar.js';
import {
  breakfastInput,
  changeBreakfast,
  deliveryMinor,
  entries,
  type Change,
  type Entry,
} from './breakfast.js';

type Tx = Prisma.TransactionClient;
type Row = {
  roomId: string;
  revision: number;
  entries: unknown;
  updatedAt: Date;
  updatedBy: string;
};
const roles = [
  'front_desk',
  'cashier',
  'waiter',
  'runner',
  'kitchen',
  'manager',
  'property_admin',
  'group_admin',
];
async function access(db: Tx, p: string, actor: StaffUserData) {
  const grants = actor.roles.filter((r) => r.propertyId === p && roles.includes(r.role));
  if (!grants.length || actor.lockedStation) throw new ForbiddenException();
  const outlets = await db.outlet.findMany({
    where: { propertyId: p, status: 'active', type: { in: ['restaurant', 'in_room_dining'] } },
    select: { id: true, type: true, isAcceptingOrders: true },
  });
  const rooms = outlets.filter((o) => o.type === 'in_room_dining');
  const has = (...names: string[]) =>
    grants.some(
      (r) => names.includes(r.role) && (!r.outletId || outlets.some((o) => o.id === r.outletId)),
    );
  const supervisor = grants.some(
    (r) => !r.outletId && ['manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const reception = supervisor || has('front_desk');
  const service = reception || has('waiter', 'runner', 'cashier', 'manager');
  const kitchen = service || has('kitchen');
  if (!kitchen) throw new ForbiddenException();
  const property = await db.property.findFirstOrThrow({
    where: { id: p },
    select: {
      timeZone: true,
      baseCurrency: true,
      taxConfig: true,
      serviceChargePolicy: true,
      checkoutMethods: true,
      posCollection: true,
      transferAccount: true,
    },
  });
  const outlet =
    rooms.length === 1 &&
    rooms[0].isAcceptingOrders &&
    grants.some((r) => r.role !== 'kitchen' && (!r.outletId || r.outletId === rooms[0].id))
      ? rooms[0].id
      : null;
  const methods =
    outlet && property.baseCurrency === 'NGN'
      ? property.checkoutMethods.filter((m) => m === 'manual_pos' || m === 'manual_transfer')
      : [];
  return {
    outlet,
    property,
    today: localToday(property.timeZone),
    methods,
    rights: { supervisor, reception, service, kitchen },
  };
}

@Controller('api/v1/staff/breakfast/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...roles)
export class BreakfastController {
  constructor(
    private db: PrismaClient,
    private pricing: PricingService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('day') date?: string,
  ) {
    const { property, today, methods, rights, outlet } = await access(this.db, p, actor);
    const day = date || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today)
      throw new BadRequestException('Choose today or an earlier day.');
    dateWindow(day, day, property.timeZone);
    const rooms = await this.db.room.findMany({
      where: { propertyId: p },
      select: {
        id: true,
        number: true,
        floor: true,
        stays: { where: { checkedOutAt: null }, select: { id: true } },
      },
      orderBy: { number: 'asc' },
    });
    const records = await this.db.$queryRaw<
      Row[]
    >`SELECT * FROM breakfast_register WHERE "propertyId"=${p} AND "serviceDate"=${day}::date`;
    const byRoom = new Map(
      records.map((row) => [row.roomId, { ...row, people: entries.parse(row.entries) }]),
    );
    const ids = Array.from(byRoom.values()).flatMap((r) =>
      r.people.flatMap((person) => (person.orderId ? [person.orderId] : [])),
    );
    const bills = ids.length
      ? await this.db.order.findMany({
          where: { id: { in: ids }, propertyId: p },
          include: billPayments,
        })
      : [];
    const staff = await this.db.user.findMany({
      where: { id: { in: [...new Set(records.map((r) => r.updatedBy))] } },
      select: { id: true, name: true },
    });
    return {
      day,
      today,
      zone: property.timeZone,
      methods,
      rights,
      outlet,
      deliveryMinor,
      bills: bills.map((b) => ({
        id: b.id,
        number: b.number,
        total: b.totalMinor,
        due: dueOnBill(b),
        status: b.status,
        method: b.paymentMethod,
      })),
      rooms: rooms.map((r) => {
        const row = byRoom.get(r.id);
        return {
          id: r.id,
          number: r.number,
          floor: r.floor,
          activeStay: day === today && r.stays.length > 0,
          changed: day === today && !!row?.people.some((e) => e.stay !== (r.stays[0]?.id ?? null)),
          revision: row?.revision ?? 0,
          updatedAt: row?.updatedAt,
          staff: staff.find((s) => s.id === row?.updatedBy)?.name,
          people:
            row?.people.map(({ guest, pending, status, mode, meal, orderId, at }) => ({
              guest,
              pending,
              status,
              mode,
              meal,
              orderId,
              at,
            })) ?? null,
        };
      }),
    };
  }
  @Post()
  async change(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(breakfastInput)) body: Change,
  ) {
    return this.db.$transaction(async (tx) => {
      const { property, today, methods, rights, outlet } = await access(tx, p, actor);
      if (body.day !== today)
        throw new ConflictException('The breakfast date changed. Reload the register.');
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM rooms WHERE "propertyId"=${p} AND id=${body.roomId} FOR UPDATE`;
      if (!locked.length) throw new ForbiddenException();
      const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const [repeat] = await tx.$queryRaw<
        { fingerprint: string; actorId: string; orderId: string | null }[]
      >`SELECT fingerprint,"actorId","orderId" FROM breakfast_actions WHERE "propertyId"=${p} AND "requestId"=${body.requestId}`;
      if (repeat) {
        if (repeat.actorId !== actor.id || repeat.fingerprint !== fingerprint)
          throw new ConflictException('That request has already been used.');
        return { orderId: repeat.orderId };
      }
      const [row] = await tx.$queryRaw<
        Row[]
      >`SELECT * FROM breakfast_register WHERE "propertyId"=${p} AND "roomId"=${body.roomId} AND "serviceDate"=${today}::date`;
      if ((row?.revision ?? 0) !== body.revision)
        throw new ConflictException(
          'Another employee updated this room. Refresh and check the latest status.',
        );
      const stays = await tx.roomStay.findMany({
        where: { roomId: body.roomId, checkedOutAt: null },
        select: { id: true },
      });
      if (stays.length > 1)
        throw new ConflictException('Reconcile conflicting stays before service.');
      const before = row ? entries.parse(row.entries) : undefined;
      const now = new Date();
      const { people, delivery } = changeBreakfast(
        before,
        body,
        rights,
        actor.id,
        stays[0]?.id ?? null,
        now,
      );
      let orderId: string | null = null;
      if (delivery) {
        if (!outlet || !body.method || !methods.includes(body.method))
          throw new ConflictException(
            'Use a cashier with Rooms access and an enabled payment method.',
          );
        orderId = await this.bill(tx, p, outlet, property, actor, body, now);
        for (const index of body.slots!) people[index].orderId = orderId;
      }
      const revision = body.revision + 1;
      await tx.$executeRaw`INSERT INTO breakfast_register ("propertyId","roomId","serviceDate",revision,entries,"updatedBy") VALUES (${p},${body.roomId},${today}::date,${revision},${JSON.stringify(people)}::jsonb,${actor.id}) ON CONFLICT ("propertyId","serviceDate","roomId") DO UPDATE SET revision=EXCLUDED.revision,entries=EXCLUDED.entries,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=now()`;
      await tx.$executeRaw`INSERT INTO breakfast_actions ("propertyId","requestId","serviceDate","roomId","actorId",fingerprint,"orderId") VALUES (${p},${body.requestId},${today}::date,${body.roomId},${actor.id},${fingerprint},${orderId})`;
      const states = (rows: Entry[]) =>
        rows.map((e) => ({ status: e.status, mode: e.mode ?? null }));
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: actor.id,
          actorType: 'staff',
          action: 'breakfast.' + body.action,
          targetType: 'room',
          targetId: body.roomId,
          reason: body.reason,
          before: { revision: body.revision, states: states(before ?? []) },
          after: {
            day: today,
            revision,
            states: states(people),
            orderId,
            requestId: body.requestId,
          },
        },
      });
      return { orderId };
    });
  }
  private async bill(
    tx: Tx,
    p: string,
    outletId: string,
    property: Awaited<ReturnType<typeof access>>['property'],
    actor: StaffUserData,
    body: Change,
    now: Date,
  ) {
    const sku = 'HQR-BREAKFAST-DELIVERY';
    const name = 'Complimentary breakfast · room delivery';
    const product = await tx.menuItem.upsert({
      where: { propertyId_sku: { propertyId: p, sku } },
      update: {},
      create: {
        propertyId: p,
        sku,
        isActive: false,
        baseNameI18n: { en: name },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    if (product.isActive || product.stockTracked)
      throw new ConflictException('Breakfast fee item requires configuration.');
    const line = await tx.outletMenuItem.upsert({
      where: { outletId_menuItemId: { outletId, menuItemId: product.id } },
      update: {},
      create: { outletId, menuItemId: product.id, priceMinor: deliveryMinor, isAvailable: false },
    });
    const vatRate = this.pricing.policyFrom(property, outletId).vatRate;
    const tax = this.pricing.computeTotals([{ linePriceMinor: deliveryMinor }], {
      vatRate,
      serviceChargeRate: 0,
    });
    const day = body.day;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${outletId + ':' + day}))`;
    const prefix = outletId.slice(0, 4).toUpperCase() + '-' + day.replaceAll('-', '') + '-';
    const count = await tx.order.count({ where: { outletId, number: { startsWith: prefix } } });
    const order = await tx.order.create({
      data: {
        propertyId: p,
        outletId,
        roomId: body.roomId,
        number: prefix + String(count + 1).padStart(4, '0'),
        status: 'completed',
        placedAt: now,
        deliveredAt: now,
        createdByStaff: actor.id,
        trackCashCollection: true,
        paymentMethod: body.method!,
        posCollection: body.method === 'manual_pos' ? property.posCollection : null,
        ...(body.method === 'manual_transfer' && property.transferAccount
          ? { transferAccount: property.transferAccount as Prisma.InputJsonValue }
          : {}),
        idempotencyKey: 'breakfast:' + p + ':' + body.requestId,
        subtotalMinor: deliveryMinor,
        appliedVatRate: String(vatRate),
        serviceChargeMinor: 0,
        serviceChargeIsFixed: true,
        totalMinor: deliveryMinor,
        taxMinor: Number(tax.ofWhichVat),
        currency: 'NGN',
        items: {
          create: {
            outletMenuItemId: line.id,
            quantity: 1,
            status: 'delivered',
            unitPriceMinor: deliveryMinor,
            linePriceMinor: deliveryMinor,
            menuItemSnapshot: {
              name,
              menuSection: 'services',
              kitchenStation: 'general',
              price: deliveryMinor,
              modifiers: [],
              modifierDescriptions: [],
              allergenTags: [],
            },
          },
        },
        events: {
          create: {
            revision: 1,
            actorType: 'staff',
            actorId: actor.id,
            toStatus: 'completed',
            note: 'Breakfast delivered. Payment must be verified separately.',
          },
        },
      },
    });
    return order.id;
  }
}
