import { channelAction } from '../foundation/channel.js';
import { executive } from '../auth/business-policy.js';
import { auditExport } from '../foundation/export-audit.js';
import { exportContinuity } from '../foundation/pilot-continuity.js';
import { checkoutDocuments, checkoutInput } from './checkout-documents.js';
import { CollectionsService } from '../payment/collections.service.js';
import type { Verified } from '../payment/collection-gateway.js';
import { policies, rule } from '../foundation/registration-gate.js';
import { folioDesk, folioInput } from './folio-desk.js';
import { residence, changeInput } from './residence.js';
import { stayDocuments, documentInput } from './stay-documents.js';
import { admissionDesk, admissionInput } from './admission-desk.js';
import { register, registerAction, registerConfig, configAction } from './guest-register.js';
import type { GuestPage } from '@hotelqr/contracts';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { deskEvent, policyInput, policy, exchange } from './reception-continuity.js';
import { compareOffers, compareQuery, roomBoard } from './reception-board.js';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  Controller,
  UseGuards,
  BadRequestException,
  Query,
  Get,
  Post,
  Param,
  Headers,
  Header,
  Body,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { myTasks } from '../staff/tasks.js';
import { lock } from '../foundation/finance.js';
import {
  context,
  current,
  permit,
  requireThat,
  save,
  type Tx,
  type Control,
} from '../foundation/model.js';
import { receptionWork } from './reception-queues.js';
import { deskQueues, defaultDeskTiming, deskSections, type DeskBooking } from '@hotelqr/contracts';
const query = z.strictObject({
  start: z.iso
    .date()
    .refine((x) => x >= '1900-01-01' && x < '2200-01-01')
    .optional(),
  queue: z.enum(deskQueues).optional(),
  page: z.coerce.number().int().min(0).max(100000).optional(),
  date: z.iso.date().optional(),
  floor: z.string().max(160).optional(),
  source: z.string().max(160).optional(),
  category: z.string().max(160).optional(),
  clerk: z.string().max(160).optional(),
  propertyId: z.string().uuid().optional(),
  booking: z.string().uuid().optional(),
  q: z.string().trim().min(1).max(160).optional(),
  tab: z.enum(deskSections).default('Today'),
});
const choice = z.strictObject({
  layout: z.enum(['08', '12']),
  revision: z.number().int().nonnegative(),
  reason: z.string().trim().min(5).max(300),
});
const minutes = z.coerce.number().int().min(1).max(10080);
const timingSchema = z.strictObject({
  holdMinutes: minutes,
  cleanMinutes: minutes,
  repairMinutes: minutes,
  handoverMinutes: minutes,
});
const deadlines = choice.omit({ layout: true }).extend({ timing: timingSchema });
const calendarSchema = z.strictObject({
  days: z.coerce
    .number()
    .int()
    .refine((n) => [3, 7, 14].includes(n)),
  order: z.enum(['floor', 'number']),
});
const calendarChoice = choice.omit({ layout: true }).extend({ calendar: calendarSchema });
type Choice = z.infer<typeof calendarChoice> | z.infer<typeof choice> | z.infer<typeof deadlines>;
async function access(tx: Tx, user: StaffUserData) {
  permit(
    user.familyId &&
      !user.lockedStation &&
      (!user.roles.some((r) => r.role === 'director') ||
        user.roles.some((r) => executive(user, r.propertyId))),
  );
  const assignments = await tx.roleAssignment.findMany({
    where: {
      userId: user.id,
      outletId: null,
      user: { status: 'active' },
      property: { status: 'active' },
      OR: [{ scope: null }, { scope: { not: 'unassigned' } }],
    },
    select: { propertyId: true, role: true, property: { select: { id: true, name: true } } },
    orderBy: { propertyId: 'asc' },
  });
  const grants = await myTasks(tx, user);
  const rights = new Map<
    string,
    {
      property: { id: string; name: string };
      manage: boolean;
      admin: boolean;
      tasks: string[];
      guestAccess: boolean;
      finance: boolean;
      configure: boolean;
      view: boolean;
    }
  >();
  for (const a of assignments) {
    const p = a.propertyId;
    if (!user.roles.some((r) => !r.outletId && r.propertyId === p && r.role === a.role)) continue;
    const tasks = grants.filter((g) => !g.outletId && g.propertyId === p).flatMap((g) => g.tasks);
    const last = rights.get(p);
    const admin = ['group_admin', 'property_admin'].includes(a.role) || executive(user, p);
    const manage = !!last?.manage || admin || a.role === 'front_desk';
    rights.set(p, {
      property: a.property,
      finance: !!last?.finance || admin || a.role === 'accountant',
      manage,
      admin: admin || !!last?.admin,
      tasks,
      view: manage || tasks.includes('reception.view'),
      guestAccess: !!last?.guestAccess || admin || tasks.includes('reception.guests'),
      configure:
        !!last?.configure ||
        executive(user, p) ||
        a.role === 'group_admin' ||
        tasks.includes('workspace.configure'),
    });
  }
  return rights;
}
async function setting(tx: Tx, p: string, kind = 'ReceptionLayout') {
  const [record] = await tx.$queryRaw<
    Control[]
  >`select id,kind,code,data,revision from hotel_controls where property_id=${p} and kind=${kind} and code='DESK'`;
  const layout = record?.data.layout;
  return {
    layout: layout === '08' || layout === '12' ? layout : null,
    calendar: calendarSchema.catch({ days: 7, order: 'number' }).parse(record?.data),
    timing: timingSchema.catch(defaultDeskTiming).parse(record?.data),
    revision: record?.revision ?? 0,
    record,
  };
}
export async function configureDesk(
  tx: Tx,
  user: StaffUserData,
  p: string,
  input?: Choice,
  kind: 'ReceptionCalendar' | 'ReceptionLayout' | 'ReceptionTiming' = 'ReceptionLayout',
) {
  if (input) await lock(tx, p);
  permit((await access(tx, user)).get(p)?.configure);
  const { layout, calendar, timing, revision, record } = await setting(tx, p, kind);
  if (!input)
    return {
      layout,
      revision,
      timing,
      calendar,
      history: await tx.auditLog.findMany({
        where: { propertyId: p, targetType: kind },
        select: { actorId: true, reason: true, createdAt: true, after: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    };
  current(input.revision === revision);
  const values =
    'calendar' in input
      ? input.calendar
      : 'timing' in input
        ? input.timing
        : { layout: input.layout };
  await save(
    { tx, p, who: user.id, controls: record ? [record] : [] },
    kind,
    'DESK',
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])),
    randomUUID(),
  );
  const after = { ...values, revision: revision + 1 };
  await tx.auditLog.create({
    data: {
      actorType: 'staff',
      actorId: user.id,
      action:
        kind === 'ReceptionCalendar'
          ? 'reception.calendar'
          : kind === 'ReceptionLayout'
            ? 'reception.layout'
            : 'reception.timing',
      targetType: kind,
      targetId: p,
      propertyId: p,
      before: {
        ...(kind === 'ReceptionCalendar'
          ? calendar
          : kind === 'ReceptionLayout'
            ? { layout }
            : timing),
        revision,
      },
      after,
      reason: input.reason,
    },
  });
  return after;
}
export async function receptionDesk(tx: Tx, user: StaffUserData, input: z.infer<typeof query>) {
  const rights = await access(tx, user);
  const properties = [...rights.values()].filter((r) => r.view).map((r) => r.property);
  const p = input.propertyId ?? properties[0]?.id;
  const right = p && rights.get(p);
  permit(right && right.view);
  if (!right || !p) throw new ForbiddenException();
  const { guestAccess, manage } = right;
  permit(input.tab !== 'Guests' || guestAccess);
  const { layout } = await setting(tx, p);
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Lagos' }).format(now);
  const shift = await tx.staffShift.findFirst({
    where: {
      propertyId: p,
      userId: user.id,
      outletId: null,
      status: { not: 'cancelled' },
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    select: { startsAt: true, endsAt: true, role: true },
    orderBy: { startsAt: 'desc' },
  });
  const grid =
    layout && !input.q && !input.queue && (input.tab === 'Rooms' || input.tab === 'Calendar');
  const settings = grid ? (await setting(tx, p, 'ReceptionCalendar')).calendar : null;
  const paymentAlerts: string[] = [];
  const allowed = (k: string) => right.admin || right.tasks.includes('reception.ledger.' + k);
  const cash = allowed('supervise'),
    accounts = right.finance && allowed('verify');
  if (layout && allowed('view') && right.finance && allowed('underwrite')) {
    const requests = await tx.$queryRaw<
      { reference: string }[]
    >`select distinct b.reference from reception_credit r join hotel_bookings b on b.property_id=r.property_id and b.id=r.booking where r.property_id=${p} and r.state='reserved' and r.requester<>${user.id} and (r.terms->'approvers') ? ${user.id}`;
    paymentAlerts.push(...requests.map((r) => r.reference + ' · company credit pending'));
  }
  if (layout && allowed('view') && (cash || accounts)) {
    const minutes = rule(await context(tx, p, user), 'receipts').remindMinutes;
    const alerts = await tx.$queryRaw<{ notice: string }[]>`
 select b.reference||' · '||f.method||case when f.created<now()-make_interval(mins=>${minutes}::int) then ' overdue' else ' pending' end notice from folio_pending f join hotel_bookings b on b.property_id=f.property_id and b.id=f.booking
 where f.property_id=${p} and (case when f.method='cash' then ${cash} else ${accounts} end)
 union all select b.reference||' · accounts review · '||i.status||' · '||i.reference from folio_incidents i join hotel_bookings b on b.property_id=i.property_id and b.id=i.booking where i.property_id=${p} and ${accounts} order by 1`;
    paymentAlerts.push(...alerts.map((a) => a.notice));
  }
  const base = {
    paymentAlerts,
    board: settings
      ? await roomBoard(tx, p, input.start ?? today, settings.days, settings.order, today)
      : undefined,
    properties,
    property: p,
    operator: user.name,
    operatorId: user.id,
    now,
    today,
    shift,
    guestAccess,
    manage,
    layout,
  };
  if (!layout) return { ...base, bookings: [], selected: null, more: false };
  const timing = input.queue ? (await setting(tx, p, 'ReceptionTiming')).timing : defaultDeskTiming;
  if (input.queue === 'Cleaning') {
    const [config] = await tx.$queryRaw<
      { minutes: number }[]
    >`select ((data->>'json')::jsonb->>'minutes')::int minutes from hotel_controls where property_id=${p} and kind='GuestPolicy' and code='cleaning'`;
    if (config?.minutes) timing.cleanMinutes = config.minutes;
  }
  if (input.queue && !input.booking) {
    const { work } = await receptionWork(
      tx,
      p,
      user.id,
      manage,
      right.finance,
      today,
      now,
      input,
      null,
      timing,
    );
    return { ...base, work, bookings: [], selected: null, more: false };
  }
  const q = input.q?.toLowerCase() ?? '',
    selected = input.booking ?? null;
  // Project only operational identifiers. Guest searches inspect the visible suffix only.
  const rows = await tx.$queryRaw<(DeskBooking & { matched: boolean })[]>`
 with diary as (
 select b.id,b.reference,r.number,b.arrival::text,b.departure::text,
 case when s."checkedOutAt" is not null then 'Departed' when s.id is not null then 'In house'
 when b.state='Held' and b.expires<=${now} then 'Expired' else b.state end as state,
 case when ${guestAccess} and length(b.contact_ref)>=6 then '•••'||right(b.contact_ref,3) end as guest
 from hotel_bookings b join rooms r on r.id=b.room and r."propertyId"=b.property_id
 left join desk_current_segments s on s.id=b.id and s."roomId"=r.id where b.property_id=${p} and (${!input.queue} or b.id=${selected}::text)
 ), ranked as (
 select *,case when ${q}<>'' then strpos(lower(reference),${q})>0 or strpos(lower(number),${q})>0 or coalesce(lower(guest)=${q} or lower(right(guest,3))=${q},false)
 when ${input.tab}='Today' then (arrival<=${today} and departure>=${today}) or state='In house'
 when ${input.tab}='Shift' then false
 else (departure>=${today} and state in ('Enquiry','Confirmed','Held')) or state='In house' end as matched from diary)
 select * from ranked where matched or id=${selected}::text
 order by (id is not distinct from ${selected}::text) desc,case when ${input.tab}='Rooms' then number end,arrival,number,id limit 52`;
  const matches = input.queue ? [] : rows.filter((r) => r.matched);
  const pinned = rows.find((r) => r.id === selected) ?? null;
  const { work, detail } = await receptionWork(
    tx,
    p,
    user.id,
    manage,
    right.finance,
    today,
    now,
    input,
    pinned,
    timing,
  );

  return {
    ...base,
    work,
    selected: pinned ? { ...pinned, detail } : null,
    bookings: matches.slice(0, 50),
    more: matches.length > 50,
  };
}
@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class ReceptionWorkspaceController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private encryption: PhoneEncryptionService,
    private collections?: CollectionsService,
  ) {}

  @Get('admin/reception-register/:propertyId/:page')
  @Header('Cache-Control', 'private, no-store')
  registrationPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page') page: GuestPage,
  ) {
    return this.db.$transaction(async (tx) => {
      permit((await access(tx, user)).get(p)?.configure);
      return registerConfig(await context(tx, p, user), page);
    });
  }
  @Post('admin/reception-register/:propertyId/:page')
  @Header('Cache-Control', 'private, no-store')
  registerPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page') page: GuestPage,
    @Body(new ZodValidationPipe(configAction)) input: z.infer<typeof configAction>,
    @Headers('x-step-up-token') step?: string,
  ) {
    this.verifyRegister(step, user.id);
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      permit((await access(tx, user)).get(p)?.configure);
      if (page === 'direct-booking') {
        const settings = policies[page].safeParse(input.value);
        if (settings.success && settings.data.enabled) {
          if (settings.data.webDeposit)
            requireThat(
              await this.collections?.folioGateway(p),
              'Configure the approved Paystack merchant first.',
            );
          if (settings.data.emailNotices) {
            const ch = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
            requireThat(
              ch?.enabled && ch.testedAt && ch.revision === ch.testedRevision,
              'Test the hotel email channel first.',
            );
          }
        }
      }
      return registerConfig(await context(tx, p, user), page, input);
    });
  }
  @Post('admin/channel-review/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  channelReview(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(channelAction)) q: z.infer<typeof channelAction>,
    @Headers('x-step-up-token') step?: string,
  ) {
    this.verifyRegister(step, user.id);
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      permit((await access(tx, user)).get(p)?.configure);
      const c = await context(tx, p, user);
      let secret: string | undefined;
      if (q.action === 'rotate') {
        const policy = rule(c, 'external-bookings');
        requireThat(
          !policy.enabled && policy.partnerCode && policy.partnerHotel,
          'Save the identifiers with sales disabled first.',
        );
        const [old] = await tx.$queryRaw<
          { version: number }[]
        >`select version from channel_keys where property_id=${p}`;
        current((old?.version ?? 0) === q.version);
        secret = randomBytes(32).toString('base64url');
        await tx.$executeRaw`insert into channel_keys(property_id,envelope) values(${p},${this.encryption.encrypt(secret)}) on conflict(property_id) do update set envelope=excluded.envelope,rotated=now(),version=channel_keys.version+1`;
      } else {
        requireThat(q.id, 'Select an exception.');
        if (q.action === 'close') {
          current(
            await tx.$executeRaw`update channel_issues set closed=now(),resolution=${q.reason},reviewer=${user.id} where property_id=${p} and id=${q.id} and closed is null`,
          );
        } else {
          requireThat(
            q.owner && c.staff.some((s) => !s.outlet && s.id === q.owner),
            'Select an active reviewer.',
          );
          current(
            await tx.$executeRaw`update channel_issues set owner_id=${q.owner} where property_id=${p} and id=${q.id} and closed is null`,
          );
        }
      }
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'staff',
          actorId: user.id,
          targetType: 'ChannelReview',
          targetId: q.id ?? p,
          action: 'channel.' + q.action,
          reason: q.reason,
          after: { owner: q.owner ?? null },
        },
      });
      return { secret };
    });
  }
  @Post('admin/direct-contact/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  directContact(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(
      new ZodValidationPipe(z.strictObject({ reference: z.string().regex(/^WEB-[A-F0-9]{16}$/) })),
    )
    q: { reference: string },
    @Headers('x-step-up-token') step?: string,
  ) {
    this.verifyRegister(step, user.id);
    return this.db.$transaction(async (tx) => {
      const r = (await access(tx, user)).get(p);
      permit(r?.configure && (r.admin || r.tasks.includes('reception.register.inspect')));
      const [w] = await tx.$queryRaw<
        { contact: string; booking: string }[]
      >`select w.contact,w.booking from direct_web w join hotel_bookings b on w.property_id=b.property_id and w.booking=b.id where w.property_id=${p} and b.reference=${q.reference}`;
      current(w);
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'staff',
          actorId: user.id,
          targetType: 'DirectBooking',
          targetId: w.booking,
          action: 'direct.contact.inspect',
          reason: 'Website reservation follow-up',
        },
      });
      return JSON.parse(this.encryption.decrypt(w.contact)) as { name: string; email: string };
    });
  }
  @Post('admin/reception-continuity/:propertyId/export')
  @Header('Cache-Control', 'private, no-store')
  pilotExport(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(z.strictObject({ revision: z.number().int().positive() })))
    x: { revision: number },
    @Headers('x-step-up-token') step?: string,
  ) {
    return auditExport(this.db, user, p, 'pilot.export', async () => {
      this.verifyRegister(step, user.id);
      return this.db.$transaction(
        async (tx) => {
          await lock(tx, p);
          permit((await access(tx, user)).get(p)?.configure);
          return exportContinuity(await context(tx, p, user), x.revision);
        },
        { timeout: 30000 },
      );
    });
  }
  private verifyRegister(step: string | undefined, id: string) {
    if (!this.auth.verifyStepUp(step, id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to access protected registration controls.',
        },
      });
  }
  @Post('staff/reception/checkout-documents/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  async finalDocuments(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(checkoutInput)) x: z.infer<typeof checkoutInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (x.op === 'issue' && x.serial > 1) this.verifyRegister(step, user.id);
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const r = (await access(tx, user)).get(p);
      permit(r?.view && (await setting(tx, p)).layout);
      return checkoutDocuments(
        await context(tx, p, user),
        x,
        (k) => !!r && (r.admin || r.tasks.includes('reception.ledger.' + k)),
      );
    });
  }
  @Post('staff/reception/folio/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  async folioAction(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(folioInput)) input: z.infer<typeof folioInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (
      [
        'creditReview',
        'review',
        'approveCash',
        'collectCash',
        'dismiss',
        'verify',
        'checkOnline',
      ].includes(input.op)
    )
      this.verifyRegister(step, user.id);
    let online: Verified | undefined;
    if (input.op === 'checkOnline') {
      // Network I/O must not hold the hotel accounting lock. Recheck rights and the claim in the posting transaction.
      const ref = await this.db.$transaction(async (tx) => {
        const r = (await access(tx, user)).get(p);
        permit(
          r?.view &&
            r.finance &&
            (r.admin ||
              ['view', 'verify'].every((k) => r.tasks.includes('reception.ledger.' + k))) &&
            (await setting(tx, p)).layout,
        );
        const policy = rule(await context(tx, p, user), 'receipts');
        permit(policy.enabled && policy.paystack);
        const [row] = await tx.$queryRaw<
          { ref: string }[]
        >`select a.request->>'reference' ref from folio_pending f join folio_actions a using(property_id,booking,id) where f.property_id=${p} and f.booking=${input.booking} and f.id=${input.claim} and f.method='paystack' and a.actor<>${user.id} and a.request->>'token'=${input.token}`;
        return row?.ref;
      });
      if (ref && this.collections) {
        const gw = await this.collections.folioGateway(p);
        if (gw) online = await gw.verify(ref).catch(() => undefined);
      }
    }
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const r = (await access(tx, user)).get(p);
        permit(r?.view && (await setting(tx, p)).layout);
        return folioDesk(await context(tx, p, user), r, input, online);
      },
      { timeout: 15000 },
    );
  }
  @Post('staff/reception/residence/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  residenceChange(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(changeInput)) input: z.infer<typeof changeInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (input.op === 'review') this.verifyRegister(step, user.id);
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const r = (await access(tx, user)).get(p);
        permit(r?.manage && (await setting(tx, p)).layout);
        return residence(await context(tx, p, user), r, input);
      },
      { timeout: 15000 },
    );
  }
  @Post('staff/reception/stay-documents/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  stayDocument(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(documentInput)) input: z.infer<typeof documentInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (input.op === 'issue' && input.copy) this.verifyRegister(step, user.id);
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const r = (await access(tx, user)).get(p);
        permit(r?.manage && (await setting(tx, p)).layout);
        return stayDocuments(await context(tx, p, user), r, input);
      },
      { timeout: 15000 },
    );
  }
  @Post('staff/reception/admission/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  admission(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(admissionInput)) input: z.infer<typeof admissionInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (input.op === 'approve') this.verifyRegister(step, user.id);
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const r = (await access(tx, user)).get(p);
        permit(r?.manage && (await setting(tx, p)).layout);
        return admissionDesk(await context(tx, p, user), r, this.encryption, input);
      },
      { timeout: 20000 },
    );
  }
  @Post('staff/reception/register/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  guestAction(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(registerAction)) input: z.infer<typeof registerAction>,
    @Headers('x-step-up-token') step?: string,
  ) {
    return auditExport(
      this.db,
      user,
      p,
      input.op === 'export' ? 'guest.export' : input.op === 'release' ? 'guest.release' : null,
      async () => {
        if (
          [
            'inspect',
            'export',
            'read',
            'release',
            'erase',
            'hold',
            'correct',
            'resolve',
            'overnight',
          ].includes(input.op)
        )
          this.verifyRegister(step, user.id);
        return this.db.$transaction(
          async (tx) => {
            await lock(tx, p);
            const r = (await access(tx, user)).get(p);
            permit(r?.manage && (await setting(tx, p)).layout);
            return register(await context(tx, p, user), r, this.encryption, input);
          },
          { timeout: 20000 },
        );
      },
    );
  }
  @Get('admin/reception-policy/:propertyId/:page')
  @Header('Cache-Control', 'private, no-store')
  readPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page') page: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const r = (await access(tx, user)).get(p);
      permit(r);
      return policy(tx, p, user, r, page);
    });
  }
  @Post('admin/reception-policy/:propertyId/:page')
  publishPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('page') page: string,
    @Body(new ZodValidationPipe(policyInput)) input: z.infer<typeof policyInput>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (!this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change reception policy.',
        },
      });
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const r = (await access(tx, user)).get(p);
      permit(r);
      return policy(tx, p, user, r, page, input);
    });
  }
  @Post('staff/reception/events/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  event(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(deskEvent)) input: z.infer<typeof deskEvent>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        if (input.kind !== 'history') await lock(tx, p);
        const r = (await access(tx, user)).get(p);
        permit(r && (await setting(tx, p)).layout);
        return exchange(tx, p, user, r, input, this.encryption);
      },
      { timeout: 15000 },
    );
  }
  @Get('staff/reception/quotes/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  compare(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(compareQuery)) q: z.infer<typeof compareQuery>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        permit((await access(tx, user)).get(p)?.manage && (await setting(tx, p)).layout);
        return compareOffers(await context(tx, p, user), q);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  @Get('staff/reception/workspace')
  @Header('Cache-Control', 'private, no-store')
  show(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(query.omit({ q: true }))) input: z.infer<typeof query>,
    @Headers('x-reception-search') term?: string,
  ) {
    if (term) {
      try {
        input = query.parse({ ...input, q: decodeURIComponent(term) });
      } catch {
        throw new BadRequestException('Check the search term.');
      }
    }
    return this.db.$transaction((tx) => receptionDesk(tx, user, input), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Get('admin/reception-calendar/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  calendar(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction(
      (tx) => configureDesk(tx, user, p, undefined, 'ReceptionCalendar'),
      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }
  @Post('admin/reception-calendar/:propertyId')
  publishCalendar(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(calendarChoice)) input: z.infer<typeof calendarChoice>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (!this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change calendar settings.',
        },
      });
    return this.db.$transaction((tx) => configureDesk(tx, user, p, input, 'ReceptionCalendar'));
  }
  @Get('admin/reception-timing/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  timing(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction((tx) => configureDesk(tx, user, p, undefined, 'ReceptionTiming'), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Post('admin/reception-timing/:propertyId')
  publishTiming(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(deadlines)) input: z.infer<typeof deadlines>,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (!this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change queue deadlines.',
        },
      });
    return this.db.$transaction((tx) => configureDesk(tx, user, p, input, 'ReceptionTiming'));
  }
  @Get('admin/reception-workspace/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  settings(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction((tx) => configureDesk(tx, user, p), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Post('admin/reception-workspace/:propertyId')
  change(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(choice)) input: Choice,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (!this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change the reception layout.',
        },
      });
    return this.db.$transaction((tx) => configureDesk(tx, user, p, input));
  }
}
