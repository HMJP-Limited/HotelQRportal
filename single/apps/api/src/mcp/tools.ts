import { registerPermissions } from './permission-tools.js';
import { takesOrders, managementOnly } from '@hotelqr/contracts';
import { catalogue } from './discovery.js';
import { registerStaffWorkflows, workflowGrant } from './staff-workflows.js';
import { creditedOrders } from '../order/order-attribution.js';
import { storeRead } from '../catalog/stores.js';
import { registerConfiguration } from './admin-configuration.js';
import { registerOperations } from './admin-operations.js';
import { registerInsights } from './admin-insights.js';
import { createHash } from 'node:crypto';
import {
  approvalPage,
  approvals,
  invitationPage,
  invitations,
  invitationSummary,
} from './invitations.js';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  AssistedDraftSchema,
  ASSISTED_ORDER_ROLES,
  CASHIER_ROLES,
  CreateStaffShiftSchema,
  CreateStaffInvitationSchema,
  STAFF_ACCESS_GROUPS,
  ProductWorkspaceUpdateSchema,
  TransferOrderTableSchema,
  MergeTablesSchema,
  QrPaperSizeSchema,
  ReceiptPaperSchema,
  CreateDeliveryProofUploadSchema,
  ConfirmDeliveryProofSchema,
  CloseBusinessDaySchema,
  DeliveryExceptionInputSchema,
} from '@hotelqr/contracts';
import { z } from 'zod';
import type { ServiceCallService } from '../service/service.service.js';
import type { McpAccessService } from './access.js';
import type { OrderService } from '../order/order.service.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import { dispatchNative } from './native-context.js';
import type { Group, McpAccess } from './access.js';

const id = z.uuid(),
  empty = z.object({}).strict(),
  outlet = z.object({ outletId: id }).strict(),
  order = outlet.extend({ orderId: id }),
  reason = z.string().trim().min(3).max(500);
const page = outlet.extend({
  limit: z.number().int().min(1).max(50).default(20),
  after: id.optional(),
  search: z.string().trim().max(80).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  status: z.string().max(32).optional(),
});
const period = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    (x) => x.from <= x.to && Date.parse(x.to) - Date.parse(x.from) <= 92 * 86400000,
    'Choose up to 93 days',
  );
const operators = ['manager', 'property_admin'],
  service = [...ASSISTED_ORDER_ROLES],
  prep = ['kitchen', 'bar', ...operators],
  deliver = ['runner', 'waiter', 'manager'],
  all = [...new Set([...service, ...prep, ...deliver])];
