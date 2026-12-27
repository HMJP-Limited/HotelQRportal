import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { device, recordTrace, expireTraces } from './pos-diagnostics.js';
import { checkTerminal, terminalPolicy } from '../auth/terminal.js';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import {
  certExpires,
  defaults,
  type Envelope,
  inWindow,
  publisher,
  rank,
  sameEdition,
  settings,
  unpack,
  version,
} from './pos-release.js';

const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('policy'), policy: settings }).strict(),
  z
    .object({
      action: z.literal('assign'),
      devices: z.array(z.string().uuid()).min(1).max(500),
      target: version,
      immediate: z.boolean(),
      dispatch: z.boolean().optional(),
      force: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.enum(['pause', 'resume', 'retry', 'rollback', 'diagnose']),
      id: z.string().uuid(),
    })
    .strict(),
]);
const report = z
  .object({
    version,
    status: z.enum([
      'check',
      'observe',
      'downloading',
      'waiting',
      'staged',
      'installing',
      'installed',
      'rolled_back',
      'failed',
      'recovered',
    ]),
    percent: z.number().int().min(0).max(100).optional(),
    blocker: z
      .enum([
        'running',
        'sync',
        'review',
        'printing',
        'busy',
        'draft',
        'countdown',
        'postponed',
        'other_session',
        'idle',
      ])
      .optional(),
    job: z.union([z.literal(''), z.string().uuid()]),
    reason: z
      .enum(['network', 'timeout', 'tls', 'publisher', 'integrity', 'storage', 'service'])
      .optional(),
  })
  .strict();
