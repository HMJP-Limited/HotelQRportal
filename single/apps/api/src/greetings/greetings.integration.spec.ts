import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { customGroups, groupEdit } from '../staff/custom-groups.js';
import { saveTasks, taskEdit } from '../staff/tasks.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ReportCrypto } from '../reports/report-storage.js';
import { ReportPermissions } from '../reports/report-permissions.js';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { GreetingsService } from './greetings.service.js';
import { draft, empty } from './calendar.js';
import { christmas } from './design.js';
const db = new TenantPrismaClient(),
  p = randomUUID(),
  owner = {
    id: randomUUID(),
    name: 'Owner',
    email: 'owner@example.test',
    propertyId: p,
    roles: [{ role: 'group_admin', propertyId: p }],
  };
const test = 'review@example.test',
  sent = vi.fn(async (msg: { to: { address: string }; messageId: string }) => ({
    accepted: [msg.to.address],
    messageId: msg.messageId,
  })),
  tracking = { ready: vi.fn(async () => true) };
const svc = new GreetingsService(
  db,
  new ReportPermissions(db),
  tracking as never,
  { transporter: async () => ({ sendMail: sent, close: () => {} }) } as never,
  new ReportCrypto(new ConfigService({ nodeEnv: 'test' })),
);
const d = draft.parse({
  ...christmas,
  occasion: 'Christmas',
  localDate: '2030-12-25',
  localTime: '08:00',
  confirmed: false,
  includeInvited: true,
  design: 2,
});
const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const staff = (i: number, status = 'active') => ({
  id: ids[i],
  propertyId: p,
  staffDirectoryPropertyId: p,
  department: 'Reception',
  name: 'Person ' + i,
  status,
  email: ids[i] + '@example.test',
  isTestAccount: i === 2,
});
const get = (id: string) => db.greetingCampaign.findUniqueOrThrow({ where: { id } });
const create = async (input = d) => (await svc.create(owner, p, input)).id!;
async function tested(id: string) {
  await svc.action(owner, p, id, 'test');
  const row = await get(id);
  await db.notificationDelivery.update({
    where: { id: row.testId! },
    data: { status: 'delivered' },
  });
}
const scope = (fn: () => Promise<void>) => runWithTenantScope([p], fn);
beforeAll(async () => {
  if (!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) throw Error('Test DB only');
  vi.stubEnv('GREETINGS_MODE', 'live');
  vi.stubEnv('GREETINGS_PROPERTY_ID', p);
  vi.stubEnv('GREETINGS_TEST_EMAIL', test);
  vi.stubEnv('GREETINGS_GUEST_ORIGIN', 'https://guests.example.test');
  await db.property.create({ data: { id: p, name: 'Hotel' } });
  await db.staffDepartment.create({ data: { propertyId: p, name: 'Reception' } });
  await db.user.createMany({
    data: [staff(0), staff(1, 'invited'), staff(2), staff(3, 'suspended')],
  });
  await db.brandAsset.createMany({
    data: ['logo', 'logo_dark'].map((kind) => ({
      propertyId: p,
      kind,
      sha256: '1'.repeat(64),
      data: Buffer.from('art'),
      width: 3,
      height: 1,
      contentType: 'image/png',
      fileName: 'logo.png',
      sizeBytes: 3,
    })),
  });
  await db.reportEmailChannel.create({
    data: {
      propertyId: p,
      host: 'smtp-relay.brevo.com',
      fromEmail: 'hotel@example.test',
      enabled: true,
      revision: 1,
      testedRevision: 1,
      testedAt: new Date(),
    },
  });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await db.$disconnect();
});
it('denies unprivileged access and other properties', () =>
  scope(async () => {
    await expect(svc.dashboard({ ...owner, roles: [] }, p)).rejects.toThrow();
    await expect(svc.dashboard(owner, randomUUID())).rejects.toThrow();
    const data = await svc.dashboard(owner, p);
    expect(data.staff).toHaveLength(2);
  }));