export type NativeMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export class ToolContext {
  constructor(
    readonly access: McpAccess,
    readonly db: PrismaClient,
    private server: FastifyInstance,
    readonly receipts: OrderService,
    readonly authority: McpAccessService,
    readonly services: ServiceCallService,
    readonly key: string = '',
    readonly step?: string,
  ) {}
  get property() {
    return this.access.grant.propertyId;
  }
  get actor() {
    return this.access.actor;
  }
  has(roles: readonly string[]) {
    return this.actor.roles.some((r) => r.role === 'group_admin' || roles.includes(r.role));
  }
  async outlet(id: string) {
    if (this.access.grant.outletId && this.access.grant.outletId !== id)
      throw new ForbiddenException();
    const o = await this.db.outlet.findFirst({
      where: { id, propertyId: this.property, status: 'active' },
      select: { id: true, nameI18n: true, property: { select: { allergensEnabled: true } } },
    });
    if (!o) throw new NotFoundException('Outlet unavailable');
    return o;
  }
  private async request(path: string, method: NativeMethod | 'GET' = 'GET', body?: unknown) {
    const url = '/api/v1/' + path;
    const response = await dispatchNative(this.actor, url, method, (nonce) =>
      this.server.inject({
        method,
        url,
        headers: {
          'x-hotelqr-dispatch': nonce,
          'idempotency-key': this.key,
          ...(this.step ? { 'x-step-up-token': this.step } : {}),
        },
        ...(body !== undefined
          ? {
              payload: JSON.stringify(body),
              headers: {
                'content-type': 'application/json',
                'x-hotelqr-dispatch': nonce,
                'idempotency-key': this.key,
                ...(this.step ? { 'x-step-up-token': this.step } : {}),
              },
            }
          : {}),
      }),
    );
    if (response.statusCode >= 400) {
      const parsed = response.json();
      if (parsed?.error?.code === 'STEP_UP_REQUIRED') throw new ForbiddenException(parsed);
      throw new BadRequestException(
        parsed?.error?.message ?? parsed?.message ?? 'HotelQR declined this operation',
      );
    }
    return response;
  }
  async native<T = Record<string, unknown>>(
    path: string,
    method: NativeMethod | 'GET' = 'GET',
    body?: unknown,
  ): Promise<T> {
    const res = await this.request(path, method, body);
    return res.payload ? (res.json() as T) : ({} as T);
  }
  async file(path: string, uri: string) {
    const res = await this.request(path);
    return attachment(
      uri,
      String(res.headers['content-type'] ?? 'application/octet-stream').split(';')[0]!,
      res.rawPayload,
    );
  }
  async orders(input: z.output<typeof page>, only?: string, queue?: 'kitchen' | 'delivery') {
    const { outletId, limit, search, status, after } = input;
    const outletSettings = await this.outlet(outletId);
    const full =
        this.has(service) || !!this.actor.grants?.some((g) => g.tasks.includes('orders.take')),
      kitchen = this.has(prep),
      runner = this.has(deliver);
    const station =
      !this.has(['kitchen', ...operators]) && this.has(['bar'])
        ? { outletMenuItem: { kitchenStation: 'bar' } }
        : undefined;
    const preparation: Prisma.OrderWhereInput = {
      status: { in: ['placed', 'accepted', 'preparing'] },
      AND: [{ OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }] }],
      ...(station ? { items: { some: station } } : {}),
    };
    const delivery: Prisma.OrderWhereInput = {
      OR: [
        { status: 'ready' },
        { status: { in: ['out_for_delivery', 'partial_void'] }, claimedByStaff: this.actor.id },
      ],
    };
    const activeService: Prisma.OrderWhereInput = {
      OR: [
        { status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] } },
        creditedOrders(this.actor.id),
      ],
    };
    const scopes =
      queue === 'kitchen'
        ? [preparation]
        : queue === 'delivery'
          ? [delivery]
          : [
              ...(full ? [activeService] : []),
              ...(kitchen ? [preparation] : []),
              ...(runner ? [delivery] : []),
            ];
    const rows = await this.db.order.findMany({
      where: {
        propertyId: this.property,
        outletId,
        isSynthetic: false,
        placedAt: { gte: input.from, lte: input.to },
        AND: [
          ...(!queue && this.has([...operators, 'front_desk', 'cashier']) ? [] : [{ OR: scopes }]),
          ...(status ? [{ status }] : []),
          ...(after ? [{ id: { gt: after } }] : []),
          ...(only ? [{ id: only }] : []),
          ...(search ? [{ number: { contains: search, mode: 'insensitive' as const } }] : []),
        ],
      },
      orderBy: { id: 'asc' },
      take: limit + 1,
      select: {
        id: true,
        number: true,
        status: true,
        placedAt: true,
        revision: true,
        currency: full,
        totalMinor: full,
        subtotalMinor: full,
        taxMinor: full,
        serviceChargeMinor: full,
        table: { select: { label: true } },
        room: { select: { number: true } },
        items: {
          where: queue === 'kitchen' || !full ? station : undefined,
          select: { id: true, quantity: true, status: true, menuItemSnapshot: true },
        },
      },
    });
    const items = rows.slice(0, limit).map((o) => ({
      ...o,
      items: o.items.map((i) => {
        const snap = i.menuItemSnapshot as Record<string, unknown>;
        return {
          id: i.id,
          quantity: i.quantity,
          status: i.status,
          name: snap?.name ?? snap?.nameI18n ?? null,
          modifiers: snap?.selectedModifiers ?? snap?.modifiers ?? [],
          notes: snap?.notes ?? null,
          ...(outletSettings.property.allergensEnabled
            ? {
                allergenTags: snap?.allergenTags ?? [],
                allergenAcknowledgements: snap?.allergenAcknowledgements ?? [],
              }
            : {}),
        };
      }),
    }));
    return {
      items,
      nextCursor: rows.length > limit ? items.at(-1)?.id : null,
      asOf: new Date().toISOString(),
    };
  }
  async order(outletId: string, orderId: string, queue?: 'kitchen' | 'delivery') {
    const v = (await this.orders({ outletId, limit: 1 }, orderId, queue)).items[0];
    if (!v) throw new NotFoundException('Order unavailable');
    return v;
  }
  async menu(outletId: string) {
    return this.native<{
      items: Record<string, unknown>[];
      tables: { id: string }[];
      rooms: { id: string; roomChargeAvailable: boolean }[];
      currency: string;
      paused: boolean;
      checkoutMethods: string[];
      cardAvailable: boolean;
      bankTransferAvailable: boolean;
    }>('staff/assisted-orders/outlets/' + outletId);
  }
}
export class McpAttachment {
  constructor(
    readonly uri: string,
    readonly mimeType: string,
    readonly blob: string,
  ) {}
}
function attachment(uri: string, mime: string, bytes: Uint8Array) {
  if (bytes.length > 12 * 1024 * 1024)
    throw new BadRequestException('This file exceeds 12 MB. Download it from the staff portal.');
  return new McpAttachment(uri, mime, Buffer.from(bytes).toString('base64'));
}
type Payload = (
  | { path: string; method: NativeMethod; body?: unknown }
  | { acknowledge: { orderId: string; revision: number } }
) & { preview?: unknown };
type Read = (ctx: ToolContext, input: unknown) => Promise<unknown>;
type Prepare = (ctx: ToolContext, input: unknown) => Promise<Payload>;
export type Tool = {
  name: string;
  description: string;
  group: Group;
  roles: readonly string[];
  schema: z.ZodType;
  whole: boolean;
  read?: Read;
  prepare?: Prepare;
};
const registry: Tool[] = [];
function read<S extends z.ZodType>(
  name: string,
  group: Group,
  roles: readonly string[],
  description: string,
  schema: S,
  fn: (c: ToolContext, i: z.output<S>) => Promise<unknown>,
  whole = false,
) {
  registry.push({
    name,
    group,
    roles,
    description,
    schema,
    whole,
    read: (c, i) => fn(c, schema.parse(i)),
  });
}
function write<S extends z.ZodType>(
  name: string,
  group: Group,
  roles: readonly string[],
  description: string,
  schema: S,
  fn: (c: ToolContext, i: z.output<S>) => Promise<Payload>,
  whole = false,
) {
  registry.push({
    name,
    group,
    roles,
    description,
    schema,
    whole,
    prepare: (c, i) => fn(c, schema.parse(i)),
  });
}
write(
  'prepare_staff_invitation',
  'staff_invitations',
  ['group_admin'],
  'Prepare a new staff invitation for owner review in QR Admin. Specify the exact email, role and outlet (null for the entire property, or null with unassigned=true for no access until assigned). Approval with MFA sends the invitation email.',
  CreateStaffInvitationSchema.pick({ name: true, email: true, role: true })
    .extend({ outletId: id.nullable(), unassigned: z.boolean().optional() })
    .strict(),
  async (c, input) => {
    if (input.unassigned && (input.outletId || input.role === 'group_admin'))
      throw new BadRequestException(
        'Use a non-owner role and null outlet for an unassigned invitation.',
      );
    if (input.role === 'group_admin' && input.outletId)
      throw new BadRequestException('Super Admins require entire-property scope.');
    const existing = await c.db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing)
      throw new BadRequestException(
        'This email cannot receive a new invitation. Review Staff Management.',
      );
    const property = await c.db.property.findUniqueOrThrow({
      where: { id: c.property },
      select: { name: true },
    });
    const outlet = input.outletId ? await c.outlet(input.outletId) : null;
    return {
      method: 'POST',
      path: 'admin/staff/invitations?createOnly=true',
      body: {
        name: input.name,
        email: input.email,
        role: input.role,
        outletId: input.unassigned ? 'unassigned' : input.outletId,
        propertyId: c.property,
      },
      preview: {
        name: input.name,
        email: input.email,
        role: STAFF_ACCESS_GROUPS.find((r) => r.role === input.role)!.name,
        property: property.name,
        outlet: input.unassigned
          ? 'Unassigned · no access until assigned'
          : outlet
            ? (outlet.nameI18n as Record<string, string>).en || outlet.id
            : 'Entire property',
      },
    };
  },
  true,
);
const invitationOperations = {
  resend:
    'Prepare a fresh link for a pending staff invitation. A fresh link replaces the current one without changing access.',
  reissue:
    'Prepare a new invitation for an unactivated staff account whose last invitation was revoked. All roles and outlets are preserved.',
  correct:
    'Correct the email on an unaccepted invitation and send a fresh link to newEmail. Invalidates previous links and preserves access.',
  delete:
    'Delete an unaccepted invitation and its unused staff record. Invalidates all links. No email is sent. Cannot delete activated accounts.',
};
for (const operation of Object.keys(
  invitationOperations,
) as (keyof typeof invitationOperations)[]) {
  const targetSchema = z.object({
    staffId: id.optional(),
    email: z.email().toLowerCase().optional(),
  });
  write(
    'prepare_staff_invitation_' + operation,
    'staff_invitations',
    ['group_admin'],
    invitationOperations[operation] +
      ' Specify exactly one current email or staff ID. Requires QR Admin owner approval with MFA.',
    (operation === 'correct'
      ? targetSchema.extend({ newEmail: CreateStaffInvitationSchema.shape.email })
      : targetSchema
    )
      .strict()
      .refine(
        (input) => Boolean(input.email) !== Boolean(input.staffId),
        'Specify exactly one email or staff ID.',
      ),
    async (c, input) => {
      const unavailable = () =>
        new BadRequestException('No eligible invitation for this property.');
      const user = await c.db.user.findFirst({
        where: {
          propertyId: c.property,
          id: input.staffId,
          email: input.email,
          status: 'invited',
          activatedAt: null,
        },
        select: { id: true, email: true, property: { select: { name: true } } },
      });
      if (!user) throw unavailable();
      const [invite] = (await invitations(c, { status: 'all', limit: 1 }, user.id)).items;
      if (
        !invite?.invitedAt ||
        !['awaiting_activation', 'expired', 'revoked'].includes(invite.status) ||
        (operation === 'resend' && invite.status !== 'awaiting_activation') ||
        (operation === 'reissue' && invite.status !== 'revoked')
      )
        throw unavailable();
      const newEmail =
        operation === 'correct' && 'newEmail' in input && typeof input.newEmail === 'string'
          ? input.newEmail
          : undefined;
      if (
        operation === 'correct' &&
        (!newEmail ||
          (await c.db.user.count({ where: { email: { equals: newEmail, mode: 'insensitive' } } })))
      )
        throw new BadRequestException('Choose a different, unused email address.');
      const invitedAt = invite.invitedAt.toISOString();
      const assignments = invite.assignments.map((a) => ({
        role: STAFF_ACCESS_GROUPS.find((g) => g.role === a.role)?.name ?? a.role,
        outlet:
          typeof a.outlet === 'string'
            ? a.outlet
            : ((a.outlet as Record<string, string>).en ?? a.outletId),
      }));
      const intended = assignments.length
        ? null
        : await c.db.auditLog.findFirst({
            where: {
              propertyId: c.property,
              action: 'staff.invitation.issued',
              targetType: 'user',
              targetId: user.id,
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { after: true },
          });
      const proposal = z
        .object({ role: z.string(), outletId: z.literal('unassigned') })
        .safeParse(intended?.after);
      const intendedRole = proposal.success
        ? STAFF_ACCESS_GROUPS.find((g) => g.role === proposal.data.role)?.name
        : null;
      return {
        method: 'POST',
        path: 'admin/staff/' + user.id + '/invitations/' + operation,
        body: {
          propertyId: c.property,
          invitedAt,
          email: user.email,
          ...(newEmail ? { newEmail } : {}),
        },
        preview: {
          operation,
          ...(newEmail ? { newEmail } : {}),
          staffId: user.id,
          invitedAt,
          name: invite.name,
          email: user.email,
          property: user.property?.name,
          role:
            assignments.map((a) => a.role).join(', ') ||
            (intendedRole ? intendedRole + ' (intended)' : 'Unassigned'),
          outlet:
            assignments.map((a) => a.outlet).join(', ') || 'Unassigned · no access until assigned',
          assignments: invite.assignments,
        },
      };
    },
    true,
  );
}
read(
  'list_pending_invitation_approvals',
  'staff_invitations',
  ['group_admin'],
  'List my unexpired staff proposals on this connection with QR Admin approval links. These have not been issued.',
  approvalPage,
  approvals,
  true,
);
read(
  'list_staff_invitations',
  'staff_invitations',
  ['group_admin'],
  'List staff awaiting activation by default. Filter issued invitations by status, date, name, role or email. Accepted email does not prove delivery. Legacy time matches are estimates.',
  invitationPage,
  invitations,
  true,
);
read(
  'get_staff_invitation',
  'staff_invitations',
  ['group_admin'],
  'Check the latest issued invitation, delivery evidence and staff activation for a staff ID.',
  z.object({ staffId: id }).strict(),
  async (c, i) => (await invitations(c, { limit: 1, status: 'all' }, i.staffId)).items[0],
  true,
);
read(
  'explain_my_access',
  'identity',
  [...all, 'accountant'],
  'Explain tool access and compare names visible in your client with this connection’s tools/list.',
  z
    .object({
      tool: z.string().max(80).optional(),
      visibleTools: z.array(z.string().max(80)).max(250).optional(),
    })
    .strict(),
  async (c, i) => {
    const names = grantedNames(c.access);
    const t = registry.find((t) => t.name === i.tool);
    return {
      available: names.length,
      tool: i.tool,
      reason: !i.tool
        ? undefined
        : i.tool === 'get_command_status'
          ? 'allowed'
          : t
            ? accessReason(c.access, t)
            : 'unknown_tool',
      missingInClient: i.visibleTools
        ? names.filter((n) => !i.visibleTools!.includes(n))
        : undefined,
      outsideScope: i.visibleTools?.filter((n) => !names.includes(n)),
    };
  },
);
read(
  'get_my_scope',
  'identity',
  [...all, 'accountant'],
  'Show the current staff scope and discovery revision. Authorised owners also see a limited invitation status summary.',
  empty,
  async (c) => {
    const names = grantedNames(c.access);
    return {
      staff: c.actor.name,
      roles: c.actor.roles,
      propertyId: c.property,
      outletId: c.access.grant.outletId,
      groups: c.access.groups,
      oversight: c.access.oversight,
      directorRights: c.access.directorRights,
      tools: names,
      discovery: {
        count: names.length,
        schemaRevision: catalogue(toolsFor(c.access)).revision,
        lastListedSchemaRevision: await c.authority.listedCatalogue(c.access.grant.id),
        revision: createHash('sha256').update(names.join('\n')).digest('hex').slice(0, 16),
      },
      ...(names.includes('list_staff_invitations')
        ? { invitations: await invitationSummary(c) }
        : {}),
    };
  },
);
read(
  'list_outlets',
  'identity',
  [...all, 'accountant'],
  'List active outlets in this grant.',
  empty,
  async (c) =>
    c.db.outlet.findMany({
      where: { propertyId: c.property, status: 'active', id: c.access.grant.outletId ?? undefined },
      select: { id: true, nameI18n: true },
      orderBy: { id: 'asc' },
    }),
);
read(
  'list_destinations',
  'identity',
  all,
  'Find tables in this outlet and room numbers for this property.',
  outlet,
  async (c, i) => ({
    tables: await c.db.table.findMany({
      where: { outletId: i.outletId },
      select: { id: true, label: true },
    }),
    rooms: await c.db.room.findMany({
      where: { propertyId: c.property },
      select: { id: true, number: true },
    }),
  }),
);
for (const [name, group, roles, queue] of [
  ['list_orders', 'orders', all, undefined],
  ['get_service_board', 'orders', all, undefined],
  ['list_tickets', 'kitchen', prep, 'kitchen'],
  ['list_deliveries', 'delivery', deliver, 'delivery'],
] as const)
  read(name, group, roles, 'Read the scoped order queue with cursor pagination.', page, (c, i) =>
    c.orders(i, undefined, queue),
  );
read('get_order', 'orders', all, 'Read a single visible order.', order, async (c, i) => {
  const row = await c.order(i.outletId, i.orderId);
  if (!c.has(service)) return row;
  const bill = await c.db.order.findFirstOrThrow({
    where: { id: i.orderId, outletId: i.outletId, propertyId: c.property },
    include: billPayments,
  });
  return { ...row, outstandingMinor: dueOnBill(bill) };
});
read(
  'search_menu',
  'ordering',
  service,
  'Find orderable menu items, prices and modifiers.',
  outlet.extend({ search: z.string().max(120), offset: z.number().int().min(0).default(0) }),
  async (c, i) => {
    const menu = await c.menu(i.outletId);
    const matches = menu.items.filter((x) =>
      JSON.stringify([x.name, x.nameI18n, x.sku]).toLowerCase().includes(i.search.toLowerCase()),
    );
    return {
      items: matches.slice(i.offset, i.offset + 50),
      total: matches.length,
      currency: menu.currency,
    };
  },
);
read(
  'get_payment_options',
  'payments',
  service,
  'List eligible payment methods for the selected destination.',
  outlet.extend({ destination: AssistedDraftSchema.shape.destination }),
  async (c, i) => {
    const menu = await c.menu(i.outletId);
    const d = i.destination;
    const room = d.kind === 'room' ? menu.rooms.find((r) => r.id === d.id) : undefined;
    if (
      (d.kind === 'room' && !room) ||
      (d.kind === 'table' && !menu.tables.some((t) => t.id === d.id))
    )
      throw new NotFoundException('Destination unavailable');
    return {
      currency: menu.currency,
      paused: menu.paused,
      methods: menu.paused
        ? []
        : [
            ...menu.checkoutMethods.filter((m) => m !== 'card' && m !== 'room_charge'),
            ...(menu.cardAvailable ? ['card'] : []),
            ...(room?.roomChargeAvailable ? ['room_charge'] : []),
          ],
      providerBankTransferAvailable: menu.bankTransferAvailable,
    };
  },
);
function quoteKey(draft: unknown, totals: unknown) {
  return JSON.stringify([draft, totals], (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
read(
  'quote_order',
  'ordering',
  service,
  'Review the native assisted order totals and receive a five-minute quote.',
  AssistedDraftSchema,
  async (c, i) => {
    const { verification: _, ...totals } = await c.native(
      'staff/assisted-orders/review',
      'POST',
      i,
    );
    return {
      totals,
      quoteId: c.authority.quote(c.access.grant.id, quoteKey(i, totals)),
      expiresIn: 300,
    };
  },
);
write(
  'place_assisted_order',
  'ordering',
  service,
  'Prepare a guest order at the quoted price for staff confirmation.',
  AssistedDraftSchema.extend({ quoteId: z.string().max(2048) }),
  async (c, { quoteId, ...draft }) => {
    const { verification, ...totals } = await c.native(
      'staff/assisted-orders/review',
      'POST',
      draft,
    );
    const requestId = c.authority.verifyQuote(quoteId, c.access.grant.id, quoteKey(draft, totals));
    return {
      path: 'staff/assisted-orders',
      method: 'POST',
      body: {
        ...draft,
        payment:
          draft.payment?.method === 'room_charge'
            ? { method: 'room_charge', verification }
            : draft.payment,
        requestId: draft.payment?.method === 'room_charge' ? draft.payment.checkoutId : requestId,
        expectedTotalMinor: Number(totals.total),
      },
      preview: {
        outlet: draft.outletId,
        destination: draft.destination,
        items: draft.items,
        method: draft.payment?.method,
        totals,
      },
    };
  },
);
for (const [name, group, roles, queue, action] of [
  ['accept_ticket', 'kitchen', ['kitchen', 'manager'], 'kitchen', 'accept'],
  ['mark_order_ready', 'kitchen', ['kitchen', 'manager'], 'kitchen', 'status'],
  ['claim_delivery', 'delivery', deliver, 'delivery', 'claim'],
  ['record_handoff', 'delivery', deliver, 'delivery', 'delivered'],
  ['start_delivery', 'delivery', deliver, 'delivery', 'out'],
] as const)
  write(
    name,
    group,
    roles,
    'Prepare the selected order transition for staff confirmation.',
    order,
    async (c, i) => ({
      path: 'staff/orders/' + i.orderId + '/' + action,
      method: action === 'status' ? 'PATCH' : 'POST',
      body: action === 'status' ? { status: 'ready' } : {},
      preview: await c.order(i.outletId, i.orderId, queue),
    }),
  );
write(
  'update_ticket_item',
  'kitchen',
  ['kitchen', 'bar', 'manager'],
  'Prepare a station item status change.',
  order.extend({ itemId: id, status: z.enum(['accepted', 'preparing', 'ready']) }),
  async (c, i) => {
    const o = await c.order(i.outletId, i.orderId, 'kitchen');
    if (!o.items.some((x) => x.id === i.itemId)) throw new NotFoundException();
    return {
      path: 'staff/orders/' + i.orderId + '/items/' + i.itemId + '/status',
      method: 'PATCH',
      body: { status: i.status },
      preview: o,
    };
  },
);
read(
  'list_service_requests',
  'delivery',
  [...deliver, 'front_desk', 'property_admin'],
  'List open hotel requests and quoted unit charges.',
  outlet,
  async (c, i) =>
    c.db.serviceRequest.findMany({
      where: { propertyId: c.property, outletId: i.outletId, status: { in: ['open', 'claimed'] } },
      select: { id: true, type: true, status: true, locationLabel: true, quantity: true },
      take: 100,
      orderBy: { createdAt: 'asc' },
    }),
);
write(
  'resolve_service_request',
  'delivery',
  [...deliver, 'front_desk'],
  'Claim or complete a hotel request.',
  outlet.extend({ requestId: id, action: z.enum(['claim', 'complete']) }),
  async (c, i) => {
    const record = await c.db.serviceRequest.findFirstOrThrow({
      where: { id: i.requestId, propertyId: c.property, outletId: i.outletId },
      select: { id: true, type: true, status: true, locationLabel: true, quantity: true },
    });
    return {
      method: 'POST',
      path: 'staff/service-requests/' + record.id + '/' + i.action,
      body: {},
      preview: record,
    };
  },
);
read('list_checks', 'reception', service, 'Review open table checks.', outlet, (c, i) =>
  c.native('staff/outlets/' + i.outletId + '/checks'),
);
const transfer = order.extend({ change: TransferOrderTableSchema });
async function transferView(c: ToolContext, i: z.output<typeof transfer>) {
  const table = await c.db.table.findFirstOrThrow({
    where: { id: i.change.tableId, outletId: i.outletId },
    select: { id: true, label: true },
  });
  return { order: await c.order(i.outletId, i.orderId), table, reason: i.change.reason };
}
read(
  'preview_table_change',
  'reception',
  service,
  'Preview a table transfer.',
  transfer,
  transferView,
);
write(
  'apply_table_change',
  'reception',
  service,
  'Prepare a table transfer.',
  transfer,
  async (c, i) => ({
    method: 'POST',
    path: 'staff/orders/' + i.orderId + '/table-transfer',
    body: i.change,
    preview: await transferView(c, i),
  }),
);
read(
  'get_folio',
  'reception',
  ['front_desk', ...operators],
  'Review the room folio through reception.',
  z.object({ stayId: id }),
  (c, i) => c.native('staff/reception/stays/' + i.stayId),
  true,
);
write(
  'submit_handover',
  'reception',
  operators,
  'Prepare a handover assignment for the next runner.',
  order.extend({ runnerId: id, revision: z.number().int().positive(), reason }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/outlets/' + i.outletId + '/handover/' + i.orderId + '/assign',
    body: { runnerId: i.runnerId, revision: i.revision, reason: i.reason },
    preview: await c.order(i.outletId, i.orderId),
  }),
);
read(
  'prepare_collection',
  'payments',
  CASHIER_ROLES,
  'List outstanding manual transfers and terminal payments.',
  outlet.extend({ number: z.string().max(80).optional() }),
  (c, i) =>
    c.native(
      'staff/outlets/' +
        i.outletId +
        '/manual-payments?number=' +
        encodeURIComponent(i.number ?? ''),
    ),
);
write(
  'confirm_collection',
  'payments',
  CASHIER_ROLES,
  'Confirm only after verifying the bank credit or approved terminal receipt.',
  order.extend({
    amountMinor: z.number().int().positive(),
    reference: z.string().trim().min(4).max(80),
  }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/outlets/' + i.outletId + '/manual-payments/' + i.orderId + '/confirm',
    body: { amountMinor: i.amountMinor, reference: i.reference },
    preview: await c.order(i.outletId, i.orderId),
  }),
);
write(
  'request_correction',
  'payments',
  operators,
  'Prepare a native financial correction for the approval queue.',
  order.extend({
    action: z.enum(['refund', 'void', 'comp']),
    amountMinor: z.number().int().positive(),
    reason,
  }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/orders/' + i.orderId + '/manager-action',
    body: { action: i.action, amountMinor: i.amountMinor, reason: i.reason },
    preview: await c.order(i.outletId, i.orderId),
  }),
);
const priceChange = z.object({ changes: ProductWorkspaceUpdateSchema });
function pricing(c: ToolContext, i: z.output<typeof priceChange>) {
  if (
    i.changes.propertyId !== c.property ||
    i.changes.products.some(
      (p) =>
        p.assignedOutletIds ||
        p.basePriceMinor !== undefined ||
        !p.outlets?.length ||
        p.outlets.some(
          (o) =>
            o.priceMode === undefined ||
            Object.keys(o).some(
              (k) => !['outletId', 'priceMode', 'priceMinor', 'expectedRevision'].includes(k),
            ),
        ),
    )
  )
    throw new BadRequestException('Supply only outlet price changes');
  return i.changes;
}
read(
  'preview_outlet_prices',
  'catalogue',
  ['property_admin'],
  'Review proposed outlet prices and expected versions.',
  priceChange,
  async (c, i) => pricing(c, i),
  true,
);
write(
  'publish_outlet_prices',
  'catalogue',
  ['property_admin'],
  'Prepare the reviewed outlet prices for publishing.',
  priceChange,
  async (c, i) => ({ method: 'PUT', path: 'admin/product-workspace', body: pricing(c, i) }),
  true,
);
read(
  'get_product',
  'catalogue',
  operators,
  'Read product details and price at this outlet.',
  outlet.extend({ outletMenuItemId: id }),
  async (c, i) =>
    c.db.outletMenuItem.findFirstOrThrow({
      where: { id: i.outletMenuItemId, outletId: i.outletId },
      select: {
        id: true,
        menuItemId: true,
        currency: true,
        priceMinor: true,
        isAvailable: true,
        revision: true,
        menuItem: { select: { sku: true, baseNameI18n: true, imageUrl: true } },
      },
    }),
);
const purchaseRoles = ['property_admin', 'group_admin'] as const;
read(
  'inventory_control_report',
  'catalogue',
  purchaseRoles,
  'Read current inventory risks, readiness, demand, transfers or purchasing advice. Suggestions do not authorize transactions.',
  z
    .object({
      report: z.enum([
        'Briefing',
        'Product readiness',
        'Stock cover',
        'Expiry centre',
        'Transfer first',
        'Purchase planner',
        'ABC analysis',
        'Delivery performance',
        'Outlet readiness',
        'Loss register',
        'Department issues',
        'Stock loans',
        'Bottle targets',
        'Activation gaps',
        'Price watch',
        'Stockout risk',
        'Budget position',
        'Escalated actions',
      ]),
      offset: z.number().int().min(0).default(0),
    })
    .strict(),
  async (c, i) => {
    const report = await storeRead(c.db, c.property, c.actor, false);
    const rows = report.rows.filter((r) => r.section === i.report);
    return { total: rows.length, asOf: report.today, rows: rows.slice(i.offset, i.offset + 50) };
  },
  true,
);
read(
  'pending_purchase_orders',
  'catalogue',
  purchaseRoles,
  'List purchase orders awaiting independent approval for this property.',
  empty,
  async (c) => {
    return c.db
      .$queryRaw`select id,number::text as reference,revision,source,data->>'supplier' as supplier,data->>'total' as total,data->>'lines' as lines from store_documents where property_id=${c.property} and state='Requested' and kind='Order' and author<>${c.actor.id} order by created limit 50`;
  },
  true,
);
write(
  'review_purchase_order',
  'catalogue',
  purchaseRoles,
  'Prepare an independent approval or rejection. Review the supplier, quantities and total before confirming with staff authentication.',
  z
    .object({
      document: id,
      revision: z.number().int().positive(),
      requestId: id,
      decision: z.enum(['Approve', 'Reject']),
      reason,
    })
    .strict(),
  async (c, i) => {
    const [order] = await c.db.$queryRaw<
      { supplier: string; lines: string; total: string; reference: string }[]
    >`select s.name supplier,d.data->>'lines' as lines,d.data->>'total' as total,d.number::text as reference from store_documents d join suppliers s on s.id=d.data->>'supplier' and s."propertyId"=d.property_id where d.property_id=${c.property} and d.id=${i.document} and d.revision=${i.revision} and d.kind='Order' and d.state='Requested' and d.author<>${c.actor.id}`;
    if (!order)
      throw new NotFoundException('Purchase order is no longer available for independent review');
    return {
      path: 'staff/sku/' + c.property + '/stores',
      method: 'POST',
      body: {
        request: i.requestId,
        id: i.document,
        revision: i.revision,
        action: i.decision,
        values: i.decision === 'Reject' ? { reason: i.reason } : {},
      },
      preview: { ...order, decision: i.decision, reason: i.reason },
    };
  },
  true,
);
read(
  'inventory_review_queue',
  'catalogue',
  purchaseRoles,
  'List stock transfer requests, losses and replenishment shipments needing independent approval.',
  empty,
  async (c) => {
    return c.db
      .$queryRaw`select id,number::text as reference,revision,kind,source,destination,item,data->>'qty' as units,data->>'lines' as lines,data->>'note' as note from store_documents where property_id=${c.property} and state='Requested' and kind in ('Transfer','Loss','Shipment') and author<>${c.actor.id} order by created limit 50`;
  },
  true,
);
write(
  'review_inventory_request',
  'catalogue',
  purchaseRoles,
  'Prepare an independent approval or rejection. Review the stock, location and quantity before staff confirmation.',
  z
    .object({
      document: id,
      revision: z.number().int().positive(),
      requestId: id,
      decision: z.enum(['Approve', 'Reject']),
      reason,
    })
    .strict(),
  async (c, i) => {
    const [order] = await c.db.$queryRaw<
      {
        kind: string;
        lines: string | null;
        reference: string;
        source: string;
        destination: string | null;
        units: string | null;
        sku: string | null;
      }[]
    >`select d.kind,d.source,d.destination,i.sku,d.data->>'qty' units,d.data->>'note' note,d.data->>'lines' as lines,d.number::text as reference from store_documents d left join menu_items i on i.id=d.item and i."propertyId"=d.property_id where d.property_id=${c.property} and d.id=${i.document} and d.revision=${i.revision} and d.kind in ('Transfer','Loss','Shipment') and d.state='Requested' and d.author<>${c.actor.id}`;
    if (!order)
      throw new NotFoundException(
        'Inventory request is no longer available for independent review',
      );
    return {
      path: 'staff/sku/' + c.property + '/stores',
      method: 'POST',
      body: {
        request: i.requestId,
        id: i.document,
        revision: i.revision,
        action: i.decision,
        values: i.decision === 'Reject' ? { reason: i.reason } : {},
      },
      preview: { ...order, decision: i.decision, reason: i.reason },
    };
  },
  true,
);
read(
  'list_stock',
  'catalogue',
  operators,
  'Read outlet stock balances and reservations.',
  outlet,
  async (c, i) =>
    c.db.stockBalance.findMany({
      where: {
        propertyId: c.property,
        locationKey: { in: [i.outletId, 'shared'] },
        menuItem: { outletMenuItems: { some: { outletId: i.outletId } } },
      },
      take: 100,
      orderBy: { id: 'asc' },
    }),
);
write(
  'set_availability',
  'catalogue',
  ['kitchen', 'bar', 'manager'],
  'Prepare to mark an item unavailable or clear its temporary restriction.',
  outlet.extend({ outletMenuItemId: id, available: z.boolean(), reason }),
  async (c, i) => {
    const row = await c.db.outletMenuItem.findFirstOrThrow({
      where: { outletId: i.outletId, id: i.outletMenuItemId },
      select: { id: true, revision: true, kitchenStation: true },
    });
    if (
      !workflowGrant(c.access, 'set_availability') &&
      !c.has(['kitchen', 'manager']) &&
      row.kitchenStation !== 'bar'
    )
      throw new ForbiddenException();
    return {
      method: i.available ? 'DELETE' : 'POST',
      path: 'staff/outlet-menu/' + row.id + '/86',
      body: i.available ? undefined : { reason: i.reason },
      preview: row,
    };
  },
);
read(
  'list_shifts',
  'management',
  operators,
  'Read the property roster in a bounded date range.',
  period,
  (c, i) => c.native('staff/property/' + c.property + '/shifts?' + new URLSearchParams(i)),
  true,
);
read(
  'get_shift_report',
  'management',
  operators,
  'Read the shift report for this outlet.',
  outlet.extend({ date: z.iso.date() }),
  (c, i) => c.native('staff/outlet/' + i.outletId + '/shift-report?date=' + i.date),
);
write(
  'propose_shift_change',
  'management',
  operators,
  'Prepare a scheduled shift for the manager to confirm.',
  z.object({ shift: CreateStaffShiftSchema }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/property/' + c.property + '/shifts',
    body: i.shift,
  }),
  true,
);
read(
  'list_manager_actions',
  'management',
  operators,
  'List pending correction requests at this outlet.',
  outlet,
  async (c, i) =>
    c.db.managerActionRequest.findMany({
      where: { propertyId: c.property, order: { outletId: i.outletId }, status: 'pending' },
      select: {
        id: true,
        orderId: true,
        action: true,
        amountMinor: true,
        reason: true,
        status: true,
      },
      take: 100,
    }),
);
write(
  'decide_manager_action',
  'management',
  ['property_admin'],
  'Prepare an independent approval or rejection.',
  outlet.extend({ actionId: id, decision: z.enum(['approve', 'reject']), reason }),
  async (c, i) => {
    const action = await c.db.managerActionRequest.findFirstOrThrow({
      where: { id: i.actionId, propertyId: c.property, order: { outletId: i.outletId } },
      select: {
        id: true,
        requestedBy: true,
        action: true,
        reason: true,
        amountMinor: true,
        status: true,
      },
    });
    if (action.requestedBy === c.actor.id)
      throw new ForbiddenException('Independent approval required');
    return {
      method: 'POST',
      path: 'staff/manager-actions/' + i.actionId + '/' + i.decision,
      body: { reason: i.reason },
      preview: action,
    };
  },
);
read(
  'get_finance_summary',
  'finance',
  ['accountant', ...operators],
  'Read an outlet financial summary for the period.',
  outlet.extend({ period }),
  (c, i) =>
    c.native(
      'admin/finance/report?' +
        new URLSearchParams({ ...i.period, propertyId: c.property, outletId: i.outletId }),
    ),
);
write(
  'submit_expense',
  'finance',
  ['accountant', ...operators],
  'Submit an existing outlet expense for approval.',
  outlet.extend({ expenseId: id }),
  async (c, i) => {
    const e = await c.db.expense.findFirstOrThrow({
      where: { id: i.expenseId, propertyId: c.property, outletId: i.outletId },
      select: { id: true, status: true, currency: true, amountMinor: true },
    });
    return {
      method: 'POST',
      path: 'admin/finance/expenses/' + e.id + '/submit',
      body: {},
      preview: e,
    };
  },
);
read(
  'prepare_closeout',
  'finance',
  ['accountant', 'front_desk', ...operators],
  'Preview the business day closeout.',
  outlet.extend({ businessDayId: id }),
  async (c, i) => {
    const d = await c.db.businessDay.findFirstOrThrow({
      where: { id: i.businessDayId, outletId: i.outletId, propertyId: c.property },
      select: { id: true },
    });
    return c.native('admin/finance/business-days/' + d.id + '/close-preview');
  },
);
read(
  'list_my_reports',
  'reports',
  all,
  'List reports shared with this account.',
  z.object({ cursor: id.optional(), limit: z.number().int().min(1).max(50).default(20) }),
  async (c, i) => {
    const q = new URLSearchParams({ propertyId: c.property, limit: String(i.limit) });
    if (i.cursor) q.set('cursor', i.cursor);
    const o = c.access.grant.outletId;
    if (o) q.set('outletId', o);
    const result = await c.native<{ items: { outletIds: string[] }[]; nextCursor: string | null }>(
      (c.has([]) ? 'reports/runs?' : 'reports/my?') + q,
    );
    return {
      ...result,
      items: result.items.filter((r) => !o || (r.outletIds.length === 1 && r.outletIds[0] === o)),
    };
  },
);
const report = z.object({
  runId: id,
  format: z.enum(['pdf', 'xlsx', 'csv']),
  dataset: z
    .string()
    .regex(/^[a-z_]{1,60}$/)
    .optional(),
});
read(
  'get_report_download',
  'reports',
  all,
  'Download an authorized report artifact.',
  report,
  async (c, i) => {
    const run = await c.db.reportRun.findFirstOrThrow({
      where: { id: i.runId, propertyId: c.property },
      select: { id: true, outletIds: true },
    });
    if (
      c.access.grant.outletId &&
      (run.outletIds.length !== 1 || run.outletIds[0] !== c.access.grant.outletId)
    )
      throw new ForbiddenException();
    return c.file(
      'reports/runs/' +
        i.runId +
        '/download/' +
        i.format +
        (i.dataset ? '?dataset=' + i.dataset : ''),
      'hotelqr://reports/' + i.runId + '/' + i.format,
    );
  },
);
read(
  'get_receipt_pdf',
  'printing',
  service,
  'Download the issued order receipt with the hotel’s selected print design.',
  order.extend({ paper: ReceiptPaperSchema.optional() }),
  async (c, i) => {
    await c.order(i.outletId, i.orderId);
    const f = await c.receipts.getStaffReceiptPdf(i.orderId, i.outletId, c.actor, i.paper);
    return attachment('hotelqr://receipts/' + i.orderId, 'application/pdf', f.bytes);
  },
);
read(
  'list_qr_cards',
  'printing',
  ['property_admin'],
  'List active printable cards at an outlet.',
  outlet,
  async (c, i) =>
    c.db.qrToken.findMany({
      where: { outletId: i.outletId, status: 'active', revokedAt: null },
      select: {
        id: true,
        placement: true,
        table: { select: { label: true } },
        room: { select: { number: true } },
      },
      orderBy: { issuedAt: 'asc' },
    }),
);
read(
  'get_qr_cards',
  'printing',
  ['property_admin'],
  'Download cards with the active QR design.',
  outlet.extend({
    tokenIds: z.array(id).min(1).max(5),
    format: z.enum(['pdf', 'jpeg', 'png']).default('pdf'),
    paperSize: QrPaperSizeSchema.default('a4'),
  }),
  async (c, i) =>
    c.file(
      'admin/qr/export?' +
        new URLSearchParams({
          outletId: i.outletId,
          tokenIds: i.tokenIds.join(','),
          format: i.format,
          paperSize: i.paperSize,
        }),
      'hotelqr://outlets/' + i.outletId + '/cards/' + i.format,
    ),
);
read(
  'get_handover',
  'reception',
  operators,
  'Review unresolved orders, runners and payments at handover.',
  outlet,
  (c, i) => c.native('staff/outlets/' + i.outletId + '/handover'),
);
read('list_table_merges', 'reception', operators, 'See current joined tables.', outlet, (c, i) =>
  c.native('admin/table-merges?outletId=' + i.outletId),
);
write(
  'merge_tables',
  'reception',
  ['property_admin'],
  'Join selected tables in one outlet.',
  MergeTablesSchema,
  async (c, i) => {
    const tables = await c.db.table.findMany({
      where: { outletId: i.outletId, id: { in: i.tableIds } },
      select: { id: true, label: true },
      orderBy: { id: 'asc' },
    });
    if (tables.length !== i.tableIds.length) throw new NotFoundException();
    return {
      method: 'POST',
      path: 'admin/table-merges',
      body: i,
      preview: { label: i.label, tables },
    };
  },
);
write(
  'split_tables',
  'reception',
  ['property_admin'],
  'Separate a joined table group.',
  outlet.extend({ mergeId: id, reason }),
  async (c, i) => ({
    method: 'POST',
    path: 'admin/table-merges/' + i.mergeId + '/split',
    body: { reason: i.reason },
    preview: await c.db.tableMerge.findFirstOrThrow({
      where: { id: i.mergeId, outletId: i.outletId, status: 'active' },
      select: { id: true, label: true },
    }),
  }),
);
read(
  'list_staff_directory',
  'management',
  operators,
  'Read staff available for property shifts.',
  empty,
  (c) => c.native('staff/property/' + c.property + '/staff-directory'),
  true,
);
read(
  'list_alerts',
  'orders',
  all,
  'Review operational alerts and your acknowledgement for each order revision.',
  page,
  async (c, i) => {
    const queue = await c.orders(i);
    const records = queue.items.filter((o) =>
      ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'].includes(o.status),
    );
    const acks = await c.db.auditLog.findMany({
      where: {
        propertyId: c.property,
        actorId: c.actor.id,
        action: 'mcp.order_alert.ack',
        targetId: { in: records.map((o) => o.id) },
      },
      select: { targetId: true, after: true },
      orderBy: { createdAt: 'desc' },
      distinct: ['targetId'],
    });
    return {
      ...queue,
      items: records.map((o) => ({
        orderId: o.id,
        number: o.number,
        status: o.status,
        revision: o.revision,
        placedAt: o.placedAt,
        acknowledged: acks.some(
          (a) => a.targetId === o.id && (a.after as { revision?: number })?.revision === o.revision,
        ),
      })),
    };
  },
);
write(
  'acknowledge_order_alert',
  'orders',
  all,
  'Acknowledge this order revision for your own staff account.',
  order,
  async (c, i) => {
    const o = await c.order(i.outletId, i.orderId);
    return {
      acknowledge: { orderId: o.id, revision: o.revision },
      preview: { orderId: o.id, number: o.number, status: o.status, revision: o.revision },
    };
  },
);
read(
  'list_report_notifications',
  'reports',
  all,
  'Read report alerts shared with this account.',
  empty,
  (c) => c.native('reports/inbox'),
  true,
);
write(
  'acknowledge_alert',
  'reports',
  all,
  'Acknowledge a report alert on your account.',
  z.object({ alertId: id }),
  async (_c, i) => ({ method: 'POST', path: 'reports/inbox/' + i.alertId + '/read', body: {} }),
  true,
);
read(
  'get_print_status',
  'printing',
  ['kitchen', ...operators],
  'Inspect the kitchen print status for a visible order.',
  order,
  async (c, i) => {
    await c.order(i.outletId, i.orderId);
    return c.db.printJob.findFirst({
      where: { orderId: i.orderId, outletId: i.outletId },
      select: { id: true, status: true, attempts: true, printedAt: true },
    });
  },
);
write(
  'request_print',
  'printing',
  ['kitchen', ...operators],
  'Prepare a kitchen ticket retry on the configured printer.',
  order,
  async (c, i) => ({
    method: 'POST',
    path: 'staff/orders/' + i.orderId + '/print/retry',
    body: {},
    preview: await c.order(i.outletId, i.orderId),
  }),
);
read(
  'get_service_rates',
  'delivery',
  [...service, ...deliver],
  'Check current service rates, currency and availability before quoting a guest.',
  outlet,
  (c, i) => c.services.catalogue(c.property, i.outletId),
);
read(
  'list_folios',
  'reception',
  ['front_desk', ...operators],
  'Find room stays available for folio review.',
  empty,
  (c) => c.native('staff/reception/rooms'),
  true,
);
write(
  'record_delivery_exception',
  'delivery',
  ['runner', ...operators],
  'Record a missing or substituted delivery item.',
  order.extend({ exception: DeliveryExceptionInputSchema }),
  async (c, i) => {
    const o = await c.order(i.outletId, i.orderId, 'delivery');
    if (!o.items.some((x) => x.id === i.exception.itemId)) throw new NotFoundException();
    return {
      method: 'POST',
      path: 'staff/orders/' + i.orderId + '/delivery-exception',
      body: i.exception,
      preview: o,
    };
  },
);
read(
  'list_business_days',
  'finance',
  ['accountant', 'waiter', 'front_desk', ...operators],
  'List business days for the selected outlet.',
  outlet,
  (c, i) =>
    c.native('admin/finance/business-days?propertyId=' + c.property + '&outletId=' + i.outletId),
);
write(
  'close_business_day',
  'finance',
  ['accountant', ...operators],
  'Confirm counted cash and submit the business-day close.',
  outlet.extend({ businessDayId: id, close: CloseBusinessDaySchema }),
  async (c, i) => {
    await c.db.businessDay.findFirstOrThrow({
      where: { id: i.businessDayId, outletId: i.outletId, propertyId: c.property },
    });
    return {
      method: 'POST',
      path: 'admin/finance/business-days/' + i.businessDayId + '/close',
      body: i.close,
      preview: await c.native('admin/finance/business-days/' + i.businessDayId + '/close-preview'),
    };
  },
);
const checkPart = z.discriminatedUnion('method', [
  z.object({ method: z.enum(['card', 'bank_transfer']), email: z.email().max(254) }),
  z.object({ method: z.literal('room'), roomId: id, guestName: z.string().trim().min(2).max(200) }),
]);
const share = order.extend({
  checkId: id,
  amountMinor: z.number().int().positive().max(100000000),
  payment: checkPart,
});
async function checkShare(c: ToolContext, i: z.output<typeof share>) {
  const checks = await c.native<
    { id: string; rounds: { id: string; number: string; dueMinor: number }[] }[]
  >('staff/outlets/' + i.outletId + '/checks');
  const round = checks.find((x) => x.id === i.checkId)?.rounds.find((r) => r.id === i.orderId);
  if (!round || i.amountMinor > round.dueMinor)
    throw new BadRequestException(
      'Choose an open round and an amount within its outstanding balance',
    );
  return {
    number: round.number,
    outstandingMinor: round.dueMinor,
    amountMinor: i.amountMinor,
    remainingMinor: round.dueMinor - i.amountMinor,
    method: i.payment.method,
  };
}
read(
  'preview_check_split',
  'payments',
  CASHIER_ROLES,
  'Review a payment share against an open round.',
  share,
  checkShare,
);
write(
  'apply_check_split',
  'payments',
  CASHIER_ROLES,
  'Apply the payment share through the native cashier.',
  share,
  async (c, i) => ({
    method: 'POST',
    path: 'staff/outlets/' + i.outletId + '/checks/' + i.checkId + '/rounds/' + i.orderId + '/pay',
    body: { ...i.payment, amountMinor: i.amountMinor, requestId: c.key },
    preview: await checkShare(c, i),
  }),
);
read(
  'get_assisted_payment_status',
  'payments',
  service,
  'Check an order taken by your staff account.',
  order,
  async (c, i) => {
    await c.order(i.outletId, i.orderId);
    return c.native('staff/assisted-orders/' + i.orderId + '/payment-status');
  },
);
write(
  'start_card_checkout',
  'payments',
  service,
  'Generate a hosted payment link for your assisted order.',
  order.extend({ email: z.email().max(254) }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/assisted-orders/' + i.orderId + '/card-checkout',
    body: { email: i.email },
    preview: await c.order(i.outletId, i.orderId),
  }),
);
write(
  'prepare_delivery_proof',
  'delivery',
  ['runner', ...operators],
  'Request a short-lived native proof upload for a visible delivery.',
  order.extend({ file: CreateDeliveryProofUploadSchema }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/orders/' + i.orderId + '/delivery-proof/upload',
    body: i.file,
    preview: await c.order(i.outletId, i.orderId, 'delivery'),
  }),
);
write(
  'confirm_delivery_proof',
  'delivery',
  ['runner', ...operators],
  'Attach the uploaded proof to this delivery.',
  order.extend({ proof: ConfirmDeliveryProofSchema }),
  async (c, i) => ({
    method: 'POST',
    path: 'staff/orders/' + i.orderId + '/delivery-proof/confirm',
    body: i.proof,
    preview: await c.order(i.outletId, i.orderId, 'delivery'),
  }),
);
read(
  'list_delivery_failures',
  'management',
  ['group_admin'],
  'List recent failed notification deliveries for an outlet.',
  outlet,
  async (c, i) =>
    c.db.notificationDelivery.findMany({
      where: { propertyId: c.property, outletId: i.outletId, status: 'failed' },
      select: { id: true, event: true, channel: true, status: true, createdAt: true },
      take: 50,
      orderBy: { createdAt: 'desc' },
    }),
);