// Ephemeral UI hints. Never use client telemetry to grant an install or clear a gate.
type Hint = { job: string; percent?: number; blocker?: string; at: number };
const hints = new Map<string, Hint>();
function details(id: string, job: string | null) {
  const hint = hints.get(id);
  if (!hint || job !== hint.job || Date.now() - hint.at > 95000) return {};
  return { percent: hint.percent, blocker: hint.blocker };
}
function observe(id: string, job: string, percent?: number, blocker?: string) {
  if (hints.size >= 2000) hints.delete(hints.keys().next().value!);
  const old = details(id, job);
  hints.set(id, {
    job,
    percent: percent ?? old.percent,
    blocker: blocker ?? old.blocker,
    at: Date.now(),
  });
}
// Windows service v1 already holds HTTP requests for up to 60s and honours a
// 15s retry interval. Keep one authenticated idle request per device, outside
// any transaction. Notifications only trigger a fresh, fully authorised check.
const listening = new Map<string, (wake: boolean) => void>();
function listen(id: string) {
  return new Promise<boolean>((resolve) => {
    const finish = (wake: boolean) => {
      clearTimeout(timer);
      if (listening.get(id) === finish) listening.delete(id);
      resolve(wake);
    };
    const timer = setTimeout(() => finish(false), 22000);
    timer.unref();
    listening.get(id)?.(false);
    if (listening.size >= 2000) return finish(false);
    listening.set(id, finish);
  });
}
type Row = {
  id: string;
  terminal: unknown;
  version: string | null;
  previous: string | null;
  target: string | null;
  job: string | null;
  rollback: boolean;
  paused: boolean;
  immediate: boolean;
  force: boolean;
  status: string;
  seenAt: Date | null;
  changedAt: Date;
};
type Tx = Prisma.TransactionClient;
async function catalogue(tx: Tx, p: string) {
  const rows = await tx.$queryRaw<
    { version: string; envelope: Envelope }[]
  >`SELECT version,envelope FROM pos_releases r WHERE ("propertyId" IS NULL OR "propertyId"=${p})
    AND NOT EXISTS (SELECT 1 FROM pos_release_archive a WHERE a.version=r.version AND a.kind <> 'setup')`;
  return rows
    .flatMap((row) => {
      const meta = unpack(row);
      return meta ? [{ meta, envelope: row.envelope, order: rank(meta.version) }] : [];
    })
    .sort((a, b) => b.order - a.order);
}
async function policy(tx: Tx, p: string): Promise<z.infer<typeof settings>> {
  const [row] = await tx.$queryRaw<
    { policy: unknown }[]
  >`SELECT policy FROM pos_update_policy WHERE "propertyId"=${p}`;
  return row ? settings.parse(row.policy) : defaults;
}
async function fleet(tx: Tx, p: string, lock = false) {
  const rows = await tx.$queryRaw<
    Row[]
  >`SELECT d.id,d.terminal,u.version,u.previous,u.target,u.job,u.rollback,u.paused,u.immediate,u.force_update AS "force",u.status,u."seenAt",u."changedAt" FROM staff_devices d LEFT JOIN pos_updates u ON u."deviceId"=d.id WHERE d."propertyId"=${p} AND d.platform='windows' AND d.status='approved' ORDER BY d.id ${lock ? Prisma.sql`FOR UPDATE OF d` : Prisma.empty}`;
  return rows.map(({ terminal, ...r }) => {
    const device = terminalPolicy.parse(terminal);
    return { ...r, name: device.name, channel: device.channel ?? 'pilot', outlet: device.outletId };
  });
}
function invalid(): never {
  throw new BadRequestException(
    'Check terminal, release channel and installed version. Refresh and retry.',
  );
}
@Controller('api/v1/superadmin/pos-updates/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class UpdateAdmin {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  private async owner(actor: StaffUserData, p: string) {
    const roles = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!roles.length || !(await resolveStaffTenantScope(this.db, roles)).propertyIds.has(p))
      throw new ForbiddenException();
  }
  @Get('retention')
  @Header('Cache-Control', 'no-store')
  async retention(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    await this.owner(actor, p);
    const [state] = await this.db.$queryRaw<Record<string, unknown>[]>`
      SELECT revision,settings,pins,requested,queue,snapshot,
        (SELECT coalesce(sum(freed),0)::float8 FROM pos_release_archive) AS recovered,checked_at as "checkedAt",fault
      FROM pos_retention WHERE property_id=${p}`;
    if (!state)
      throw new ForbiddenException('Only the designated update host can manage this archive.');
    return {
      ...state,
      history: await this.db
        .$queryRaw`SELECT at, actor, action, details FROM pos_retention_log ORDER BY id DESC LIMIT 100`,
    };
  }

  @Post('retention')
  async retain(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body() body: unknown,
  ) {
    await this.owner(actor, p);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to manage release retention.',
        },
      });
    const revision = z.number().int().positive();
    const count = z.number().int().min(3).max(100);
    const parsed = z
      .union([
        z.object({ action: z.enum(['preview', 'run']), revision }).strict(),
        z.object({ action: z.literal('pin'), revision, version, protect: z.boolean() }).strict(),
        z
          .object({
            action: z.literal('save'),
            revision,
            settings: z
              .object({
                enabled: z.boolean(),
                standard: count,
                legacy: count,
                setup: count,
                grace: z.number().int().min(1).max(720),
                postPublish: z.boolean(),
                daily: z.boolean(),
                threshold: z.union([
                  z.literal(0),
                  z.literal(80),
                  z.literal(85),
                  z.literal(90),
                  z.literal(95),
                ]),
              })
              .strict(),
          })
          .strict(),
      ])
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException('Check the release retention settings.');
    const c = parsed.data;
    await this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        { pins: string[]; requested: string | null }[]
      >`SELECT pins,requested FROM pos_retention WHERE property_id=${p} AND revision=${c.revision} FOR UPDATE`;
      if (!row) throw new BadRequestException('Refresh retention before changing this policy.');
      if (c.action === 'pin') {
        const set = new Set(row.pins);
        if (c.protect) {
          if (!(await catalogue(tx, p)).some((r) => r.meta.version === c.version)) invalid();
          set.add(c.version);
        } else set.delete(c.version);
        await tx.$executeRaw`UPDATE pos_retention SET pins=${[...set]}::text[],queue=queue-${c.version}::text WHERE property_id=${p}`;
      }
      if (c.action === 'save')
        await tx.$executeRaw`UPDATE pos_retention SET settings=${JSON.stringify(c.settings)}::jsonb,queue='{}'::jsonb WHERE property_id=${p}`;
      const request = c.action === 'run' ? 'run' : 'preview';
      await tx.$executeRaw`UPDATE pos_retention SET revision=revision+1,requested=${request} WHERE property_id=${p}`;
      await tx.$executeRaw`INSERT INTO pos_retention_log(actor,action,details) VALUES (${actor.id},${c.action},${JSON.stringify(c)}::jsonb)`;
    });
    return { queued: true };
  }
  @Get(':deviceId/diagnostics')
  @Header('Cache-Control', 'no-store')
  async diagnostics(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('deviceId', ParseUUIDPipe) id: string,
  ) {
    await this.owner(actor, p);
    if (!(await fleet(this.db, p)).some((d) => d.id === id)) throw new ForbiddenException();
    const reports = await this.db.$queryRaw<
      { receivedAt: Date; report: unknown }[]
    >`SELECT "receivedAt",report FROM pos_update_traces WHERE "propertyId"=${p} AND "deviceId"=${id} AND "receivedAt">=now()-interval '30 days' ORDER BY "receivedAt" DESC LIMIT 100`;
    const [pending] = await this.db.$queryRaw<
      { requestedAt: Date }[]
    >`SELECT "requestedAt" FROM pos_diagnostic_requests WHERE "propertyId"=${p} AND "deviceId"=${id} AND "requestedAt">now()-interval '24 hours'`;
    return { reports, pending: pending?.requestedAt ?? null };
  }
  @Get()
  async read(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    await this.owner(actor, p);
    const { timeZone } = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    const devices = await fleet(this.db, p);
    const config = await policy(this.db, p);
    const diagnostics = await Promise.all(
      devices.map(async (d) => {
        if (
          !d.target ||
          d.target === d.version ||
          d.paused ||
          ['failed', 'recovered', 'installed', 'rolled_back'].includes(d.status)
        )
          return {};
        const gate = await readiness(this.db, p, d, config);
        const hint = details(d.id, d.job);
        return {
          ...hint,
          hold: gate.open ? 'open_shift' : !gate.ready ? 'scheduled' : undefined,
        };
      }),
    );
    const latest = await this.db.auditLog.findMany({
      where: {
        propertyId: p,
        action: { startsWith: 'win.update.' },
        targetId: { in: devices.map((d) => d.id) },
      },
      orderBy: { createdAt: 'desc' },
      distinct: ['targetId'],
      select: { action: true, targetId: true, after: true },
    });
    return {
      timeZone,
      policy: config,
      devices: devices.map((d, index) => {
        const event = latest.find((e) => e.targetId === d.id);
        const info = event?.after as { version?: string; target?: string; reason?: string } | null;
        return {
          ...d,
          ...diagnostics[index],
          listening: listening.has(d.id),
          requested:
            event?.action === 'win.update.request' && info?.version === d.version
              ? info?.target
              : undefined,
          reason: d.status === 'failed' ? info?.reason : undefined,
        };
      }),
      releases: (await catalogue(this.db, p)).map((r) => r.meta),
      archived: await this.db
        .$queryRaw`SELECT a.version,kind,sha,retired_at AS "retiredAt",details->>'notes' AS notes
        FROM pos_release_archive a JOIN pos_releases r ON r.version=a.version
        WHERE r."propertyId" IS NULL OR r."propertyId"=${p} ORDER BY retired_at DESC`,
      publisher,
      certExpires,
      history: await this.db.auditLog.findMany({
        where: { propertyId: p, action: { startsWith: 'win.update.' } },
        orderBy: { createdAt: 'desc' },
        take: 150,
        select: { createdAt: true, action: true, after: true },
      }),
    };
  }
  @Post()
  async change(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body() body: unknown,
  ) {
    await this.owner(actor, p);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage updates.' },
      });
    const parsed = change.safeParse(body);
    if (!parsed.success) invalid();
    const c = parsed.data;
    const dispatch = c.action === 'assign' && c.dispatch;
    const force = c.action === 'assign' && c.force === true;
    if ((dispatch && !c.immediate) || (force && !dispatch)) invalid();
    const saved = await this.db.$transaction(async (tx) => {
      // Serialize assignment decisions with the short catalogue retirement commit.
      await tx.$queryRaw`SELECT singleton FROM pos_retention FOR SHARE`;
      if (dispatch) {
        const config = await policy(tx, p);
        if (!config.enabled || config.rapid === false) invalid();
      }
      if (c.action === 'policy') {
        await tx.$executeRaw`INSERT INTO pos_update_policy VALUES (${p},${JSON.stringify(c.policy)}::jsonb) ON CONFLICT ("propertyId") DO UPDATE SET policy=EXCLUDED.policy`;
        await tx.auditLog.create({
          data: {
            propertyId: p,
            actorId: actor.id,
            actorType: 'staff',
            action: 'win.update.policy',
            targetId: p,
            targetType: 'property',
            after: c.policy,
          },
        });
      } else {
        const rows = await fleet(tx, p, true),
          releases = await catalogue(tx, p);
        const ids = c.action === 'assign' ? c.devices : [c.id];
        for (const id of new Set(ids)) {
          const d = rows.find((x) => x.id === id);
          if (!d?.version || d.status === 'installing') invalid();
          if (c.action === 'diagnose') {
            await tx.$executeRaw`INSERT INTO pos_diagnostic_requests ("propertyId","deviceId",id) VALUES (${p},${id},${randomUUID()}::uuid) ON CONFLICT ("deviceId") DO UPDATE SET "propertyId"=EXCLUDED."propertyId",id=EXCLUDED.id,"requestedAt"=now()`;
          } else if (c.action === 'pause' || c.action === 'resume') {
            await tx.$executeRaw`UPDATE pos_updates SET paused=${c.action === 'pause'} WHERE "deviceId"=${id}`;
          } else {
            const rollback = c.action === 'rollback' || (c.action === 'retry' && d.rollback);
            const target = c.action === 'assign' ? c.target : rollback ? d.previous : d.target;
            const meta = releases.find((r) => r.meta.version === target)?.meta;
            if (
              !meta ||
              !target ||
              !releases.some((r) => r.meta.version === d.version) ||
              !sameEdition(target, d.version) ||
              target === d.version ||
              (!rollback && rank(target) <= rank(d.version)) ||
              (meta.channel === 'pilot' && d.channel === 'stable') ||
              (c.action === 'retry' && !['failed', 'recovered'].includes(d.status))
            )
              invalid();
            if (
              dispatch &&
              !force &&
              ['downloading', 'staged', 'waiting', 'open_shift', 'printing'].includes(d.status)
            )
              invalid();
            const now =
              c.action === 'assign' ? c.immediate : c.action === 'rollback' || d.immediate;
            // Reuse a staged job when escalating the same release. A different
            // target gets a fresh job so stale approvals can never install it.
            if (
              force &&
              target === d.target &&
              d.job &&
              !d.rollback &&
              ['downloading', 'staged', 'waiting', 'open_shift', 'printing'].includes(d.status)
            ) {
              await tx.$executeRaw`UPDATE pos_updates SET force_update=true, immediate=true, paused=false, "changedAt"=now() WHERE "deviceId"=${id}`;
            } else {
              await tx.$executeRaw`UPDATE pos_updates SET force_update=${force},target=${target},job=${randomUUID()},rollback=${rollback},paused=false,immediate=${now},status=${dispatch ? 'dispatching' : 'scheduled'},"changedAt"=now() WHERE "deviceId"=${id}`;
            }
          }
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorId: actor.id,
              actorType: 'staff',
              action:
                c.action === 'diagnose' ? 'win.diagnostics.request' : 'win.update.' + c.action,
              targetId: id,
              targetType: 'staff_device',
              after: {
                name: d.name,
                version: d.version,
                target:
                  c.action === 'assign'
                    ? c.target
                    : c.action === 'rollback'
                      ? d.previous
                      : d.target,
                ...(dispatch ? { dispatch: true } : {}),
                ...(force ? { force: true } : {}),
                immediate:
                  c.action === 'assign' ? c.immediate : c.action === 'rollback' || d.immediate,
              },
            },
          });
        }
      }
      return { saved: true };
    });
    // Never wake the service until the assignment AND its audit record commit.
    if (dispatch) {
      for (const id of new Set(c.devices)) {
        const wake = listening.get(id);
        if (typeof wake === 'function') wake(true);
      }
    }
    return saved;
  }
}

