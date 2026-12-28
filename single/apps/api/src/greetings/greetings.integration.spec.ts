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