read(
  'get_hotel_information',
  'identity',
  [...all, 'accountant'],
  'Read the public hotel identity and contact information for this connection.',
  empty,
  (c) => c.native('staff/hotel-information/' + c.property),
);
read(
  'get_folio_pdf',
  'reception',
  ['front_desk', ...operators],
  'Download the A4 guest folio for an eligible stay. Requires property-wide consent.',
  z.object({ stayId: id }).strict(),
  (c, i) =>
    c.file(
      'staff/reception/stays/' + i.stayId + '/folio.pdf',
      'hotelqr://folios/' + i.stayId + '.pdf',
    ),
  true,
);
write(
  'mark_incoming_order_seen',
  'orders',
  service,
  'Mark a waiting guest QR arrival seen for yourself. This does not accept or change the order.',
  order,
  async (c, i) => {
    const row = await c.order(i.outletId, i.orderId);
    const arrivals = await c.native<{ id: string; seen: boolean; outletId: string }[]>(
      'staff/mobile/inbox/incoming/' + c.property + '?outletId=' + i.outletId,
    );
    if (!arrivals.some((a) => a.id === row.id && !a.seen && a.outletId === i.outletId))
      throw new BadRequestException('No unseen arrival here.');
    return {
      path: 'staff/mobile/inbox/incoming/' + c.property + '/' + row.id + '/seen',
      method: 'POST',
      body: {},
      preview: {
        outletId: i.outletId,
        orderId: row.id,
        number: row.number,
        revision: row.revision,
      },
    };
  },
);
read(
  'get_order_document',
  'printing',
  service,
  'Download a guest check, sales receipt, digital receipt, refund receipt or VAT document when available for an authorized order. This does not submit a tax invoice.',
  order.extend({
    document: z.enum(['check', 'sales', 'digital', 'refund', 'vat']),
    paper: ReceiptPaperSchema.optional(),
    reprint: z.boolean().default(false),
  }),
  async (c, i) => {
    await c.order(i.outletId, i.orderId);
    const result = await c.receipts.getStaffOrderPrint(
      i.orderId,
      i.outletId,
      c.actor,
      i.document,
      i.paper,
      i.reprint,
    );
    return attachment(
      'hotelqr://documents/' + i.orderId + '/' + i.document + '.pdf',
      'application/pdf',
      result.bytes,
    );
  },
);
for (const kind of ['kot', 'bot'] as const) {
  read(
    kind === 'kot' ? 'get_kitchen_ticket' : 'get_bar_ticket',
    'printing',
    [kind === 'kot' ? 'kitchen' : 'bar', ...operators],
    'Download the ' +
      (kind === 'kot' ? 'kitchen' : 'bar') +
      ' preparation ticket for an eligible order at your station.',
    order,
    async (c, i) => {
      await c.order(i.outletId, i.orderId, 'kitchen');
      const result = await c.receipts.getStaffOrderPrint(i.orderId, i.outletId, c.actor, kind);
      return attachment(
        'hotelqr://tickets/' + i.orderId + '/' + kind + '.pdf',
        'application/pdf',
        result.bytes,
      );
    },
  );
}
read(
  'list_my_orders',
  'orders',
  service,
  'Find orders credited to you at this outlet, including reassignments. Defaults to today in hotel time. Choose all or a calendar date, with an optional order, room or table search.',
  outlet.extend({
    day: z.union([z.literal('today'), z.literal('all'), z.iso.date()]).default('today'),
    q: z.string().trim().max(80).optional(),
    page: z.number().int().min(1).max(10000000).default(1),
  }),
  async (c, i) => {
    const params = new URLSearchParams({
      outletId: i.outletId,
      day: i.day,
      q: i.q ?? '',
      page: String(i.page),
    });
    const { today, timeZone, total, pageSize, orders } = await c.native(
      'staff/assisted-orders/history/' + c.property + '?' + params,
    );
    return { today, timeZone, total, pageSize, orders };
  },
);
read(
  'get_my_activity',
  'orders',
  all,
  'My personal orders or service activity at one outlet. Use hotel calendar periods, Sunday to Saturday weeks, and an optional date up to today.',
  outlet.extend({
    period: z.enum(['day', 'week', 'month', 'year']).default('day'),
    anchor: z.iso.date().optional(),
  }),
  (c, i) =>
    c.native(
      'staff/assisted-orders/stats/' +
        c.property +
        '?' +
        new URLSearchParams({
          outletId: i.outletId,
          period: i.period,
          ...(i.anchor && { anchor: i.anchor }),
        }),
    ),
);
read(
  'list_incoming_orders',
  'orders',
  service,
  'Review outstanding guest QR orders at one outlet with table, room, items and your seen state. Use unseenOnly to omit acknowledged arrivals.',
  outlet.extend({
    unseenOnly: z.boolean().default(false),
    page: z.number().int().min(1).max(1000000).default(1),
  }),
  async (c, i) => {
    const data = await c.native<{ outletId: string; seen: boolean }[]>(
      'staff/mobile/inbox/incoming/' + c.property + '?outletId=' + i.outletId,
    );
    const rows = data.filter((row) => row.outletId === i.outletId && (!i.unseenOnly || !row.seen));
    return {
      total: rows.length,
      page: i.page,
      pageSize: 25,
      orders: rows.slice((i.page - 1) * 25, i.page * 25),
    };
  },
);
for (const mode of ['mine', 'outlet'] as const) {
  const personal = mode === 'mine';
  read(
    personal ? 'get_my_daily_summary' : 'get_outlet_daily_summary',
    personal ? 'orders' : 'finance',
    personal ? service : ['accountant', ...operators],
    (personal ? 'Your personal' : 'Outlet-wide') +
      ' daily sales, quantities and payment totals for one local calendar day. Defaults to today. This does not close the till.',
    outlet.extend({ day: z.iso.date().optional() }),
    async (c, i) => {
      const params = new URLSearchParams({
        site: i.outletId,
        mode,
        ...(i.day && { start: i.day }),
      });
      const { scope, zone, from, to, currency, totals, items } = await c.native(
        'staff/pos-summary?' + params,
      );
      return { scope, zone, from, to, currency, totals, items };
    },
  );
}

