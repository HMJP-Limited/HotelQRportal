import { timedBill, orderClock } from '../finance/bill-balance.js';
import { ServiceDesk, ticketInput, ticketAction, routingInput } from './service-desk.js';
import { cashierAccess } from '@hotelqr/contracts';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { dueOnBill } from '../finance/bill-balance.js';
import { ownsProperty } from '../manager/order-deletion.js';
import { authorize, scopedRoles } from '../manager/transaction-policy.js';
import { creditedOrders } from '../order/order-attribution.js';
import { conversionBill, eligibleExecutiveBill } from '../order/owner-orders.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { supportReply } from './support-guide.js';
import { provider, providerEndpoint, type Provider } from './support-provider.js';
import {
  aiActivityFilters,
  checkAiProvider,
  discoverAiModels,
  saveAiProvider,
  saveAiRouting,
  StaffAiService,
} from './staff-ai.service.js';

import { ledger } from '../manager/settlement.js';
const kind = z.enum(['void', 'executive', 'cancel']);
type Kind = z.infer<typeof kind>;
const roles = z
  .array(
    z.enum([
      'group_admin',
      'property_admin',
      'supervisor',
      'cashier',
      'accountant',
      'front_desk',
      'waiter',
      'runner',
      'kitchen',
      'bar',
    ]),
  )
  .max(10);
const preferences = z.strictObject({
  chat: z.boolean(),
  voidRequests: z.boolean(),
  executiveRequests: z.boolean(),
  reminders: z.boolean(),
  duplicateMinutes: z.int().min(0).max(1440).optional(),
  reminderMinutes: z.int().min(0).max(1440),
  voidRoles: roles,
  executiveRoles: roles,
});
const settings = preferences.extend({
  providerEnabled: z.boolean(),
  provider,
  model: z
    .string()
    .trim()
    .max(120)
    .regex(/^[\w.:\-/]*$/),
  dailyLimit: z.int().min(1).max(5000),
});
const save = z.strictObject({
  revision: z.int().nonnegative(),
  settings,
  apiKey: z
    .string()
    .trim()
    .min(5)
    .max(2048)
    .regex(/^[\x21-\x7e]+$/)
    .nullable()
    .optional(),
});
const savePreferences = z.strictObject({ revision: z.int().nonnegative(), settings: preferences });
const request = z.strictObject({
  split: z
    .strictObject({ order: z.uuid(), sale: z.uuid(), revision: z.int().nonnegative() })
    .optional(),
  kind,
  orderNumber: z.string().trim().min(6).max(80),
  reason: z.string().trim().min(6).max(500),
});
const chat = z.strictObject({ message: z.string().trim().min(1).max(500) });
const decide = z.strictObject({
  state: z.enum(['completed', 'declined', 'withdrawn']),
  note: z.string().trim().max(500).default(''),
});
type Settings = z.infer<typeof settings>;
type Tx = Prisma.TransactionClient;
type Actor = StaffUserData;
const defaults: Settings = {
  chat: true,
  voidRequests: true,
  executiveRequests: true,
  reminders: true,
  reminderMinutes: 30,
  providerEnabled: false,
  provider: 'openai',
  model: '',
  dailyLimit: 100,
  voidRoles: [],
  executiveRoles: [],
};
const leaders = ['group_admin', 'property_admin', 'manager'];
const inactive = ['cart_pending', 'closed', 'cancelled', 'voided', 'expired', 'refunded'];
const collectionMethods = ['cash_on_delivery', 'manual_pos', 'manual_transfer'];
function enabled(config: Settings, type: Kind) {
  return type !== 'executive' ? config.voidRequests : config.executiveRequests;
}

type Stored = {
  revision: number;
  settings: Settings;
  credentials: Partial<Record<Provider, string>>;
};
type RequestRow = {
  id: string;
  order_id: string | null;
  order_number: string;
  requester_id: string;
  kind: Kind;
  reason: string;
  state: 'open' | 'completed' | 'declined' | 'withdrawn';
  created_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  decision: string | null;
};
const orderSelect = {
  id: true,
  number: true,
  propertyId: true,
  outletId: true,
  totalMinor: true,
  currency: true,
  financialRevision: true,
  status: true,
  paymentMethod: true,
  placedAt: true,
  outlet: { select: { nameI18n: true } },
  ...timedBill,
} satisfies Prisma.OrderSelect;
type SupportOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