it('limits delegated cards, directory, templates, revisions, approval and scheduling', () =>
  scope(async () => {
    const person = (...tasks: import('@hotelqr/contracts').GreetingTask[]) => ({
      ...owner,
      id: randomUUID(),
      roles: [{ propertyId: p, role: 'security' }],
      grants: [{ propertyId: p, tasks }],
    });
    const card = person('greetings.cards');
    const data = await svc.dashboard(card, p);
    expect(data).toMatchObject({
      staff: [],
      contacts: [],
      results: [],
      campaigns: [],
      reviewer: '',
    });
    await expect(svc.dashboard({ ...card, lockedStation: 'bar' }, p)).rejects.toMatchObject({
      status: 403,
    });
    await expect(svc.dashboard(card, randomUUID())).rejects.toMatchObject({ status: 403 });
    await expect(svc.create(card, p, d)).rejects.toMatchObject({ status: 403 });
    await expect(svc.exportResults(card, p)).rejects.toMatchObject({ status: 403 });
    await expect(svc.sync(card, p)).rejects.toMatchObject({ status: 403 });
    const template = (await svc.create(person('greetings.templates'), p, d, false, 'template')).id!;
    expect(await get(template)).toMatchObject({ audience: [], status: 'template' });
    await expect(svc.action(owner, p, template, 'test')).rejects.toThrow();
    const author = person('greetings.create', 'greetings.approve');
    const id = (await svc.create(author, p, d)).id!;
    const editor = person('greetings.edit');
    await expect(svc.create(editor, p, d)).rejects.toThrow();
    const revised = (await svc.create(editor, p, d, false, id)).id!;
    expect(revised).not.toBe(id);
    await expect(svc.action(author, p, id, 'test')).rejects.toThrow();
    await tested(id);
    await expect(svc.action(author, p, id, 'approve')).rejects.toMatchObject({ status: 403 });
    const reviewer = person('greetings.approve');
    await svc.action(reviewer, p, id, 'approve');
    expect((await get(id)).status).toBe('approved');
    await expect(svc.action(reviewer, p, id, 'schedule')).rejects.toThrow();
    await svc.action(person('greetings.schedule'), p, id, 'schedule');
    expect(await get(id)).toMatchObject({ status: 'scheduled', approvedBy: reviewer.id });
    const report = await svc.dashboard(person('greetings.reports'), p);
    expect(report.staff).toHaveLength(0);
    expect(report.results.every((r) => !r.userId)).toBe(true);
    expect(report.campaigns.every((c) => !c.audience.length)).toBe(true);
    await svc.action(person('greetings.control'), p, id, 'cancel');
    sent.mockClear();
  }));
it('requires explicit enablement, tracking and a delivered test', () =>
  scope(async () => {
    const id = await create();
    vi.stubEnv('GREETINGS_MODE', 'preview');
    await expect(svc.action(owner, p, id, 'test')).rejects.toThrow();
    vi.stubEnv('GREETINGS_MODE', 'test');
    tracking.ready.mockResolvedValueOnce(false);
    await expect(svc.action(owner, p, id, 'test')).rejects.toThrow();
    await svc.action(owner, p, id, 'test');
    expect(sent.mock.calls.at(-1)?.[0].to.address).toBe(test);
    await expect(svc.action(owner, p, id, 'approve')).rejects.toThrow();
    vi.stubEnv('GREETINGS_MODE', 'live');
    await expect(svc.action(owner, p, id, 'approve')).rejects.toThrow();
    await svc.action(owner, p, id, 'cancel');
    await expect(svc.action(owner, p, id, 'approve')).rejects.toThrow();
  }));