// Property endpoints without an explicit outlet argument may only run when
// every assignment in the native actor is confined to the consented outlet.
const nativeScope = new Set([
  'get_my_access',
  'list_service_dispatch',
  'prepare_service_dispatch',
  'list_my_shifts',
  'prepare_shift_request',
  'list_shift_handovers',
  'prepare_shift_handover',
  'list_staff_approvals',
  'list_staff_notifications',
  'prepare_read_notifications',
  'list_stock_requests',
  'prepare_stock_request',
  'get_team',
  'export_team',
  'get_staff_shifts',
  'get_staff_shift_details',
  'manage_staff_shift',
  'get_stores',
  'prepare_store_operation',
  'get_executive_orders',
  'prepare_executive_decision',
  'get_oversight_report',
  'get_director_dashboard',
  'get_director_trade',
  'get_director_distributions',
  'get_director_executive',
  'review_director_exception',
  'prepare_director_analysis',
  'list_split_tickets',
  'prepare_split_ticket',
  'get_duty_stock',
  'record_stock_count',
  'adjust_stock',
  'get_live_service',
]);
const directorRequirements: Record<string, string[]> = {
  get_director_trade: ['finance', 'inventory'],
  get_director_distributions: ['finance'],
  get_director_executive: ['register'],
  get_executive_orders: ['register'],
  prepare_executive_decision: ['approve'],
  review_director_exception: ['review', 'exceptions'],
  prepare_director_analysis: ['ai'],
};
const specialists = ['director', 'stock_keeper'];
function accessReason(a: McpAccess, t: Tool) {
  if (!a.groups.includes(t.group)) return 'group_not_granted';
  if (
    [
      'inventory_control_report',
      'review_purchase_order',
      'pending_purchase_orders',
      'inventory_review_queue',
      'review_inventory_request',
    ].includes(t.name) &&
    !a.actor.roles.some(
      (r) =>
        !r.outletId &&
        (!r.propertyId || r.propertyId === a.grant.propertyId) &&
        purchaseRoles.some((role) => role === r.role),
    )
  )
    return 'role_required';
  if (t.whole && a.grant.outletId) return 'property_grant_required';
  const { actor, grant } = a;
  const owner = actor.roles.some((r) => r.role === 'group_admin' && !r.outletId);
  if (a.client?.blockedTools?.includes(t.name)) return 'tool_blocked';
  if (
    actor.roles.some((r) => r.role === 'director') &&
    (!actor.roles.every((r) => r.role === 'director') ||
      (!t.roles.includes('director') &&
        !['get_my_scope', 'explain_my_access', 'list_outlets'].includes(t.name)))
  )
    return 'director_scope';
  if (
    grant.outletId &&
    (nativeScope.has(t.name) || t.name.includes('breakfast')) &&
    actor.roles.some((r) => r.outletId !== grant.outletId)
  )
    return 'property_grant_required';
  if (
    ['place_assisted_order', 'quote_order'].includes(t.name) &&
    !owner &&
    !takesOrders(actor, grant.propertyId, grant.outletId ?? undefined)
  )
    return 'order_taker_required';
  if (['list_my_reports', 'get_report_download'].includes(t.name) && !owner && !a.reportsAllowed)
    return 'report_recipient_required';
  if (t.group === 'reception' && t.name.includes('breakfast')) {
    if (!owner && managementOnly(actor, grant.propertyId) && a.breakfast) {
      if (!a.breakfast.view || (t.name === 'list_breakfast_receipts' && !a.breakfast.financial))
        return 'observer_only';
    }
    const b = a.breakfast;
    if (t.prepare && !owner && managementOnly(actor, grant.propertyId)) return 'observer_only';
    if (workflowGrant(a, t.name)) return 'allowed';
    if (b && !owner) {
      if (!b.view) return 'breakfast_required';
      if (t.name === 'list_breakfast_receipts')
        return b.payment || b.financial ? 'allowed' : 'financial_required';
      if (t.name === 'list_breakfast_rooms') return 'allowed';
      if (t.name === 'prepare_breakfast_rooms')
        return b.correct && b.approve && b.requests && b.occupancy
          ? 'allowed'
          : 'breakfast_lead_required';
      if (t.name === 'prepare_breakfast_delivery')
        return b.delivery && b.requests ? 'allowed' : 'delivery_required';
      return b.occupancy ||
        b.guests ||
        b.prepare ||
        b.requests ||
        b.correct ||
        b.approve ||
        b.delivery
        ? 'allowed'
        : 'observer_only';
    }
  }
  if (
    !owner &&
    a.directorRights &&
    directorRequirements[t.name]?.some((k) => !a.directorRights!.includes(k))
  )
    return 'director_permission_required';
  if (a.team && !owner && (t.name === 'get_team' || t.name === 'export_team'))
    return (t.name === 'get_team' ? a.team.read : a.team.export)
      ? 'allowed'
      : 'team_permission_required';
  if (t.name === 'get_oversight_report' && a.oversight && !owner)
    return a.oversight.some((k) => ['god', 'transactions', 'tax'].includes(k))
      ? 'allowed'
      : 'oversight_required';
  if (a.duty && ['get_hotel_controls', 'prepare_hotel_control'].includes(t.name)) return 'allowed';
  if (a.storeDuty && ['get_stores', 'prepare_store_operation'].includes(t.name)) return 'allowed';
  if (a.sku && ['get_sku_catalogue', 'register_sku'].includes(t.name)) return 'allowed';
  if (a.sku === 'inventory' && ['get_stores', 'prepare_store_operation'].includes(t.name))
    return 'allowed';
  if (workflowGrant(a, t.name)) return 'allowed';
  if (
    ['get_my_scope', 'explain_my_access', 'list_outlets'].includes(t.name) &&
    actor.roles.some((r) => specialists.includes(r.role))
  )
    return 'allowed';
  if (!owner && !actor.roles.some((r) => t.roles.includes(r.role))) return 'role_required';
  return 'allowed';
}
export const toolsFor = (a: McpAccess) => registry.filter((t) => accessReason(a, t) === 'allowed');
const grantedNames = (a: McpAccess) =>
  [...toolsFor(a).map((t) => t.name), 'get_command_status'].sort();