@Injectable()
export class SupportService {
  constructor(
    readonly db: PrismaClient,
    private readonly vault: ReportCrypto,
  ) {}

  async config(property: string, tx: Tx = this.db): Promise<Stored> {
    const [row] = await tx.$queryRaw<Stored[]>`
      SELECT revision, settings, credentials FROM staff_support_settings WHERE property_id=${property}
    `;
    return row ?? { revision: 0, settings: defaults, credentials: {} };
  }

  view({ revision, settings: current, credentials }: Stored) {
    return {
      revision,
      settings: current,
      configured: Object.keys(credentials),
      compatibleAvailable: !!process.env.STAFF_SUPPORT_COMPATIBLE_ENDPOINT,
    };
  }

  async update(
    property: string,
    actor: Actor,
    input: z.infer<typeof save> | z.infer<typeof savePreferences>,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${property} FOR UPDATE`;
      const before = await this.config(property, tx);
      if (input.revision !== before.revision)
        throw new ConflictException('Reload settings before saving.');
      const current = { ...before.settings, ...input.settings };
      const apiKey = 'apiKey' in input ? input.apiKey : undefined;
      const aiChanged =
        apiKey !== undefined ||
        current.providerEnabled !== before.settings.providerEnabled ||
        current.provider !== before.settings.provider ||
        current.model !== before.settings.model ||
        current.dailyLimit !== before.settings.dailyLimit;
      if (aiChanged) {
        const [moved] = await tx.$queryRaw<{ configured: boolean }[]>`
          SELECT EXISTS(SELECT 1 FROM staff_ai_configuration WHERE property_id=${property}) AS configured
        `;
        if (moved?.configured)
          throw new ConflictException(
            'Manage AI providers and models in the AI & Staff Support group.',
          );
      }
      const credentials = { ...before.credentials };
      if (apiKey === null) delete credentials[current.provider];
      else if (apiKey)
        credentials[current.provider] = this.vault.encrypt(
          apiKey,
          this.aad(property, current.provider),
        );
      if (aiChanged && current.providerEnabled) {
        if (!current.model || !credentials[current.provider])
          throw new BadRequestException('Choose a model and save its API key before enabling AI.');
        try {
          providerEndpoint(current.provider);
        } catch {
          throw new BadRequestException(
            'The compatible gateway requires a valid server-side endpoint.',
          );
        }
      }
      const revision = before.revision + 1;
      await tx.$executeRaw`
        INSERT INTO staff_support_settings (property_id, revision, settings, credentials)
        VALUES (${property}, ${revision}, ${JSON.stringify(current)}::jsonb, ${JSON.stringify(credentials)}::jsonb)
        ON CONFLICT (property_id) DO UPDATE SET revision=EXCLUDED.revision,
          settings=EXCLUDED.settings, credentials=EXCLUDED.credentials
      `;
      await tx.auditLog.create({
        data: {
          propertyId: property,
          actorId: actor.id,
          actorType: 'staff',
          action: 'staff_support.settings',
          targetType: 'property',
          targetId: property,
          before: this.view(before),
          after: this.view({ revision, settings: current, credentials }),
        },
      });
      return this.view({ revision, settings: current, credentials });
    });
  }

  private aad(p: string, id: Provider) {
    return 'staff-support:' + p + ':' + id;
  }

  async access(p: string, actor: Actor) {
    if (actor.lockedStation || actor.id.startsWith('assist_')) throw new ForbiddenException();
    if (
      actor.roles.some((role) => role.propertyId === p) ||
      (await ownsProperty(this.db, actor, p))
    )
      return;
    throw new ForbiddenException();
  }

  private async visibility(p: string, actor: Actor): Promise<Prisma.OrderWhereInput> {
    if (await ownsProperty(this.db, actor, p)) return {};
    const scope = actor.roles.filter((role) => role.propertyId === p);
    return {
      OR: [
        ...scope
          .filter((role) => leaders.includes(role.role) || role.role === 'cashier')
          .map((role) => (role.outletId ? { outletId: role.outletId } : {})),
        ...scope.map((role) => ({ ...creditedOrders(actor.id), outletId: role.outletId })),
      ],
    };
  }

  async create(p: string, actor: Actor, input: z.infer<typeof request>) {
    const scope = await this.visibility(p, actor);
    return this.db.$transaction(async (tx) => {
      const { settings: current } = await this.config(p, tx);
      if (!enabled(current, input.kind))
        throw new ForbiddenException('This request type is disabled.');
      if (input.kind === 'cancel' && !input.split)
        throw new BadRequestException('Open a split order first.');
      if (input.split) {
        const { order, sale, revision } = input.split;
        await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${order} AND "propertyId"=${p} FOR UPDATE`;
        const item = (await ledger(tx, p, actor, undefined, order)).rows.find((r) => r.id === sale);
        if (!item?.canRequest || input.kind === 'executive') throw new ForbiddenException();
        if (
          !item.active ||
          item.revision !== revision ||
          item.shared ||
          (input.kind === 'cancel' && (item.status !== 'placed' || item.remaining !== item.total))
        )
          throw new ConflictException(
            'The bill changed or is ineligible. Refresh and review the full order.',
          );
      }
      const matches = await tx.order.findMany({
        where: {
          propertyId: p,
          isSynthetic: false,
          AND: [input.split ? { id: input.split.order } : scope],
          status: { notIn: inactive },
          number: { equals: input.orderNumber.replace(/^#/, ''), mode: 'insensitive' },
        },
        select: orderSelect,
        take: 2,
      });
      const order = matches[0];
      if (matches.length !== 1 || !order)
        throw new NotFoundException('No eligible order with that full ID in your scope.');
      if (input.kind === 'void' && order.paymentMethod === 'owner_internal')
        throw new ConflictException('Open Executive orders to review this order.');
      if (input.kind === 'executive') await eligibleExecutiveBill(tx, p, { id: order.id }, scope);
      // Serialize requests by operator, even when they concern different orders.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'staff-support:' + actor.id}))::text`;
      const [usage] = await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM staff_support_requests
        WHERE property_id=${p} AND requester_id=${actor.id} AND created_at>now()-interval '1 day'
      `;
      if ((usage?.count ?? 0) >= 60)
        throw new ConflictException('The daily request limit has been reached.');
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO staff_support_requests (id, property_id, order_id, order_number, requester_id, kind, reason)
        VALUES (${randomUUID()}, ${p}, ${order.id}, ${order.number}, ${actor.id}, ${input.kind}, ${input.reason})
        ON CONFLICT DO NOTHING RETURNING id
      `;
      if (!rows.length)
        throw new ConflictException('An open request of this type already exists for this order.');
      return rows[0];
    });
  }

  private async reviewer(
    tx: Tx,
    actor: Actor,
    order: SupportOrder,
    type: Kind,
    current: Settings,
    reason: string,
  ) {
    try {
      const scoped = await scopedRoles(tx, actor, order.propertyId, order.outletId);
      if (
        reason.startsWith('[Duplicate]') &&
        !scoped.some((r) => [...leaders, 'supervisor', 'hotel_manager'].includes(r))
      )
        return false;
      const routing = type !== 'executive' ? current.voidRoles : current.executiveRoles;
      if (
        routing.length &&
        !scoped.some((role) => routing.some((selected) => selected === role)) &&
        !(actor.mfaAt && (await ownsProperty(this.db, actor, order.propertyId)))
      )
        return false;
      if (type === 'executive') return scoped.some((role) => leaders.includes(role));
      // The final transaction form applies all business-day, payment, revision and MFA rules.
      const discount = await tx.managerActionRequest.aggregate({
        where: { orderId: order.id, action: 'discount', status: 'completed' },
        _sum: { amountMinor: true },
      });
      if (type === 'cancel') {
        const result = await authorize(
          tx,
          actor,
          order,
          'cancel',
          order.totalMinor - (discount._sum.amountMinor ?? 0),
        );
        return !result.review;
      }
      const permit = await authorize(
        tx,
        actor,
        order,
        'void',
        Math.max(0, order.totalMinor - (discount._sum.amountMinor ?? 0)),
      );
      if (permit.review) return false;
      if (order.cashCollections.length || order.payments.length || order.pmsPostings.length)
        return !(await authorize(tx, actor, order, 'refund', order.totalMinor)).review;
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  async queue(p: string, actor: Actor, current: Settings) {
    const ownerReview = !!actor.mfaAt && (await ownsProperty(this.db, actor, p));
    const direct = actor.roles.filter((role) => role.propertyId === p);
    const allOutlets =
      direct.some((role) => !role.outletId) || (await ownsProperty(this.db, actor, p));
    const outlets = direct.flatMap((role) => (role.outletId ? [role.outletId] : []));
    const rows = await this.db.$queryRaw<RequestRow[]>`
      SELECT r.* FROM staff_support_requests r LEFT JOIN active_orders o ON o.id=r.order_id
      WHERE r.property_id=${p} AND (r.order_id IS NULL OR o.id IS NOT NULL) AND (r.requester_id=${actor.id} OR
        (r.order_id IS NULL AND ${ownerReview} AND (r.state='open' OR r.decided_by=${actor.id})) OR
        ((r.state='open' OR r.decided_by=${actor.id}) AND o."propertyId"=${p}
          AND (${allOutlets} OR o."outletId"=any(${outlets}::text[]))))
      ORDER BY r.state='open' DESC, r.created_at DESC LIMIT 250
    `;
    const orderIds = rows.flatMap((row) => (row.order_id ? [row.order_id] : []));
    const orders = await this.db.order.findMany({
      where: { id: { in: orderIds }, propertyId: p },
      select: orderSelect,
    });
    const index = new Map(orders.map((order) => [order.id, order]));
    const result = [];
    for (const row of rows) {
      const order = index.get(row.order_id ?? '');
      const mine = row.requester_id === actor.id;
      const eligibleReviewer =
        (row.state === 'open' || row.decided_by === actor.id) &&
        (order
          ? (ownerReview && inactive.includes(order.status)) ||
            (await this.reviewer(this.db, actor, order, row.kind, current, row.reason))
          : !row.order_id && ownerReview);
      const review = !mine && row.state === 'open' && eligibleReviewer;
      const reviewedByMe = row.state !== 'open' && row.decided_by === actor.id && eligibleReviewer;
      if (!mine && !review && !reviewedByMe) continue;
      let canAct =
        review &&
        !!order &&
        enabled(current, row.kind) &&
        !inactive.includes(order.status) &&
        order.paymentMethod !== 'owner_internal';
      if (canAct && row.kind === 'executive') {
        try {
          await conversionBill(this.db, p, actor, { id: order!.id });
        } catch (e) {
          if (
            !(e instanceof BadRequestException) &&
            !(e instanceof ForbiddenException) &&
            !(e instanceof ConflictException)
          )
            throw e;
          canAct = false;
        }
      }
      result.push({
        id: row.id,
        number: row.order_number,
        kind: row.kind,
        reason: row.reason,
        state: row.state,
        createdAt: row.created_at,
        decidedAt: row.decided_at,
        decision: row.decision,
        mine,
        review,
        reviewedByMe,
        canAct,
        canComplete:
          review && !!order && !canAct && (await this.wasApplied(this.db, p, row, order)),
        outletId: order?.outletId,
        outlet: order ? outletName(order.outlet.nameI18n) : 'Order removed · close with a reason',
      });
    }
    return result;
  }

  private async wasApplied(tx: Tx, p: string, row: RequestRow, order: SupportOrder) {
    if (row.kind === 'cancel')
      return (
        order.status === 'cancelled' &&
        !!(await tx.order.count({ where: { id: order.id, cancelledAt: { gte: row.created_at } } }))
      );
    return row.kind === 'executive'
      ? order.paymentMethod === 'owner_internal' &&
          (
            await tx.$queryRaw<{ id: string }[]>`
                  SELECT id FROM owner_orders WHERE property_id=${p}
                  AND order_id=${order.id} AND created>=${row.created_at} LIMIT 1
                `
          ).length > 0
      : ['voided', 'completed_with_comp'].includes(order.status) &&
          (await tx.managerActionRequest.count({
            where: {
              orderId: order.id,
              action: 'void',
              status: 'completed',
              executedAt: { gte: row.created_at },
            },
          })) > 0;
  }

  async resolve(p: string, actor: Actor, id: string, input: z.infer<typeof decide>) {
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<RequestRow[]>`
        SELECT * FROM staff_support_requests WHERE property_id=${p} AND id=${id} FOR UPDATE
      `;
      if (!row) throw new NotFoundException();
      if (input.state === 'withdrawn') {
        if (row.requester_id !== actor.id) throw new ForbiddenException();
      } else {
        const order =
          row.order_id &&
          (await tx.order.findFirst({
            where: { id: row.order_id, propertyId: p },
            select: orderSelect,
          }));
        const { settings: current } = await this.config(p, tx);
        if (
          row.requester_id === actor.id ||
          !(order
            ? (inactive.includes(order.status) &&
                actor.mfaAt &&
                (await ownsProperty(this.db, actor, p))) ||
              (await this.reviewer(tx, actor, order, row.kind, current, row.reason))
            : !row.order_id &&
              input.state === 'declined' &&
              actor.mfaAt &&
              (await ownsProperty(this.db, actor, p)))
        )
          throw new ForbiddenException(
            'Your current transaction privileges do not allow this review.',
          );
        if (input.state === 'declined' && input.note.length < 6)
          throw new BadRequestException('Explain why this request was declined.');
        const applied = order && (await this.wasApplied(tx, p, row, order));
        if (input.state === 'declined' && applied)
          throw new ConflictException(
            'The order change has already been applied. Close this request as completed.',
          );
        if (input.state === 'completed') {
          if (!applied)
            throw new ConflictException(
              'Finish the transaction in the order controls before closing this request.',
            );
        }
      }
      if (row.state !== 'open') throw new ConflictException('This request is already closed.');
      await tx.$executeRaw`
        UPDATE staff_support_requests SET state=${input.state}, decided_at=now(),
        decided_by=${actor.id}, decision=${input.note || null} WHERE id=${id}
      `;
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: actor.id,
          actorType: 'staff',
          targetType: 'staff_support_request',
          targetId: row.id,
          action: 'staff_support.decision',
          before: { state: row.state },
          after: {
            state: input.state,
            order: row.order_id,
            number: row.order_number,
            note: input.note,
          },
        },
      });
      return { state: input.state };
    });
  }

  async reminders(p: string, actor: Actor, current: Settings) {
    if (!current.reminders) return [];
    const scope = await this.visibility(p, actor);
    // Fetch the newest eligible collection records, with an age floor to leave the cashier time to collect.
    const age = new Date(Date.now() - current.reminderMinutes * 60_000);
    const orders = await this.db.order.findMany({
      where: {
        propertyId: p,
        isSynthetic: false,
        placedAt: { lte: age },
        paymentMethod: { in: collectionMethods },
        status: { notIn: inactive },
        totalMinor: { gt: 0 },
        scheduledFor: null,
        AND: [scope],
      },
      select: orderSelect,
      orderBy: { placedAt: 'desc' },
      take: 350,
    });
    return orders
      .map((order) => ({
        id: order.id,
        number: order.number,
        outletId: order.outletId,
        placedAt: order.placedAt,
        ...orderClock(order),
        outlet: outletName(order.outlet.nameI18n),
        amountMinor: dueOnBill(order),
        currency: order.currency,
        cash: order.paymentMethod === 'cash_on_delivery',
        cashier: actor.roles.some(
          (r) =>
            r.propertyId === p &&
            cashierAccess(r) &&
            (!r.outletId || r.outletId === order.outletId),
        ),
      }))
      .filter((entry) => entry.amountMinor > 0)
      .slice(0, 40);
  }
}