async function readiness(
  tx: Tx,
  p: string,
  d: Awaited<ReturnType<typeof fleet>>[number],
  config: typeof defaults,
) {
  const { timeZone } = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true },
  });
  const open = await tx.tillShift.count({
    where: {
      closedAt: null,
      businessDay: { propertyId: p, ...(d.outlet ? { outletId: d.outlet } : {}) },
    },
  });
  // The POS interlocks active submission locally. Historical print telemetry never gates a release.
  const ready = !open && (d.immediate || inWindow(config, timeZone));
  return { ready, open, timeZone };
}
@Controller('api/v1/staff/pos-updates')
export class UpdateClient {
  constructor(private db: PrismaClient) {}
  private cleanup?: ReturnType<typeof setInterval>;
  onModuleInit() {
    const sweep = () =>
      void expireTraces(this.db).catch(() => console.warn('POS diagnostic cleanup failed'));
    sweep();
    this.cleanup = setInterval(sweep, 3600000);
    this.cleanup.unref();
  }
  onModuleDestroy() {
    clearInterval(this.cleanup);
  }
  @Post('diagnostics')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  reportTrace(@Headers('authorization') header: string, @Body() body: unknown) {
    return recordTrace(this.db, header, body);
  }
  @Get('available')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async available(@CurrentUser() actor: StaffUserData) {
    return this.offer(actor);
  }

