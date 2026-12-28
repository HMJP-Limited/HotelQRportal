import { greetingRights, greetingTasks, type GreetingTask } from '@hotelqr/contracts';
import { contacts, enrollment, enroll, withdraw, publicOrigin } from './contacts.js';
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, PrismaClient, type GreetingCampaign } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { maskNotificationRecipient } from '../notification/notification-ledger.service.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { ReportMail, tokenHash } from '../reports/report-mail.js';
import { BrevoTracking } from '../reports/brevo-tracking.js';
import { compose, christmas, fingerprint, preview } from './design.js';
import {
  calendar,
  confirm,
  other,
  personal,
  profile,
  empty,
  occasionDay,
  recurring,
  schedule,
  draft,
  type Draft,
  type Details,
} from './calendar.js';

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new ConflictException(reason);
}
const address = (email: string) => tokenHash(email.trim().toLowerCase());
const eligible = (propertyId: string) => ({
  propertyId,
  staffDirectoryPropertyId: propertyId,
  status: { in: ['active', 'invited'] },
  isTestAccount: false,
  suspendedAt: null,
  deactivatedAt: null,
});
const aud = z.array(z.object({ id: z.string(), hash: z.string(), status: z.string() }));
const audit = (propertyId: string, actorId: string, targetId: string, action: string) => ({
  propertyId,
  actorId,
  targetId,
  action: 'greetings.' + action,
  actorType: 'staff',
  targetType: 'greeting',
});
export const mode = (pid: string) =>
  process.env.GREETINGS_PROPERTY_ID === pid
    ? (z.enum(['preview', 'test', 'live']).safeParse(process.env.GREETINGS_MODE).data ?? 'off')
    : 'off';