function outletName(raw: Prisma.JsonValue | undefined) {
  return typeof raw === 'object' &&
    raw !== null &&
    !Array.isArray(raw) &&
    typeof raw.en === 'string'
    ? raw.en
    : 'Outlet';
}

@Controller('api/v1/staff/support/:propertyId')
@UseGuards(JwtAuthGuard)
class StaffSupportController {
  constructor(
    private readonly support: SupportService,
    private readonly ai: StaffAiService,
    private readonly desk: ServiceDesk,
  ) {}

  private async chatEnabled(p: string, actor: Actor) {
    await this.support.access(p, actor);
    if (!(await this.support.config(p)).settings.chat) throw new ForbiddenException();
  }
  @Get('tickets')
  @Header('Cache-Control', 'private, no-store')
  async tickets(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.chatEnabled(p, actor);
    return this.desk.inbox(p, actor);
  }
  @Get('tickets/:id')
  @Header('Cache-Control', 'private, no-store')
  async ticket(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.chatEnabled(p, actor);
    return this.desk.detail(p, actor, id);
  }
  @Post('tickets')
  async start(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Body(new ZodValidationPipe(ticketInput)) input: z.infer<typeof ticketInput>,
  ) {
    await this.chatEnabled(p, actor);
    return this.desk.create(p, actor, input);
  }
  @Post('tickets/:id')
  async respond(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ticketAction)) input: z.infer<typeof ticketAction>,
  ) {
    await this.chatEnabled(p, actor);
    return this.desk.change(p, actor, id, input);
  }
  @Get('routing')
  @Header('Cache-Control', 'private, no-store')
  async routes(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.chatEnabled(p, actor);
    return this.desk.routes(p, actor);
  }
  @Put('routing')
  async route(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Body(new ZodValidationPipe(routingInput)) input: z.infer<typeof routingInput>,
  ) {
    await this.chatEnabled(p, actor);
    return this.desk.routes(p, actor, input);
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async status(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.support.access(p, actor);
    const { settings: current } = await this.support.config(p);
    return {
      chat: current.chat,
      voidRequests: current.voidRequests,
      executiveRequests: current.executiveRequests,
      reminders: current.reminders,
    };
  }

  @Get('inbox')
  @Header('Cache-Control', 'private, no-store')
  async inbox(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.support.access(p, actor);
    const { settings: current } = await this.support.config(p);
    const [requests, reminders] = await Promise.all([
      this.support.queue(p, actor, current),
      this.support.reminders(p, actor, current),
    ]);
    return { requests, reminders };
  }

  @Post('requests')
  @Header('Cache-Control', 'private, no-store')
  async create(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Body(new ZodValidationPipe(request)) input: z.infer<typeof request>,
  ) {
    await this.support.access(p, actor);
    return this.support.create(p, actor, input);
  }

  @Put('requests/:id')
  @Header('Cache-Control', 'private, no-store')
  async decide(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: Actor,
    @Body(new ZodValidationPipe(decide)) input: z.infer<typeof decide>,
  ) {
    await this.support.access(p, actor);
    return this.support.resolve(p, actor, id, input);
  }

  @Post('chat')
  @Header('Cache-Control', 'private, no-store')
  async chat(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Body(new ZodValidationPipe(chat)) input: z.infer<typeof chat>,
  ) {
    await this.support.access(p, actor);
    const current = await this.support.config(p);
    if (!current.settings.chat) throw new ForbiddenException('Staff support chat is disabled.');
    const reply = await supportReply(input.message, (topic, terms, signal) =>
      this.ai.answer(p, topic, terms, signal),
    );
    return {
      ...reply,
      action:
        reply.topic === 'void' && current.settings.voidRequests
          ? 'void'
          : reply.topic === 'executive' && current.settings.executiveRequests
            ? 'executive'
            : null,
    };
  }
}

