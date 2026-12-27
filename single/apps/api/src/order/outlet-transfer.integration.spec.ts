import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { routeItems } from '../manager/pos-operations.js';
import { allOrders, personalOrders } from './assisted-history.js';
import { bulkMoveOutlet, bulkOutletMoveInput } from './outlet-transfer-batch.js';
import { moveOutlet } from './outlet-transfer.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('transfers an unpaid room order once and preserves order details and enforces delegated outlet scope', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const make = async (
    role: string,
    outletId?: string,
    status = 'active',
  ): Promise<StaffUserData> => {
    const { id, email, name } = await db.user.create({
      data: {
        propertyId: p,
        name: role + '-' + randomUUID(),
        status,
        email: randomUUID() + '@example.invalid',
        roleAssignments: { create: { role, propertyId: p, outletId } },
      },
    });
    return { id, email, name, propertyId: p, roles: [{ propertyId: p, outletId, role }] };
  };
  try {
    await db.property.create({
      data: { id: p, name: 'Move test', timeZone: 'UTC', baseCurrency: 'NGN' },
    });
    for (const id of [a, b])
      await db.outlet.create({
        data: { propertyId: p, id, type: 'restaurant', nameI18n: { en: id } },
      });
    const owner = await make('group_admin'),
      manager = await make('manager'),
      sourceManager = await make('manager', a),
      dest = await make('waiter'),
      src = await make('waiter'),
      local = await make('front_desk', a),
      inactive = await make('waiter', undefined, 'disabled');

    const room = await db.room.create({ data: { propertyId: p, number: '301' } });
    const item = randomUUID();
    await db.menuItem.create({
      data: {
        id: item,
        propertyId: p,
        sku: item,
        baseNameI18n: { en: 'Tea' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const bind = (outletId: string) =>
      db.outletMenuItem.create({
        data: { outletId, menuItemId: item, priceMinor: 50000, currency: 'NGN' },
      });
    const original = await bind(a);
    const o = await db.order.create({
      data: {
        propertyId: p,
        outletId: a,
        roomId: room.id,
        number: randomUUID(),
        paymentMethod: 'manual_pos',
        subtotalMinor: 50000,
        totalMinor: 60000,
        taxMinor: 0,
        serviceChargeMinor: 10000,
        events: {
          create: { revision: 1, actorType: 'staff', actorId: src.id, toStatus: 'placed' },
        },
        items: {
          create: {
            outletMenuItemId: original.id,
            menuItemSnapshot: { name: 'Tea', menuSection: 'food' },
            quantity: 1,
            unitPriceMinor: 50000,
            linePriceMinor: 50000,
          },
        },
      },
    });
    const originalLine = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    await db.orderAttribution.create({
      data: { orderId: o.id, staffId: src.id, propertyId: p, version: 1 },
    });
    const request = {
      id: o.id,
      source: a,
      destination: b,
      change: {
        staffId: dest.id,
        reason: 'Wrong ordering outlet',
        revision: o.revision,
        total: 60000,
        assignment: 1,
      },
    };
    const move = (actor: StaffUserData) => moveOutlet(db, actor, p, request);
    for (const who of [local, src, inactive])
      await expect(move(who)).rejects.toMatchObject({ status: 403 });
    await expect(move(owner)).rejects.toThrow(/unavailable/);
    const target = await bind(b);
    const admin = await make('property_admin');
    await expect(moveOutlet(db, admin, p, { id: o.id, source: a })).resolves.toMatchObject({
      outlets: [{ id: b }],
    });
    await expect(
      moveOutlet(db, admin, randomUUID(), { id: o.id, source: a }),
    ).rejects.toMatchObject({ status: 403 });
    const grant = async (outletId: string) => {
      const assignment = await db.roleAssignment.upsert({
        where: {
          id:
            (
              await db.roleAssignment.findFirst({
                where: { userId: local.id, outletId },
                select: { id: true },
              })
            )?.id ?? randomUUID(),
        },
        update: {},
        create: { userId: local.id, propertyId: p, outletId, role: 'front_desk' },
      });
      await db.$executeRaw`INSERT INTO staff_page_grants
        (assignment_id,property_id,outlet_id,user_id,role,tasks)
        VALUES (${assignment.id},${p},${outletId},${local.id},'front_desk',ARRAY['orders.move_outlet'])`;
      return assignment.id;
    };
    await grant(a);
    await expect(move(local)).rejects.toMatchObject({ status: 403 });
    const secondGrant = await grant(b);
    await expect(
      moveOutlet(db, local, p, { id: o.id, source: a, destination: b }),
    ).resolves.toMatchObject({ total: 60000 });
    await db.$executeRaw`DELETE FROM staff_page_grants WHERE assignment_id=${secondGrant}`;
    await expect(move(local)).rejects.toMatchObject({ status: 403 });
    await expect(
      moveOutlet(db, sourceManager, p, { id: o.id, source: a, destination: b }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      allOrders(db, sourceManager, p, { day: 'all', page: 1, outletId: b }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      moveOutlet(db, manager, p, { id: o.id, source: a, destination: b }),
    ).resolves.toMatchObject({ total: 60000 });

    await expect(
      moveOutlet(db, owner, p, { ...request, change: { ...request.change, revision: 9 } }),
    ).rejects.toMatchObject({ status: 409 });
    const policy = {
      enabled: true,
      rules: [
        { source: a, food: b, drinks: a, autoPrint: false },
        { source: b, food: b, drinks: a, autoPrint: false },
      ],
    };
    await db.$executeRaw`insert into pos_options(property_id,area,settings,revision) values(${p},'routing',${JSON.stringify(policy)}::jsonb,1)`;
    await db.$transaction((tx) => routeItems(tx, o.id, undefined, src.id));
    expect(await db.$queryRaw`select destination from split_sales where order_id=${o.id}`).toEqual([
      { destination: b },
    ]);
    await db.$executeRaw`update prep_tickets set print_state='printed' where order_id=${o.id}`;
    await expect(move(owner)).rejects.toThrow(/kitchen ticket/);
    await db.$executeRaw`update prep_tickets set print_state='pending' where order_id=${o.id}`;
    const outcomes = await Promise.allSettled([move(owner), move(manager)]);
    if (outcomes.every((o) => o.status === 'rejected')) throw outcomes[0]!.reason;
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.$queryRaw`select source from prep_orders where order_id=${o.id}`).toEqual([
      { source: b },
    ]);
    expect(await db.$queryRaw`select id from split_sales where order_id=${o.id}`).toHaveLength(0);
    expect(await db.$queryRaw`select id from prep_tickets where order_id=${o.id}`).toHaveLength(0);
    const result = await db.order.findUniqueOrThrow({
      where: { id: o.id },
      include: { items: true, attribution: true, events: { orderBy: { revision: 'asc' } } },
    });
    expect(result).toMatchObject({
      outletId: b,
      number: o.number,
      dailyNumber: o.dailyNumber,
      roomId: o.roomId,
      totalMinor: 60000,
      serviceChargeMinor: 10000,
      attribution: { staffId: src.id, version: 1 },
      placedAt: o.placedAt,
      items: [{ ...originalLine, outletMenuItemId: target.id }],
      events: [
        { actorId: src.id, revision: 1 },
        { note: 'Outlet transferred', revision: 2 },
      ],
    });
    expect(
      await db.auditLog.count({ where: { propertyId: p, action: 'order.outlet_transferred' } }),
    ).toBe(1);
    await db.order.update({ where: { id: o.id }, data: { status: 'accepted' } });
    await expect(moveOutlet(db, owner, p, { id: o.id, source: b })).rejects.toMatchObject({
      status: 409,
    });
    await db.order.update({ where: { id: o.id }, data: { status: 'placed' } });
    const payment = await db.payment.create({
      data: {
        orderId: o.id,
        method: 'manual_pos',
        provider: 'manual',
        status: 'captured',
        amountMinor: 10000,
        idempotencyKey: randomUUID(),
      },
    });
    const back = {
      id: o.id,
      source: b,
      destination: a,
      change: { ...request.change, revision: result.revision, assignment: 1 },
    };
    await expect(moveOutlet(db, manager, p, back)).rejects.toThrow(/settlement/);
    const captured = await db.payment.update({
      where: { id: payment.id },
      data: { amountMinor: 60000, paidAt: new Date(), capturedAt: new Date() },
    });
    await db.order.update({ where: { id: o.id }, data: { status: 'closed' } });
    const destinationManager = await make('manager', a);
    await expect(
      moveOutlet(db, destinationManager, p, {
        id: o.id,
        source: b,
        destination: a,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      moveOutlet(db, manager, p, { id: o.id, source: b, destination: a }),
    ).resolves.toMatchObject({ paid: true, outlets: [{ id: a }] });
    await expect(moveOutlet(db, admin, p, back)).resolves.toMatchObject({
      moved: true,
      paid: true,
    });
    await expect(db.payment.findMany({ where: { orderId: o.id } })).resolves.toEqual([captured]);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).outletId).toBe(b);
    const destination = await allOrders(db, destinationManager, p, {
      day: 'all',
      outletId: a,
      page: 1,
      q: 'Tea',
    });
    expect(destination.orders).toMatchObject([
      {
        id: o.id,
        dueMinor: 0,
        paymentState: 'paid',
        outletId: b,
        registerOutletId: a,
        staffName: src.name,
        room: '301',
        status: 'closed',
      },
    ]);
    await expect(
      allOrders(db, admin, p, { day: 'all', outletId: b, page: 1 }),
    ).resolves.toMatchObject({ orders: [] });
    await expect(personalOrders(db, src, p, { day: 'all', page: 1 })).resolves.toMatchObject({
      orders: [{ id: o.id, registerOutletId: a, staffName: src.name }],
    });
    await expect(moveOutlet(db, admin, p, back)).rejects.toMatchObject({ status: 404 });
    const newUnpaid = await db.order.create({
      data: {
        propertyId: p,
        outletId: a,
        roomId: room.id,
        number: randomUUID(),
        status: 'placed',
        paymentMethod: 'manual_pos',
        subtotalMinor: 50000,
        totalMinor: 50000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        createdByStaff: src.id,
        events: {
          create: { revision: 1, actorType: 'staff', actorId: src.id, toStatus: 'placed' },
        },
        items: {
          create: {
            outletMenuItemId: original.id,
            menuItemSnapshot: originalLine.menuItemSnapshot!,
            quantity: 1,
            unitPriceMinor: 50000,
            linePriceMinor: 50000,
          },
        },
      },
    });
    const unavailable = randomUUID();
    const selection = {
      action: 'preview' as const,
      source: a,
      destination: b,
      ids: [o.id, newUnpaid.id, unavailable],
    };
    await expect(bulkMoveOutlet(db, local, p, selection)).rejects.toMatchObject({ status: 403 });
    const preview = await bulkMoveOutlet(db, manager, p, selection);
    expect(preview.orders).toMatchObject([
      { id: o.id, paid: true },
      { id: newUnpaid.id, paid: false },
      { id: unavailable, error: expect.any(String) },
    ]);
    const eligible = preview.orders!.flatMap((order) =>
      'revision' in order && order.revision
        ? [
            {
              id: order.id,
              revision: order.revision,
              assignment: order.assignment!,
              total: order.total!,
              paid: order.paid!,
            },
          ]
        : [],
    );
    const batch = {
      action: 'move' as const,
      source: a,
      destination: b,
      reason: 'Move Rooms order batch',
      orders: eligible,
    };
    expect(
      bulkOutletMoveInput.safeParse({ ...batch, orders: [...eligible, eligible[0]] }).success,
    ).toBe(false);
    const auditCount = await db.auditLog.count({
      where: { propertyId: p, action: 'order.outlet_transferred' },
    });
    // The paid write runs first. A failure on the next order must roll the first one back.
    await expect(
      bulkMoveOutlet(db, owner, p, {
        ...batch,
        orders: [eligible[0]!, { ...eligible[1]!, revision: 12 }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      allOrders(db, owner, p, { day: 'all', outletId: a, page: 1 }),
    ).resolves.toMatchObject({ total: 2 });
    expect(
      await db.auditLog.count({ where: { propertyId: p, action: 'order.outlet_transferred' } }),
    ).toBe(auditCount);
    await expect(bulkMoveOutlet(db, owner, p, batch)).resolves.toMatchObject({
      moved: [
        { id: o.id, paid: true },
        { id: newUnpaid.id, paid: false },
      ],
    });
    expect(
      await db.auditLog.count({ where: { propertyId: p, action: 'order.outlet_transferred' } }),
    ).toBe(auditCount + 2);
    await expect(
      allOrders(db, owner, p, { day: 'all', outletId: b, page: 1 }),
    ).resolves.toMatchObject({
      orders: [
        { id: newUnpaid.id, outletId: b, dueMinor: 50000, staffName: src.name },
        { id: o.id, registerOutletId: b, outletId: b, dueMinor: 0, staffName: src.name },
      ],
    });
    await expect(db.payment.findMany({ where: { orderId: o.id } })).resolves.toEqual([captured]);
  } finally {
    await db.$disconnect();
  }
});

it('reviews and moves all 46 matching orders across pages while freezing the reviewed selection', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID();
  const source = randomUUID();
  const destination = randomUUID();
  const blockedOutlet = randomUUID();
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Bulk filter hotel', timeZone: 'UTC', baseCurrency: 'NGN' },
    });
    for (const id of [source, destination, blockedOutlet])
      await db.outlet.create({
        data: { id, propertyId, type: 'restaurant', nameI18n: { en: id } },
      });

    const manager = await db.user.create({
      data: {
        name: 'Bulk filter manager',
        email: randomUUID() + '@example.invalid',
        propertyId,
        roleAssignments: { create: { role: 'manager', propertyId } },
      },
    });
    const actor = {
      id: manager.id,
      name: manager.name,
      email: manager.email,
      propertyId,
      roles: [{ role: 'manager', propertyId }],
    };
    const item = await db.menuItem.create({
      data: {
        propertyId,
        sku: randomUUID(),
        baseNameI18n: { en: 'Transfer meal' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const outlets = await Promise.all(
      [source, destination, blockedOutlet].map((outletId) =>
        db.outletMenuItem.create({
          data: { outletId, menuItemId: item.id, priceMinor: 90000, currency: 'NGN' },
        }),
      ),
    );
    const create = (
      index: number,
      flags: {
        outlet?: 0 | 1 | 2;
        number?: string;
        paid?: boolean;
        status?: string;
        paymentMethod?: string;
        placedAt?: Date;
        actorId?: string;
      } = {},
    ) =>
      db.order.create({
        data: {
          propertyId,
          outletId: outlets[flags.outlet ?? 0]!.outletId,
          number: flags.number ?? 'BATCH-FILTER-' + index,
          status: flags.status ?? 'placed',
          paymentMethod: flags.paymentMethod ?? 'manual_pos',
          placedAt: flags.placedAt ?? new Date('2026-12-20T12:00:00Z'),
          subtotalMinor: 90000,
          totalMinor: 90000,
          taxMinor: 0,
          serviceChargeMinor: 0,
          items: {
            create: {
              outletMenuItemId: outlets[flags.outlet ?? 0]!.id,
              menuItemSnapshot: { name: 'Transfer meal', menuSection: 'food' },
              quantity: 1,
              unitPriceMinor: 90000,
              linePriceMinor: 90000,
            },
          },
          events: {
            create: {
              actorType: 'staff',
              actorId: flags.actorId ?? actor.id,
              toStatus: 'placed',
              revision: 1,
            },
          },
          ...(flags.paid && {
            payments: {
              create: {
                method: 'manual_pos',
                provider: 'hotel_manual',
                status: 'captured',
                amountMinor: 90000,
                paidAt: new Date(),
                capturedAt: new Date(),
                idempotencyKey: randomUUID(),
              },
            },
          }),
        },
      });
    const eligible = [];
    for (let index = 0; index < 46; index++)
      eligible.push(
        await create(index, {
          paid: index % 2 === 0,
          ...(index === 45 && { actorId: randomUUID() }),
        }),
      );
    const notMatching = [
      await create(50, { outlet: 2 }),
      await create(51, { status: 'completed' }),
      await create(52, { number: 'Different-order' }),
      await create(53, { paymentMethod: 'manual_transfer' }),
      await create(54, { placedAt: new Date('2026-12-19T23:59:00Z') }),
    ];
    const filters = {
      day: '2026-12-20',
      through: '2026-12-21',
      q: 'batch-filter',
      status: 'placed',
      paymentMethod: 'manual_pos',
    } as const;
    await expect(
      allOrders(db, actor, propertyId, { ...filters, outletId: source, page: 2 }),
    ).resolves.toMatchObject({
      total: 46,
      orders: Array.from({ length: 20 }, () => expect.any(Object)),
    });
    const previewInput = {
      action: 'preview-all' as const,
      view: 'management' as const,
      source,
      destination,
      filters,
    };
    await expect(
      bulkMoveOutlet(db, actor, propertyId, { ...previewInput, view: 'mine' }),
    ).resolves.toMatchObject({ matches: Array.from({ length: 45 }, () => expect.any(Object)) });
    const review = await bulkMoveOutlet(db, actor, propertyId, previewInput);
    expect(review.matches?.map(({ id }) => id).sort()).toEqual(eligible.map(({ id }) => id).sort());
    const orders = review.orders!.flatMap((order) =>
      'error' in order
        ? []
        : [
            order as {
              id: string;
              revision: number;
              assignment: number;
              total: number;
              paid: boolean;
            },
          ],
    );
    expect(orders).toHaveLength(46);
    expect(orders.filter((order) => order.paid)).toHaveLength(23);
    const arrivedAfterReview = await create(55);
    const commit = {
      action: 'move' as const,
      source,
      destination,
      orders,
      reason: 'Move reviewed order list',
    };
    expect(bulkOutletMoveInput.safeParse(commit).success).toBe(true);
    const changed = orders.at(-1)!;
    await db.order.update({ where: { id: changed.id }, data: { revision: { increment: 1 } } });
    await expect(bulkMoveOutlet(db, actor, propertyId, commit)).rejects.toMatchObject({
      status: 409,
    });
    expect(
      await db.auditLog.count({ where: { propertyId, action: 'order.outlet_transferred' } }),
    ).toBe(0);
    await db.order.update({ where: { id: changed.id }, data: { revision: changed.revision } });
    await expect(bulkMoveOutlet(db, actor, propertyId, commit)).resolves.toMatchObject({
      moved: Array.from({ length: 46 }, () => expect.any(Object)),
    });
    expect(
      await db.order.count({
        where: {
          id: { in: [...notMatching, arrivedAfterReview].map(({ id }) => id) },
          revision: 1,
        },
      }),
    ).toBe(6);
    const moved = await allOrders(db, actor, propertyId, {
      day: 'all',
      page: 1,
      pageSize: 100,
      outletId: destination,
    });
    expect(moved.total).toBe(46);
    expect(moved.orders.filter((order) => order.paymentState === 'paid')).toHaveLength(23);
  } finally {
    await db.$disconnect();
  }
});