  @Post('request')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async request(@CurrentUser() actor: StaffUserData, @Body() input: unknown) {
    const body = z.object({ version }).strict().safeParse(input);
    if (!body.success) invalid();
    return this.offer(actor, body.data.version);
  }

  private async offer(actor: StaffUserData, requestedVersion?: string) {
    if (!actor.familyId) throw new ForbiddenException();
    return this.db.$transaction(async (tx) => {
      const session = await tx.staffRefreshSession.findFirst({
        where: {
          id: actor.familyId,
          userId: actor.id,
          revokedAt: null,
          mobilePlatform: 'windows',
          expiresAt: { gt: new Date() },
        },
        select: { mobileDeviceId: true, mobileVersion: true },
      });
      const id = session?.mobileDeviceId;
      if (!id) throw new ForbiddenException();
      const device = await tx.staffDevice.findUnique({ where: { id } });
      if (
        !device ||
        device.platform !== 'windows' ||
        !actor.roles.some((role) => role.propertyId === device.propertyId) ||
        device.status !== 'approved' ||
        !checkTerminal(device, actor.roles)
      )
        throw new ForbiddenException();
      const p = device.propertyId;
      const d = (await fleet(tx, p, !!requestedVersion)).find((row) => row.id === id);
      if (!d) throw new ForbiddenException();
      const config = await policy(tx, p);
      if (!config.enabled || d.paused) return { state: 'paused' };
      if (!d.version || (session.mobileVersion && d.version !== session.mobileVersion))
        return { state: 'sync' };
      if (d.status === 'installing') return { state: d.status };
      const releases = await catalogue(tx, p);
      const eligible = releases.filter(
        (r) =>
          sameEdition(r.meta.version, d.version!) &&
          (d.channel !== 'stable' || r.meta.channel !== 'pilot'),
      );
      // Requesting approval records intent only. The owner still controls
      // assignments, retries, release channels and maintenance windows.
      const failed = ['failed', 'recovered'].includes(d.status);
      if (failed || !d.target || !d.job || d.target === d.version) {
        const candidate = failed
          ? eligible.find((r) => r.meta.version === d.target)?.meta.version
          : eligible.find((r) => rank(r.meta.version) > rank(d.version!))?.meta.version;
        if (!candidate) return { state: failed ? d.status : 'current' };
        if (!releases.some((r) => r.meta.version === d.version)) return { state: 'unavailable' };
        if (requestedVersion && requestedVersion !== candidate) invalid();
        const latest = await tx.auditLog.findFirst({
          where: { propertyId: p, targetId: id, action: { startsWith: 'win.update.' } },
          orderBy: { createdAt: 'desc' },
          select: { action: true, after: true },
        });
        const info = latest?.after as { version?: string; target?: string; reason?: string } | null;
        const pending =
          latest?.action === 'win.update.request' &&
          info?.version === d.version &&
          info.target === candidate;
        if (requestedVersion && !pending) {
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorType: 'staff',
              actorId: actor.id,
              action: 'win.update.request',
              targetType: 'staff_device',
              targetId: id,
              after: {
                name: d.name,
                version: d.version,
                target: candidate,
                ...(failed && info?.reason ? { reason: info.reason } : {}),
              },
            },
          });
        }
        return {
          state: failed ? d.status : 'approval',
          candidate,
          requested: pending || !!requestedVersion,
        };
      }
      const target = eligible.find((r) => r.meta.version === d.target);
      if (
        !target ||
        !releases.some((r) => r.meta.version === d.version) ||
        !(d.rollback ? d.previous === d.target : rank(d.target) > rank(d.version))
      )
        return { state: 'unavailable' };
      const gate = await readiness(tx, p, d, config);
      return {
        state: gate.ready ? 'ready' : gate.open ? 'shift' : 'scheduled',
        target: d.target,
        rollback: d.rollback,
        phase: d.status,
        ...details(id, d.job),
        notes: target.meta.notes,
        window: config.start + ' – ' + config.end + ' ' + gate.timeZone,
      };
    });
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async check(
    @Headers('authorization') header: string,
    @Body() body: unknown,
    @Headers('user-agent') agent?: string,
  ) {
    const first = await this.poll(header, body, agent);
    if (first.listener && (await first.listener)) return (await this.poll(header, body)).result;
    return first.result;
  }

  private async poll(header: string, body: unknown, agent?: string) {
    if (!/^Device [a-zA-Z0-9_-]{43}$/.test(header)) throw new ForbiddenException();
    const parsed = report.safeParse(body);
    if (!parsed.success) invalid();
    const b = parsed.data;
    let listener: Promise<boolean> | undefined;
    const result = await this.db.$transaction(async (tx) => {
      const { id, propertyId: p } = await device(tx, header);
      const [probe] =
        b.status === 'check'
          ? await tx.$queryRaw<
              { id: string }[]
            >`SELECT id FROM pos_diagnostic_requests WHERE "propertyId"=${p} AND "deviceId"=${id} AND "requestedAt">now()-interval '24 hours'`
          : [];
      const diagnostic = probe?.id;
      const d = (await fleet(tx, p)).find((d) => d.id === id)!;
      const config = await policy(tx, p);
      const idle = { seconds: config.minutes * 60, ...(diagnostic ? { diagnostic } : {}) };
      const observing = b.status === 'observe';
      if (
        observing &&
        (!d.job ||
          !d.target ||
          d.version !== b.version ||
          !config.enabled ||
          d.paused ||
          d.target === d.version ||
          ['installing', 'recovered', 'failed'].includes(d.status))
      )
        return { ready: false };
      if (b.job && b.job !== d.job) return idle;
      const finished = ['installed', 'rolled_back', 'recovered', 'failed'].includes(b.status);
      if (!observing && b.status !== 'check' && (!b.job || !d.target)) invalid();
      if (['installed', 'rolled_back'].includes(b.status) && b.version !== d.target) invalid();
      const changed = d.version !== b.version;
      let status = b.status === 'check' ? (changed ? 'idle' : d.status) : b.status;
      const cancelled = changed && b.status === 'check';
      if (finished && d.version && !sameEdition(d.version, b.version)) invalid();
      const previous = cancelled ? null : finished && changed ? d.version : d.previous;
      if (
        !finished &&
        !cancelled &&
        d.target &&
        d.job &&
        d.target !== b.version &&
        config.enabled &&
        !d.paused &&
        !['failed', 'recovered'].includes(d.status)
      ) {
        const releases = await catalogue(tx, p);
        const t = releases.find((r) => r.meta.version === d.target),
          r = releases.find((r) => r.meta.version === b.version);
        if (
          t &&
          r &&
          sameEdition(t.meta.version, r.meta.version) &&
          (d.channel !== 'stable' || t.meta.channel !== 'pilot') &&
          (d.rollback ? d.previous === d.target : rank(d.target) > rank(b.version))
        ) {
          const { ready, open } = await readiness(tx, p, d, config);
          if (observing) {
            if (b.job) observe(id, d.job, b.percent, b.blocker);
            return {
              force: d.force && config.rapid !== false,
              ready:
                ready &&
                !!d.seenAt &&
                Date.now() - d.seenAt.getTime() < 120000 &&
                ['waiting', 'staged', 'scheduled', 'open_shift', 'printing'].includes(d.status),
              job: d.job,
              target: d.target,
              sha256: t.meta.sha256,
              size: t.meta.size,
              phase: d.status,
              ...details(id, d.job),
            };
          }
          if (b.percent != null || b.blocker) observe(id, d.job, b.percent, b.blocker);
          if (!ready && ['staged', 'installing'].includes(status))
            status = open ? 'open_shift' : 'scheduled';
          await save();
          return {
            job: d.job,
            ready,
            diagnostic,
            target: t.envelope,
            recovery: r.envelope,
            rollback: d.rollback,
          };
        }
        if (observing) return { ready: false };
        status = 'failed';
      } else if (!finished && b.status !== 'check') return idle;
      await save();
      if (
        agent === 'HotelQRUpdater/1' &&
        b.status === 'check' &&
        !b.job &&
        !diagnostic &&
        config.enabled &&
        config.rapid !== false &&
        !d.paused
      ) {
        // Register under the device lock, before assignment can commit.
        listener = listen(id);
        return { seconds: 15 };
      }
      return idle;
      async function save() {
        if (finished || cancelled) hints.delete(id);
        await tx.$executeRaw`INSERT INTO pos_updates ("deviceId",version,status,"seenAt") VALUES (${id},${b.version},${status},now())
 ON CONFLICT ("deviceId") DO UPDATE SET version=EXCLUDED.version,status=EXCLUDED.status,"seenAt"=now(),previous=${previous ?? null},
 "changedAt"=CASE WHEN pos_updates.status<>EXCLUDED.status THEN now() ELSE pos_updates."changedAt" END,
 force_update=CASE WHEN ${finished || cancelled} THEN false ELSE pos_updates.force_update END,
 target=CASE WHEN ${cancelled} THEN NULL ELSE pos_updates.target END, job=CASE WHEN ${cancelled} THEN NULL ELSE pos_updates.job END`;
        if (changed || status !== d.status)
          await tx.auditLog.create({
            data: {
              actorType: 'device',
              actorId: id,
              propertyId: p,
              action: 'win.update.' + status,
              targetType: 'staff_device',
              targetId: id,
              after: {
                name: d.name,
                version: b.version,
                target: d.target,
                ...(status === 'failed' && b.reason ? { reason: b.reason } : {}),
              },
            },
          });
      }
    });
    return { listener, result };
  }
}