export type RegisterRead = typeof read;
export type RegisterWrite = typeof write;
registerPermissions(read, write);
export const toolDirectory = () =>
  registry.map(({ name, group, description }) => ({ name, group, description }));
registerStaffWorkflows(read, write);
registerInsights(read);
registerOperations(write);
registerConfiguration(read, write);

export function requiresStepUp(tool: Tool) {
  return (
    tool.group === 'hotel_controls' ||
    tool.group === 'staff_access' ||
    (tool.whole && tool.roles.length === 1 && tool.roles[0] === 'group_admin') ||
    [
      'prepare_expense',
      'review_expense',
      'prepare_executive_decision',
      'prepare_director_analysis',
      'review_director_exception',
      'prepare_outlet_move',
      'prepare_shift_move',
      'prepare_split_collection',
      'manage_staff_shift',
      'adjust_stock',
      'prepare_store_operation',
      'prepare_executive_conversion',
      'prepare_order_reassignment',
      'prepare_breakfast_update',
      'prepare_breakfast_delivery',
      'prepare_breakfast_rooms',
      'review_purchase_order',
      'review_inventory_request',
      'decide_manager_action',
      'request_correction',
      'apply_check_split',
      'publish_outlet_prices',
      'close_business_day',
      'confirm_collection',
    ].includes(tool.name)
  );
}