it('freezes the audience and checks it again, handles pause and concurrent workers', () =>
  scope(async () => {
    const id = await create();
    expect((await get(id)).audience).toHaveLength(2);
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    const row = await get(id);
    await svc.action(owner, p, id, 'pause');
    sent.mockClear();
    await svc.dispatch(row, row.scheduledAt);
    expect(sent).not.toHaveBeenCalled();
    await svc.action(owner, p, id, 'resume');
    await db.user.update({ where: { id: ids[1] }, data: { status: 'deactivated' } });
    const ready = await get(id);
    await Promise.all([svc.dispatch(ready, row.scheduledAt), svc.dispatch(ready, row.scheduledAt)]);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0].to.address).toBe(staff(0).email);
    expect((await get(id)).status).toBe('complete');
  }));
it('expires stale schedules without SMTP', () =>
  scope(async () => {
    const id = await create();
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    const c = await get(id);
    sent.mockClear();
    await svc.dispatch(c, new Date(+c.scheduledAt + 3600000));
    expect(sent).not.toHaveBeenCalled();
    expect((await get(id)).status).toBe('expired');
  }));
it('encrypts staff preferences, recognises annual consent and deduplicates each year', () =>
  scope(async () => {
    const pref = { ...empty, preferred: 'Adele', birthday: '12-25', birthdayOptIn: true };
    await svc.save(owner, p, ids[0], pref);
    const row = await db.celebrationProfile.findFirstOrThrow({ where: { propertyId: p } });
    expect(row.detailsEnc).not.toContain('Adele');
    await expect(svc.save(owner, p, ids[0], { ...pref, revision: 3 })).rejects.toThrow();
    const id = await create({
      ...d,
      subject: 'Happy birthday {{first_name}}',
      occasion: 'Birthday',
      includeInvited: false,
      design: 0,
    });
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    const c = await get(id);
    sent.mockClear();
    await svc.dispatch(c, c.scheduledAt);
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toMatchObject({ subject: 'Happy birthday Adele' });
    await svc.save(owner, p, ids[0], { ...pref, revision: 1, optOut: true });
    await svc.dispatch(c, new Date('2031-12-25T07:00:00Z'));
    expect(sent).toHaveBeenCalledTimes(1);
  }));
it('sends one annual anniversary per year and prevents competing rules', () =>
  scope(async () => {
    await svc.save(owner, p, ids[0], {
      ...empty,
      revision: 2,
      start: '2028-12-25',
      anniversaryOptIn: true,
    });
    const input = {
      ...d,
      design: 0,
      includeInvited: false,
      occasion: 'Work anniversary',
      subject: 'Celebrating {{years_of_service}} years',
    };
    const id = await create(input);
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    const another = await create(input);
    await tested(another);
    await expect(svc.action(owner, p, another, 'approve')).rejects.toThrow('Pause');
    const c = await get(id);
    sent.mockClear();
    await svc.dispatch(c, c.scheduledAt);
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toMatchObject({ subject: 'Celebrating 2 years' });
    await db.notificationDelivery.deleteMany({ where: { propertyId: p, id: c.testId! } });
    await svc.dispatch(c, new Date('2031-12-25T07:01:00Z'));
    expect(sent).toHaveBeenCalledTimes(2);
  }));
it('rejects stale sender settings and no longer sends after an address change', () =>
  scope(async () => {
    const id = await create({ ...d, occasion: 'Custom', design: 0 });
    await tested(id);
    await db.reportEmailChannel.update({
      where: { propertyId: p },
      data: { revision: 3, testedRevision: 3 },
    });
    await expect(svc.action(owner, p, id, 'approve')).rejects.toThrow('changed');
    const fresh = await create({ ...d, occasion: 'Custom', design: 0 });
    await tested(fresh);
    await svc.action(owner, p, fresh, 'approve');
    await db.user.update({
      where: { id: ids[0] },
      data: { email: randomUUID() + '@example.test' },
    });
    const c = await get(fresh);
    sent.mockClear();
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).not.toHaveBeenCalled();
    expect(
      (await svc.history(p)).some((x) => x.campaignId === fresh && x.status === 'skipped'),
    ).toBe(true);
  }));