@Controller('api/v1/admin/properties/:propertyId/staff-support')
@UseGuards(JwtAuthGuard)
class SupportSettingsController {
  constructor(
    private readonly support: SupportService,
    private readonly auth: AuthService,
    private readonly ai: StaffAiService,
  ) {}

  private async check(p: string, actor: Actor, proof?: string, stepUp = false) {
    if (!(await ownsProperty(this.support.db, actor, p))) throw new ForbiddenException();
    if (stepUp && !this.auth.verifyStepUp(proof, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm these settings with MFA.' },
      });
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.check(p, actor);
    return this.support.view(await this.support.config(p));
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  async save(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(save)) input: z.infer<typeof save>,
  ) {
    await this.check(p, actor, proof, true);
    return this.support.update(p, actor, input);
  }

  @Get('preferences')
  @Header('Cache-Control', 'private, no-store')
  async readPreferences(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
  ) {
    await this.check(p, actor);
    const { revision, settings: current } = await this.support.config(p);
    return { revision, settings: supportPreferences(current) };
  }

  @Put('preferences')
  @Header('Cache-Control', 'private, no-store')
  async writePreferences(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(savePreferences)) input: z.infer<typeof savePreferences>,
  ) {
    await this.check(p, actor, proof, true);
    const { revision, settings: current } = await this.support.update(p, actor, input);
    return { revision, settings: supportPreferences(current) };
  }

  @Post('test')
  @Header('Cache-Control', 'private, no-store')
  async test(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
  ) {
    await this.check(p, actor, proof, true);
    try {
      const { settings } = await this.support.config(p);
      const result = await this.ai.check(p, {
        providerId: 'legacy-' + settings.provider,
        model: settings.model,
      });
      if (result.outcome !== 'healthy') throw new Error('Provider check failed.');
    } catch {
      throw new BadRequestException(
        'Provider test failed. Check the saved model, key, endpoint and daily limit.',
      );
    }
    return { connected: true };
  }
}