function reviewer() {
  return z.string().email().safeParse(process.env.GREETINGS_TEST_EMAIL).data || '';
}
function detail(row: { status: string; lastError: string | null }) {
  if (row.lastError === 'Brevo deferred delivery') return 'deferred';
  if (row.lastError?.endsWith('soft bounce')) return 'soft bounce';
  if (row.lastError?.endsWith('blocked')) return 'blocked';
  return row.status;
}
@Injectable()
export class GreetingsService {
  constructor(
    readonly db: PrismaClient,
    private permissions: ReportPermissions,
    private tracking: BrevoTracking,
    private mail: ReportMail,
    private crypto: ReportCrypto,
  ) {}
  async access(actor: StaffUserData, p: string, ...required: GreetingTask[]) {
    if (actor.lockedStation || actor.mcpGrantId) throw new ForbiddenException();
    const owner =
      actor.roles.some((r) => r.role === 'group_admin' && !r.outletId) &&
      !actor.roles.some((r) => r.role === 'director') &&
      (await this.permissions.ownerProperties(actor)).includes(p);
    const rights = owner ? greetingTasks : greetingRights(actor, p);
    if (!rights.length || required.some((t) => !rights.includes(t))) throw new ForbiddenException();
    if (mode(p) === 'off') throw new ForbiddenException('Greetings are disabled for this hotel');
    return { rights, owner };
  }
  async sync(actor: StaffUserData, p: string) {
    await this.access(actor, p, 'greetings.settings');
    const result = await this.tracking.sync(p);
    check(result, 'Verify the tracking connection.');
    await this.db.auditLog.create({ data: audit(p, actor.id, p, 'refresh') });
    return { error: result.error };
  }
  async exportResults(actor: StaffUserData, p: string) {
    await this.access(actor, p, 'greetings.export');
    await this.db.auditLog.create({ data: audit(p, actor.id, p, 'export') });
    return (await this.history(p)).map((r) => ({ ...r, userId: null }));
  }
  async context(propertyId: string) {
    const [hotel, ch] = await Promise.all([
      this.db.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: {
          name: true,
          timeZone: true,
          brandAssets: {
            where: { kind: { in: ['logo', 'logo_dark'] }, contentType: 'image/png' },
            select: { data: true, kind: true },
          },
        },
      }),
      this.db.reportEmailChannel.findUnique({ where: { propertyId } }),
    ]);
    const logo = hotel.brandAssets.find((a) => a.kind === 'logo')?.data,
      light = hotel.brandAssets.find((a) => a.kind === 'logo_dark')?.data;
    check(logo && light, 'Configure both hotel logos first');
    const website = z
      .string()
      .regex(/^[a-zA-Z0-9.-]+$/)
      .parse(process.env.GREETINGS_WEBSITE ?? 'www.ternopildew.com');
    return {
      brand: {
        name: hotel.name,
        logo,
        light,
        website,
        preferences: publicOrigin()
          ? publicOrigin() + '/greeting-preferences#' + propertyId
          : undefined,
      },
      zone: hotel.timeZone,
      ch,
    };
  }
  async enrollContact(actor: StaffUserData, p: string, input: z.infer<typeof enrollment>) {
    await this.access(actor, p, 'greetings.contacts', 'greetings.consent');
    return enroll(this.db, this.crypto, p, actor.id, input);
  }
  async removeContact(actor: StaffUserData, p: string, id: string) {
    await this.access(actor, p, 'greetings.consent');
    return withdraw(this.db, p, { actorId: actor.id, id });
  }
  async people(propertyId: string, onlyId?: string) {
    const [users, profiles, blocked] = await Promise.all([
      this.db.user.findMany({
        where: { ...eligible(propertyId), id: onlyId },
        select: { id: true, name: true, status: true, email: true },
        orderBy: { id: 'asc' },
      }),
      this.db.celebrationProfile.findMany({ where: { propertyId, userId: onlyId } }),
      this.blocked(propertyId),
    ]);
    return users.map((u) => {
      const rec = profiles.find((r) => r.userId === u.id);
      const prefs = rec
        ? profile.parse({
            ...JSON.parse(this.crypto.decrypt(rec.detailsEnc, propertyId + ':celebration:' + u.id)),
            revision: rec.revision,
          })
        : empty;
      const hash = address(u.email);
      return {
        ...u,
        hash,
        prefs,
        unavailable:
          prefs.optOut || blocked.has(hash) || !z.string().email().safeParse(u.email).success,
      };
    });
  }
  private async blocked(propertyId: string) {
    const [failures, previous] = await Promise.all([
      this.db.notificationDelivery.findMany({
        where: { propertyId, channel: 'email', status: { in: ['bounced', 'complained'] } },
        select: { recipientAddressHash: true },
      }),
      this.db.greetingDispatch.findMany({
        where: { propertyId, outcome: { in: ['bounced', 'complained'] } },
        select: { addressHash: true },
      }),
    ]);
    return new Set([
      ...previous.map((r) => r.addressHash),
      ...failures.map((r) => r.recipientAddressHash),
    ]);
  }
  private async external(propertyId: string, id?: string) {
    return contacts(this.db, this.crypto, propertyId, await this.blocked(propertyId), id);
  }
  async save(actor: StaffUserData, propertyId: string, userId: string, data: Details) {
    await this.access(actor, propertyId, 'greetings.staff');
    check(
      await this.db.user.count({ where: { ...eligible(propertyId), id: userId } }),
      'Staff member unavailable',
    );
    const detailsEnc = this.crypto.encrypt(
      JSON.stringify(data),
      propertyId + ':celebration:' + userId,
    );
    await this.db.$transaction(async (tx) => {
      if (data.revision)
        check(
          (
            await tx.celebrationProfile.updateMany({
              where: { propertyId, userId, revision: data.revision },
              data: { detailsEnc, revision: { increment: 1 } },
            })
          ).count,
          'Profile changed. Refresh first.',
        );
      else await tx.celebrationProfile.create({ data: { propertyId, userId, detailsEnc } });
      await tx.auditLog.create({ data: audit(propertyId, actor.id, userId, 'profile') });
    });
    return { saved: true };
  }
  async dashboard(actor: StaffUserData, propertyId: string) {
    const { rights, owner } = await this.access(actor, propertyId);
    const can = (key: GreetingTask) => rights.includes(key);
    const work = rights.some((t) =>
      [
        'greetings.create',
        'greetings.edit',
        'greetings.templates',
        'greetings.test',
        'greetings.approve',
        'greetings.schedule',
        'greetings.control',
        'greetings.automation',
      ].includes(t),
    );
    const reporting = can('greetings.reports') || can('greetings.export');
    const { zone, ch } = await this.context(propertyId);
    const today = Temporal.Now.plainDateISO(zone);
    const people = can('greetings.staff') ? await this.people(propertyId) : [];
    const guests =
      can('greetings.contacts') || can('greetings.consent') ? await this.external(propertyId) : [];
    const directory = [...people, ...guests];
    const campaigns =
      work || reporting
        ? await this.db.greetingCampaign.findMany({
            where: { propertyId },
            orderBy: { createdAt: 'desc' },
          })
        : [];
    const results = work || can('greetings.reports') ? await this.history(propertyId) : [];
    return {
      rights,
      mode: mode(propertyId),
      reviewer: can('greetings.test') || can('greetings.settings') ? reviewer() : '',
      zone,
      today: String(today),
      sender: can('greetings.settings') ? ch?.fromEmail : undefined,
      tracking: await this.tracking.ready(propertyId),
      calendar: [calendar(today.year), calendar(today.year + 1)],
      confirm,
      personal,
      other,
      christmas,
      guestLinksReady: !!publicOrigin(),
      contacts: guests.map(
        ({ id, name, email, status, unavailable, evidence, memberCode, grantedAt }) => ({
          id,
          name,
          email: can('greetings.contacts') ? email : maskNotificationRecipient(email),
          status,
          unavailable,
          evidence: can('greetings.consent') ? evidence : undefined,
          memberCode: can('greetings.contacts') ? memberCode : undefined,
          grantedAt,
        }),
      ),
      staff: people.map(({ id, name, email, status, prefs, unavailable }) => ({
        id,
        name,
        email,
        status,
        prefs,
        unavailable,
        upcoming:
          status === 'active' && !unavailable
            ? personal.flatMap((kind) =>
                [today.year, today.year + 1]
                  .map((y) => occasionDay(kind, prefs, y))
                  .filter(
                    (date) => date >= String(today) && date <= String(today.add({ days: 30 })),
                  )
                  .map((date) => ({ date, kind })),
              )
            : [],
      })),
      campaigns: campaigns.map((c) => {
        const content = draft.parse(c.content),
          audience = aud.parse(c.audience);
        const visible =
          content.audienceType === 'staff' ? can('greetings.staff') : can('greetings.contacts');
        return {
          id: c.id,
          status: c.status,
          canApprove: owner || c.createdBy !== actor.id,
          content: work
            ? { ...content, exclude: visible ? content.exclude : [] }
            : { occasion: c.occasion, audienceType: content.audienceType, subject: c.occasion },
          count: audience.length,
          audience:
            !work || !visible
              ? []
              : audience.map((a) => ({
                  id: a.id,
                  status: a.status,
                  changed: !directory.some(
                    (u) =>
                      u.id === a.id && a.hash === u.hash && !u.unavailable && u.status === a.status,
                  ),
                })),
          test: results.find((r) => r.id === c.testId)?.status,
        };
      }),
      results: can('greetings.reports') ? results.map((r) => ({ ...r, userId: null })) : [],
    };
  }
  async history(propertyId: string) {
    const records = await this.db.greetingDispatch.findMany({
      where: { propertyId },
      orderBy: { createdAt: 'desc' },
    });
    const ledger = await this.db.notificationDelivery.findMany({
      where: {
        propertyId,
        event: { in: ['staff.greeting', 'guest.greeting', 'system.greeting_test'] },
      },
      select: { id: true, status: true, recipientLabel: true, lastError: true },
    });
    const byId = new Map(ledger.map((l) => [l.id, l]));
    return records.map(({ id, userId, createdAt, campaignId, test, outcome, detail: reason }) => {
      const r = byId.get(id);
      return {
        id,
        userId,
        createdAt,
        campaignId,
        test,
        recipient: r?.recipientLabel,
        status: detail(r ?? { status: outcome, lastError: reason }),
      };
    });
  }
  async create(
    actor: StaffUserData,
    propertyId: string,
    input: Draft,
    onlyPreview = false,
    source?: string,
  ) {
    const template = source === 'template';
    const { rights } = await this.access(
      actor,
      propertyId,
      ...(onlyPreview
        ? []
        : ([
            template ? 'greetings.templates' : source ? 'greetings.edit' : 'greetings.create',
          ] as GreetingTask[])),
    );
    if (
      !rights.some((t) => ['greetings.create', 'greetings.edit', 'greetings.templates'].includes(t))
    )
      throw new ForbiddenException();
    if (template) input = { ...input, exclude: [], includeInvited: false };
    if (!onlyPreview && !template) {
      if (recurring(input.occasion) && !rights.includes('greetings.automation'))
        throw new ForbiddenException();
      if (confirm.includes(input.occasion) && !rights.includes('greetings.calendar'))
        throw new ForbiddenException();
      if (
        input.exclude.length &&
        !rights.includes(input.audienceType === 'staff' ? 'greetings.staff' : 'greetings.contacts')
      )
        throw new ForbiddenException();
      if (source) {
        const prior = await this.db.greetingCampaign.findFirst({
          where: { propertyId, id: source },
        });
        check(prior && prior.status !== 'template', 'Campaign unavailable');
        const original = draft.parse(prior.content);
        check(
          original.audienceType === input.audienceType && original.occasion === input.occasion,
          'Create a new campaign to change the audience type or occasion.',
        );
        if (
          !rights.includes(
            input.audienceType === 'staff' ? 'greetings.staff' : 'greetings.contacts',
          )
        )
          input = { ...input, exclude: original.exclude };
      }
    }
    const { brand, zone, ch } = await this.context(propertyId);
    const scheduledAt = schedule(input, zone);
    const mail = compose(input, brand);
    if (onlyPreview) return { html: preview(mail) };
    const seen = new Set<string>();
    const external = input.audienceType !== 'staff';
    check(
      !external || brand.preferences,
      'Configure the public guest website for unsubscribe links first.',
    );
    const audience = template
      ? []
      : (external ? await this.external(propertyId) : await this.people(propertyId))
          .filter((u) => {
            if (
              u.unavailable ||
              input.exclude.includes(u.id) ||
              (external
                ? input.audienceType === 'loyalty' && u.status !== 'loyalty'
                : u.status !== 'active' && !input.includeInvited) ||
              seen.has(u.hash)
            )
              return false;
            seen.add(u.hash);
            return true;
          })
          .map(({ id, hash, status }) => ({ id, hash, status }));
    check(
      template || recurring(input.occasion) || audience.length,
      'No eligible recipients selected',
    );
    const id = randomUUID();
    await this.db.$transaction([
      this.db.greetingCampaign.create({
        data: {
          id,
          propertyId,
          status: template ? 'template' : 'draft',
          createdBy: actor.id,
          zone,
          scheduledAt,
          localDate: input.localDate,
          localTime: input.localTime,
          occasion: input.occasion,
          content: input,
          audience: recurring(input.occasion) ? [] : audience,
          fingerprint: fingerprint(
            mail,
            ch?.revision ?? -1,
            reviewer(),
            external ? brand.preferences : undefined,
          ),
        },
      }),
      this.db.auditLog.create({
        data: audit(
          propertyId,
          actor.id,
          id,
          template ? 'template' : source ? 'revision' : 'draft',
        ),
      }),
    ]);
    return { id };
  }
  private async verified(c: GreetingCampaign) {
    const { brand, ch, zone } = await this.context(c.propertyId);
    check(
      ch?.enabled &&
        ch.provider === 'smtp' &&
        ch.testedAt &&
        ch.revision === ch.testedRevision &&
        reviewer(),
      'Verify SMTP and configure the test address',
    );
    const input = draft.parse(c.content),
      mail = compose(input, brand);
    check(
      (input.audienceType === 'staff' || !!brand.preferences) &&
        zone === c.zone &&
        fingerprint(
          mail,
          ch.revision,
          reviewer(),
          input.audienceType === 'staff' ? undefined : brand.preferences,
        ) === c.fingerprint,
      'Brand, timezone, reviewer or channel changed. Create a new draft.',
    );
    check(await this.tracking.ready(c.propertyId), 'Connect and sync Brevo tracking first');
    return { ch, brand, input, mail };
  }
  async action(
    actor: StaffUserData,
    propertyId: string,
    id: string,
    action: 'schedule' | 'test' | 'approve' | 'cancel' | 'pause' | 'resume' | 'view',
  ) {
    const { rights, owner } = await this.access(actor, propertyId);
    if (
      action === 'view'
        ? !rights.some((t) =>
            [
              'greetings.create',
              'greetings.edit',
              'greetings.templates',
              'greetings.approve',
              'greetings.test',
              'greetings.schedule',
              'greetings.control',
              'greetings.automation',
            ].includes(t),
          )
        : !rights.includes(
            action === 'test'
              ? 'greetings.test'
              : action === 'approve'
                ? 'greetings.approve'
                : action === 'schedule'
                  ? 'greetings.schedule'
                  : 'greetings.control',
          )
    )
      throw new ForbiddenException();
    const c = await this.db.greetingCampaign.findFirst({ where: { id, propertyId } });
    check(c, 'Campaign unavailable');
    if (action === 'view')
      return {
        html: preview(compose(draft.parse(c.content), (await this.context(propertyId)).brand)),
      };
    if (
      c.status === 'template' ||
      (action === 'approve' && !owner && actor.id === c.createdBy) ||
      (recurring(c.occasion) &&
        ['approve', 'schedule', 'resume'].includes(action) &&
        !rights.includes('greetings.automation'))
    )
      throw new ForbiddenException();
    const transition = async (data: Prisma.GreetingCampaignUpdateManyMutationInput) =>
      this.db.$transaction(async (tx) => {
        if (data.status === 'scheduled' && recurring(c.occasion)) {
          await tx.$queryRaw`SELECT id FROM properties WHERE id=${propertyId} FOR UPDATE`;
          check(
            !(await tx.greetingCampaign.count({
              where: { propertyId, occasion: c.occasion, status: 'scheduled', id: { not: c.id } },
            })),
            'Pause the existing annual rule before replacing it.',
          );
        }
        check(
          (
            await tx.greetingCampaign.updateMany({
              where: { propertyId, id, status: c.status, updatedAt: c.updatedAt },
              data,
            })
          ).count,
          'Refresh the campaign',
        );
        await tx.auditLog.create({ data: audit(propertyId, actor.id, id, action) });
      });
    if (action === 'cancel' || action === 'pause') {
      check(
        !['complete', 'expired', 'cancelled'].includes(c.status) &&
          (action === 'cancel' || c.status === 'scheduled'),
        'Invalid transition',
      );
      await transition({ status: action === 'cancel' ? 'cancelled' : 'paused' });
      return { ok: true };
    }
    const { mail, ch } = await this.verified(c);
    if (action === 'test') {
      check(
        ['test', 'live'].includes(mode(propertyId)) && c.status === 'draft',
        'Testing is disabled or already requested',
      );
      const testId = randomUUID();
      await transition({ status: 'testing', testId });
      await this.deliver(
        c,
        testId,
        reviewer(),
        null,
        { ...mail, subject: '[Test] ' + mail.subject },
        ch,
        testId,
      );
    } else {
      check(
        mode(propertyId) === 'live' &&
          c.testId &&
          c.status ===
            (action === 'approve' ? 'testing' : action === 'schedule' ? 'approved' : 'paused'),
        'Test and review the email before approval',
      );
      check(
        await this.db.greetingDispatch.count({
          where: {
            id: c.testId,
            propertyId,
            campaignId: c.id,
            test: true,
            outcome: 'delivered',
            addressHash: address(reviewer()),
          },
        }),
        'Wait for the delivered test receipt',
      );
      check(
        recurring(c.occasion) || c.scheduledAt.getTime() + 3600000 > Date.now(),
        'Delivery window has expired',
      );
      await transition({
        status:
          action === 'approve' && !rights.includes('greetings.schedule') ? 'approved' : 'scheduled',
        ...(action === 'approve' ? { approvedBy: actor.id } : {}),
      });
    }
    return { ok: true };
  }
  private async deliver(
    c: GreetingCampaign,
    id: string,
    to: string,
    userId: string | null,
    mail: ReturnType<typeof compose>,
    ch: NonNullable<Awaited<ReturnType<GreetingsService['context']>>['ch']>,
    key: string,
  ) {
    const propertyId = c.propertyId,
      test = !userId,
      now = Date.now();
    const messageId = '<hotelqr-greeting-' + id + '@' + ch.fromEmail.split('@')[1] + '>';
    const claimed = await this.db.$transaction(async (tx) => {
      if (
        !(await tx.greetingCampaign.count({
          where: { id: c.id, propertyId, status: test ? 'testing' : 'scheduled' },
        }))
      )
        return false;
      if (userId && draft.parse(c.content).audienceType !== 'staff') {
        const current = await tx.greetingContact.findFirst({
          where: { propertyId, id: userId, addressHash: address(to), withdrawnAt: null },
          select: { id: true },
        });
        if (!current) return false;
      }
      const claim = await tx.greetingDispatch.createMany({
        data: [{ id, propertyId, userId, campaignId: c.id, addressHash: address(to), test, key }],
        skipDuplicates: true,
      });
      if (!claim.count) return false;
      await tx.notificationDelivery.create({
        data: {
          id,
          propertyId,
          dedupKey: 'greeting:' + id,
          channel: 'email',
          event: test
            ? 'system.greeting_test'
            : draft.parse(c.content).audienceType === 'staff'
              ? 'staff.greeting'
              : 'guest.greeting',
          recipientKind: 'system',
          recipientLabel: maskNotificationRecipient(to),
          recipientAddressHash: address(to),
          provider: 'smtp',
          providerMessageId: messageId,
          status: 'sending',
          attempts: 1,
          leaseUntil: new Date(now + 180000),
          expiresAt: new Date(now + 3600000),
          contentExpiresAt: new Date(now),
          history: { create: { propertyId, number: 1, status: 'sending', provider: 'smtp' } },
        },
      });
      return true;
    });
    if (!claimed) {
      if (
        !test &&
        (await this.db.greetingDispatch.count({ where: { propertyId, key } })) &&
        !(await this.db.greetingDispatch.count({ where: { propertyId, campaignId: c.id, key } }))
      )
        await this.db.greetingDispatch.createMany({
          data: [
            {
              id: randomUUID(),
              propertyId,
              campaignId: c.id,
              key: 'duplicate:' + c.id + ':' + key,
              userId,
              addressHash: address(to),
              test: false,
              outcome: 'duplicate suppressed',
            },
          ],
          skipDuplicates: true,
        });
      return;
    }
    let status = 'unknown',
      reference = messageId;
    try {
      const transport = await this.mail.transporter(ch);
      try {
        const result = await transport.sendMail({
          ...mail,
          from: { name: ch.fromName, address: ch.fromEmail },
          to: { name: '', address: to },
          messageId,
        });
        if (result.accepted?.length === 1) {
          status = 'accepted';
          reference = String(result.messageId || messageId);
        } else status = 'failed';
      } finally {
        transport.close();
      }
    } catch (err) {
      if ((err as { responseCode?: number }).responseCode) status = 'failed';
    }
    await this.db.$transaction([
      this.db.notificationDelivery.updateMany({
        where: { id, propertyId, status: 'sending' },
        data: { status, providerMessageId: reference, leaseUntil: null },
      }),
      this.db.notificationAttempt.updateMany({
        where: { deliveryId: id, propertyId, status: 'sending' },
        data: { status, providerMessageId: reference, completedAt: new Date() },
      }),
    ]);
  }
  async dispatch(c: GreetingCampaign, now = new Date()) {
    const p = c.propertyId,
      rule = recurring(c.occasion);
    if (mode(p) !== 'live' || c.status !== 'scheduled' || !c.approvedBy || now < c.scheduledAt)
      return;
    const current = Temporal.Instant.fromEpochMilliseconds(+now).toZonedDateTimeISO(c.zone);
    const date = current.toPlainDate();
    const due = rule
      ? date.toZonedDateTime({ timeZone: c.zone, plainTime: c.localTime }).epochMilliseconds
      : +c.scheduledAt;
    const change = async (status: string) =>
      this.db.greetingCampaign.updateMany({
        where: { id: c.id, status: 'scheduled', propertyId: p },
        data: { status },
      });
    if (+now < due) return;
    if (+now >= due + 3600000 || (!rule && String(date) !== c.localDate)) {
      if (!rule) await change('expired');
      return;
    }
    const { ch, input, brand } = await this.verified(c);
    check(
      c.testId &&
        (await this.db.greetingDispatch.count({
          where: {
            id: c.testId,
            propertyId: p,
            campaignId: c.id,
            test: true,
            outcome: 'delivered',
          },
        })),
      'Test receipt missing or withdrawn',
    );
    const audience = aud.parse(c.audience);
    const list = rule
      ? (await this.people(p))
          .filter(
            (u) =>
              u.status === 'active' && occasionDay(c.occasion, u.prefs, date.year) === String(date),
          )
          .map((u) => ({ id: u.id, status: u.status, hash: u.hash }))
      : audience;
    for (const a of list) {
      if (
        !(await this.db.greetingCampaign.count({
          where: { id: c.id, status: 'scheduled', propertyId: p },
        }))
      )
        return;
      const person = (
        input.audienceType === 'staff' ? await this.people(p, a.id) : await this.external(p, a.id)
      ).find((u) => u.id === a.id && u.hash === a.hash && u.status === a.status && !u.unavailable);
      if (!person || input.exclude.includes(a.id)) {
        if (!rule)
          await this.db.greetingDispatch.createMany({
            data: [
              {
                id: randomUUID(),
                propertyId: p,
                campaignId: c.id,
                key: 'skip:' + c.id + ':' + a.id,
                userId: a.id,
                addressHash: a.hash,
                test: false,
                outcome: 'skipped',
              },
            ],
            skipDuplicates: true,
          });
        continue;
      }
      if (rule && occasionDay(c.occasion, person.prefs, date.year) !== String(date)) continue;
      const first = person.prefs.preferred || person.name.trim().split(/\s+/)[0] || 'Colleague';
      const years = person.prefs.start ? date.year - Number(person.prefs.start.slice(0, 4)) : 0;
      const message = compose(
        input,
        brand,
        first,
        date.year,
        years,
        'token' in person && typeof person.token === 'string' ? person.token : undefined,
      );
      const key = tokenHash(
        JSON.stringify([
          c.occasion,
          c.occasion === 'Custom' ? input.subject : '',
          rule ? date.year : c.localDate,
          rule ? a.id : a.hash,
        ]),
      );
      await this.deliver(c, randomUUID(), person.email, a.id, message, ch, key);
    }
    if (!rule) await change('complete');
  }
}