it('keeps ambiguous SMTP results out of automatic retries', () =>
  scope(async () => {
    const id = await create({ ...d, occasion: 'Staff recognition', design: 0 });
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    const c = await get(id);
    sent.mockClear();
    sent.mockRejectedValueOnce(Error('lost connection'));
    await svc.dispatch(c, c.scheduledAt);
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).toHaveBeenCalledTimes(1);
    expect((await svc.history(p)).some((x) => x.campaignId === id && x.status === 'unknown')).toBe(
      true,
    );
  }));
it('separates guest permission from staff, protects preferences and honors link withdrawals', () =>
  scope(async () => {
    vi.stubEnv('GREETINGS_GUEST_ORIGIN', 'https://guests.example.test');
    const input = {
      name: 'Visitor',
      email: 'Guest@example.test',
      memberCode: '',
      evidence: 'Front desk signed register 17',
      permission: true as const,
    };
    await expect(svc.enrollContact({ ...owner, roles: [] }, p, input)).rejects.toThrow();
    await expect(
      svc.enrollContact(owner, p, { ...input, permission: false as never }),
    ).rejects.toThrow();
    const { id } = await svc.enrollContact(owner, p, input);
    await expect(
      svc.enrollContact(owner, p, { ...input, email: 'guest@example.test' }),
    ).rejects.toThrow();
    const contact = await db.greetingContact.findFirstOrThrow({ where: { propertyId: p, id } });
    expect(contact.detailsEnc).not.toContain('guest@example.test');
    const config = { ...d, includeInvited: false, audienceType: 'guests' as const };
    vi.stubEnv('GREETINGS_GUEST_ORIGIN', 'http://invalid.example.test');
    await expect(create(config)).rejects.toThrow(/public guest website/);
    vi.stubEnv('GREETINGS_GUEST_ORIGIN', 'https://guests.example.test');
    const campaign = await create(config);
    expect((await get(campaign)).audience).toHaveLength(1);
    await tested(campaign);
    await svc.action(owner, p, campaign, 'approve');
    const c = await get(campaign);
    sent.mockClear();
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).toHaveBeenCalledTimes(1);
    const message = sent.mock.calls[0][0] as unknown as {
      html: string;
      text: string;
      to: { address: string };
    };
    expect(message.to.address).toBe('guest@example.test');
    const dispatch = await db.greetingDispatch.findFirstOrThrow({
      where: { propertyId: p, campaignId: campaign, test: false },
    });
    expect(dispatch.outcome).toBe('accepted');
    await db.notificationDelivery.updateMany({
      where: { propertyId: p, id: dispatch.id, event: 'guest.greeting' },
      data: { status: 'delivered' },
    });
    expect(
      (await db.greetingDispatch.findFirstOrThrow({ where: { propertyId: p, id: dispatch.id } }))
        .outcome,
    ).toBe('delivered');

    const token = message.text.split('#' + p + '.')[1];
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(message.html).toContain(
      'https://guests.example.test/greeting-preferences#' + p + '.' + token,
    );
    expect(JSON.stringify(await svc.dashboard(owner, p))).not.toContain(token);
    const { withdraw } = await import('./contacts.js');
    await expect(withdraw(db, p, { token: 'a'.repeat(43) })).rejects.toThrow();
    await withdraw(db, p, { token });
    await withdraw(db, p, { token });
    expect(
      (await db.greetingContact.findFirstOrThrow({ where: { propertyId: p, id } })).detailsEnc,
    ).toBeNull();
    await expect(create(config)).rejects.toThrow();
    await expect(svc.enrollContact(owner, p, input)).rejects.toThrow();
  }));