function supportPreferences(config: Settings) {
  const {
    chat,
    voidRequests,
    executiveRequests,
    reminders,
    duplicateMinutes,
    reminderMinutes,
    voidRoles,
    executiveRoles,
  } = config;
  return {
    chat,
    voidRequests,
    executiveRequests,
    reminders,
    duplicateMinutes,
    reminderMinutes,
    voidRoles,
    executiveRoles,
  };
}

@Controller('api/v1/admin/properties/:propertyId/staff-ai')
@UseGuards(JwtAuthGuard)
class StaffAiController {
  constructor(
    private readonly ai: StaffAiService,
    private readonly support: SupportService,
    private readonly auth: AuthService,
  ) {}

  private async check(p: string, actor: Actor, proof?: string, stepUp = false) {
    if (!(await ownsProperty(this.support.db, actor, p))) throw new ForbiddenException();
    if (stepUp && !this.auth.verifyStepUp(proof, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm this AI action with MFA.' },
      });
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: Actor) {
    await this.check(p, actor);
    return this.ai.settings(p);
  }

  @Put('providers')
  @Header('Cache-Control', 'private, no-store')
  async saveProvider(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(saveAiProvider)) input: z.infer<typeof saveAiProvider>,
  ) {
    await this.check(p, actor, proof, true);
    return this.ai.saveProvider(p, actor, input);
  }

  @Post('providers/catalogue')
  @Header('Cache-Control', 'private, no-store')
  async catalogue(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(discoverAiModels)) input: z.infer<typeof discoverAiModels>,
  ) {
    await this.check(p, actor, proof, true);
    return this.ai.modelCatalogue(p, input.providerId);
  }

  @Put('routing')
  @Header('Cache-Control', 'private, no-store')
  async saveRouting(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(saveAiRouting)) input: z.infer<typeof saveAiRouting>,
  ) {
    await this.check(p, actor, proof, true);
    return this.ai.saveRouting(p, actor, input);
  }

  @Get('activity')
  @Header('Cache-Control', 'private, no-store')
  async activity(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Query(new ZodValidationPipe(aiActivityFilters)) filters: z.infer<typeof aiActivityFilters>,
  ) {
    await this.check(p, actor);
    return this.ai.activity(p, filters);
  }

  @Post('activity/check')
  @Header('Cache-Control', 'private, no-store')
  async checkProvider(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: Actor,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(checkAiProvider)) input: z.infer<typeof checkAiProvider>,
  ) {
    await this.check(p, actor, proof, true);
    return this.ai.check(p, input);
  }
}

@Module({
  imports: [AuthModule],
  providers: [SupportService, StaffAiService, ReportCrypto, ServiceDesk],
  controllers: [StaffSupportController, SupportSettingsController, StaffAiController],
})
export class StaffSupportModule {}