it('excludes loyalty members who leave and guests who withdraw after approval', () =>
  scope(async () => {
    const input = {
      name: 'Member',
      email: 'member@example.test',
      memberCode: 'GOLD123',
      evidence: 'Signed request 18',
      permission: true as const,
    };
    await expect(svc.enrollContact(owner, p, input)).rejects.toThrow();
    const member = await db.loyaltyAccount.create({
      data: { propertyId: p, memberCode: input.memberCode, name: input.name, pinHash: 'fixture' },
    });
    await svc.enrollContact(owner, p, input);
    const ordinary = await svc.enrollContact(owner, p, {
      ...input,
      email: 'visitor@example.test',
      memberCode: '',
    });
    const config = { ...d, includeInvited: false, audienceType: 'loyalty' as const };
    expect((await get(await create(config))).audience).toHaveLength(1);
    const id = await create({ ...config, audienceType: 'guests' });
    expect((await get(id)).audience).toHaveLength(2);
    await tested(id);
    await svc.action(owner, p, id, 'approve');
    await svc.removeContact(owner, p, ordinary.id);
    await db.loyaltyAccount.updateMany({
      where: { id: member.id, propertyId: p },
      data: { status: 'inactive' },
    });
    sent.mockClear();
    const c = await get(id);
    await svc.dispatch(c, c.scheduledAt);
    expect(sent).not.toHaveBeenCalled();
    expect(
      (await svc.history(p)).filter((r) => r.campaignId === id && r.status === 'skipped'),
    ).toHaveLength(2);
  }));
it('reloads group and individual grants for each authenticated Greetings request', () =>
  scope(async () => {
    const assignmentId = randomUUID(),
      userId = randomUUID();
    for (const [id, role] of [
      [owner.id, 'group_admin'],
      [userId, 'security'],
    ] as const)
      await db.user.create({
        data: {
          id,
          propertyId: p,
          name: role,
          email: id + '@example.test',
          roleAssignments: {
            create: { id: id === userId ? assignmentId : randomUUID(), propertyId: p, role },
          },
        },
      });
    const guard = new JwtAuthGuard(db, new Reflector(), new ConfigService({ nodeEnv: 'test' }));
    vi.spyOn(guard, 'verifyJwt').mockReturnValue({
      sub: userId,
      type: 'access',
      av: 0,
      iat: 1,
      exp: 2,
    });
    async function read() {
      const request = {
        headers: { authorization: 'Bearer fixture' },
        method: 'GET',
        routeOptions: { url: '/api/v1/greetings/:property' },
        user: undefined as StaffUserData | undefined,
      };
      await guard.canActivate({
        getHandler: () => function handler() {},
        getClass: () => class Test {},
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext);
      return svc.dashboard(request.user!, p);
    }
    await expect(read()).rejects.toMatchObject({ status: 403 });
    const config = groupEdit.parse({
      id: null,
      name: 'Card makers',
      revision: 0,
      enabled: true,
      parent: null,
      category: 'Others',
      primaryRoles: ['security'],
      permissions: ['greetings.cards'],
      blocked: [],
      members: [assignmentId],
      reason: 'Holiday design',
    });
    const group = await db.$transaction((tx) => customGroups(tx, p, owner, config));
    if (!('id' in group)) throw Error('Missing new group');
    expect((await read()).rights).toEqual(['greetings.cards']);
    const individual = taskEdit.parse({
      path: '/greetings',
      assignmentId,
      userId,
      role: 'security',
      outletId: null,
      revision: 0,
      reason: 'Cover reporting',
      tasks: ['greetings.reports'],
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
    await db.$transaction((tx) => saveTasks(tx, owner, p, individual));
    expect((await read()).rights).toEqual(['greetings.cards', 'greetings.reports']);
    await db.$executeRaw`UPDATE staff_page_grants SET task_expiry='{"greetings.reports":"2001-01-01T00:00:00Z"}'::jsonb WHERE assignment_id=${assignmentId}`;
    expect((await read()).rights).toEqual(['greetings.cards']);
    await db.$transaction((tx) =>
      customGroups(tx, p, owner, { ...config, ...group, enabled: false }),
    );
    await expect(read()).rejects.toMatchObject({ status: 403 });
  }));
