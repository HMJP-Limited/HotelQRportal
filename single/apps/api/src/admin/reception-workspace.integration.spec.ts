import { createHash } from 'node:crypto';
import { deskEvent } from './reception-continuity.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
const encryption = {
  blindIndex: () => 'verified-test-digest',
} as unknown as PhoneEncryptionService;
import { lock } from '../foundation/finance.js';
import { context } from '../foundation/model.js';
import { command } from '../foundation/controls.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { randomUUID as uuid } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { afterAll, expect, it } from 'vitest';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MfaService } from '../auth/mfa.service.js';
import {
  configureDesk,
  receptionDesk,
  ReceptionWorkspaceController,
} from './reception-workspace.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const db = new PrismaClient();
afterAll(() => db.$disconnect());
async function fixture() {
  const p = uuid(),
    booking = uuid();
  await db.property.create({ data: { id: p, name: 'Reception QA', timeZone: 'Africa/Lagos' } });
  const room = await db.room.create({ data: { propertyId: p, number: '001' } });
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref)
 values(${p},${booking},${room.id},'RES-001',(now() at time zone 'Africa/Lagos')::date,(now() at time zone 'Africa/Lagos')::date+2,'TEST',12300,'Confirmed','PRIVATE-7ZX')`;
  async function member(role: string) {
    const assignment = uuid(),
      roles = [{ propertyId: p, role }];
    const user = await db.user.create({
      data: {
        propertyId: p,
        email: uuid() + '@example.invalid',
        name: 'Clerk',
        roleAssignments: { create: { id: assignment, role, propertyId: p } },
      },
    });
    return {
      id: user.id,
      assignment,
      familyId: uuid(),
      roles,
      name: user.name,
      email: user.email,
      propertyId: p,
    };
  }
  const owner = await member('group_admin'),
    desk = await member('front_desk'),
    other = await member('runner');
  const open = (
    user: StaffUserData = desk,
    params: Partial<Parameters<typeof receptionDesk>[2]> = {},
  ) => db.$transaction((tx) => receptionDesk(tx, user, { propertyId: p, tab: 'Today', ...params }));
  const setup = (layout: '08' | '12' = '08', revision = 0, user: StaffUserData = owner) =>
    db.$transaction((tx) =>
      configureDesk(tx, user, p, { layout, revision, reason: 'Pilot selection' }),
    );
  return { member, p, room: room.id, booking, owner, desk, other, open, setup };
}
it('requires a management choice, rejects stale publication and audits the operator', async () => {
  const { open, setup, p, owner, desk } = await fixture();
  expect(await open()).toMatchObject({ layout: null, bookings: [] });
  await expect(setup('08', 0, desk)).rejects.toMatchObject({ status: 403 });
  await setup();
  await expect(setup('12')).rejects.toMatchObject({ status: 409 });
  await setup('12', 1);
  expect((await open()).layout).toBe('12');
  expect(
    await db.auditLog.count({
      where: { propertyId: p, actorId: owner.id, action: 'reception.layout' },
    }),
  ).toBe(2);
});
it('keeps the chosen booking across five tabs and masks guest search on the server', async () => {
  const { open, setup, owner, desk, booking, p } = await fixture();
  await setup();
  await db.staffShift.create({
    data: {
      propertyId: p,
      userId: desk.id,
      role: 'front_desk',
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 3600000),
      createdBy: owner.id,
    },
  });
  expect((await open()).shift?.role).toBe('front_desk');
  for (const q of ['res-00', '001']) expect((await open(desk, { q })).bookings).toHaveLength(1);
  expect((await open(desk, { q: '7zx' })).bookings).toHaveLength(0);
  await expect(open(desk, { tab: 'Guests' })).rejects.toMatchObject({ status: 403 });
  for (const tab of ['Today', 'Rooms', 'Calendar', 'Guests', 'Shift'] as const) {
    const data = await open(owner, { tab, booking, q: '7zx' });
    expect(data.selected).toMatchObject({ id: booking, guest: '•••7ZX' });
    expect(data.bookings).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain('PRIVATE');
  }
  expect((await open(owner, { q: 'PRIVATE' })).bookings).toHaveLength(0);
});
it('rejects foreign references, locked stations, removed roles and revoked grants', async () => {
  const a = await fixture(),
    b = await fixture();
  await a.setup();
  await expect(a.open(b.owner)).rejects.toMatchObject({ status: 403 });
  expect((await a.open(a.desk, { booking: b.booking })).selected).toBeNull();
  await expect(a.open({ ...a.desk, lockedStation: 'hot' })).rejects.toMatchObject({ status: 403 });
  await expect(a.open(a.other)).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${a.other.assignment},${a.p},${a.other.id},'runner',array['reception.view'])`;
  expect(await a.open(a.other)).toMatchObject({ manage: false, guestAccess: false });
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${a.other.assignment}`;
  await expect(a.open(a.other)).rejects.toMatchObject({ status: 403 });
  await db.roleAssignment.delete({ where: { id: a.desk.assignment } });
  await expect(a.open()).rejects.toMatchObject({ status: 403 });
});
function sessionLab(propertyId: string) {
  const config = new ConfigService({
    nodeEnv: 'test',
    jwt: { secret: 'reception-integration-secret-that-is-long-enough' },
  });
  const guard = new JwtAuthGuard(db, new Reflector(), config);
  const auth = new AuthService(db, guard, new MfaService(config));
  const controller = new ReceptionWorkspaceController(db, auth, encryption);
  async function authenticate(token?: string) {
    const url = '/api/v1/staff/reception/workspace';
    const req = {
      method: 'GET',
      url,
      routeOptions: { url },
      headers: { authorization: token ? 'Bearer ' + token : undefined },
      user: undefined as StaffUserData | undefined,
    };
    const ctx = {
      getClass: () => ReceptionWorkspaceController,
      getHandler: () => controller.show,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    await runWithTenantScope([propertyId], () => guard.canActivate(ctx));

    return req.user!;
  }
  return { auth, guard, controller, authenticate };
}
it('guards direct reception requests before sign-in, after idle lock, expiry and sign-out', async () => {
  const { desk, setup } = await fixture();
  await setup();
  const { auth, guard, controller, authenticate } = sessionLab(desk.propertyId);
  async function visit(token?: string, search?: string) {
    return controller.show(await authenticate(token), { tab: 'Today' }, search);
  }
  await expect(visit()).rejects.toMatchObject({ status: 401 });
  for (const event of ['idleUntil', 'expiresAt', 'logout']) {
    const session = await auth.issueSession(desk.id);
    expect((await visit(session.accessToken)).bookings).toHaveLength(1);
    expect((await visit(session.accessToken, 'RES%2D00')).bookings).toHaveLength(1);
    expect((await visit(session.accessToken, 'missing')).bookings).toHaveLength(0);
    await expect(visit(session.accessToken, '%')).rejects.toMatchObject({ status: 400 });
    if (event === 'logout') await auth.logout(session.refreshToken);
    else
      await db.staffRefreshSession.update({
        where: { id: guard.verifyJwt(session.accessToken).fid! },
        data: { [event]: new Date(0) },
      });
    await expect(visit(session.accessToken)).rejects.toMatchObject({ status: 401 });
  }
});

it('separates layout publication from diary and masked guest grants', async () => {
  const { p, other, setup, open } = await fixture();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks)
    values(${other.assignment},${p},${other.id},'runner',array['workspace.configure'])`;
  await setup('12', 0, other);
  await expect(open(other)).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`update staff_page_grants set tasks=array['reception.view','reception.guests'] where assignment_id=${other.assignment}`;
  expect((await open(other, { tab: 'Guests', q: '7zx' })).bookings[0]?.guest).toBe('•••7ZX');
  await expect(setup('08', 1, other)).rejects.toMatchObject({ status: 403 });
  await db.$executeRaw`update staff_page_grants set tasks=array['reception.view'] where assignment_id=${other.assignment}`;
  await expect(open(other, { tab: 'Guests' })).rejects.toMatchObject({ status: 403 });
  expect((await open(other)).bookings[0]?.guest).toBeNull();
});

it('prioritises overdue arrivals and filters before paging by all five dimensions', async () => {
  const { p, room, booking, desk, setup, open } = await fixture();
  await setup();
  await db.room.update({ where: { id: room }, data: { floor: '2' } });
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomType',${room},'{"type":"DELUXE","capacity":"2"}',${desk.id})`;
  await db.$executeRaw`update hotel_bookings set responsible=${desk.id} where id=${booking}`;
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state)
 select property_id,gen_random_uuid()::text,room,'late-'||n,arrival-1,departure,plan,nightly,state from hotel_bookings cross join generate_series(1,51) n where id=${booking}`;
  const list = await open(desk, { queue: 'Arrivals', booking });
  expect(list.work?.total).toBe(52);
  expect(list.work?.rows).toHaveLength(50);
  expect(list.work?.rows[0]?.overdue).toBe(true);
  expect(list.selected?.detail?.action).toBe('Review room assignment');
  expect((await open(desk, { queue: 'Arrivals', page: 1 })).work?.rows[1]?.booking).toBe(booking);
  const filters = {
    floor: '2',
    category: 'DELUXE',
    clerk: desk.id,
    date: list.today,
    source: 'Legacy',
  };
  expect((await open(desk, { queue: 'Arrivals', ...filters })).work?.total).toBe(1);
  for (const key of Object.keys(filters))
    expect(
      (await open(desk, { queue: 'Arrivals', ...filters, [key]: 'missing' })).work?.total,
    ).toBe(0);
});

it('distinguishes pending bank receipts, proved advances, folio balances and departures', async () => {
  const { p, room, booking, desk, setup, open } = await fixture();
  await setup();
  for (const [account, direction] of [
    ['Bank', 'Receipt'],
    ['Bank', 'Refund'],
    ['Cash', 'Receipt'],
  ] as const) {
    await db.$executeRaw`insert into hotel_requests(property_id,id,kind,data,note,author,due,policy,state)values(${p},${uuid()},'Deposit',${JSON.stringify({ account, direction, booking })}::jsonb,'review',${desk.id},now()-interval '1 hour','{}','Pending')`;
  }
  const pending = await open(desk, { queue: 'Pending transfers', booking });
  expect(pending.work?.rows[0]?.overdue).toBe(true);
  expect(pending.selected?.detail).toMatchObject({
    balance: 24600,
    transfer: true,
    action: 'Request finance review',
  });
  await db.$executeRaw`update hotel_requests set state='Approved' where property_id=${p} and data->>'direction'='Receipt' and data->>'account'='Bank'`;
  expect((await open(desk, { queue: 'Pending transfers' })).work?.total).toBe(0);
  await db.$executeRaw`update hotel_bookings set arrival=arrival-2,departure=departure-2,deposit=4000 where id=${booking}`;
  await db.roomStay.create({
    data: {
      id: booking,
      roomId: room,
      guestNameDigest: 'hidden',
      source: 'desk_pilot',
      folioRef: 'F1',
      stayCharges: { currency: 'NGN', accommodation: 24600, other: 300, paid: 4000, revision: 1 },
    },
  });
  for (const queue of ['Departures', 'In-house', 'Outstanding balances'] as const) {
    const r = await open(desk, { queue, booking });
    expect(r.work?.total).toBe(1);
    expect(r.selected?.detail?.balance).toBe(20900);
  }
  expect((await open(desk, { queue: 'Arrivals' })).work?.total).toBe(0);
  await db.roomStay.update({ where: { id: booking }, data: { checkedOutAt: new Date() } });
  for (const queue of ['Departures', 'In-house', 'Outstanding balances'] as const)
    expect((await open(desk, { queue })).work?.total).toBe(0);
});

it('uses audited timing settings without reviving expired holds or granting payment access', async () => {
  const { p, booking, owner, desk, other, setup, open } = await fixture();
  await setup();
  await db.$executeRaw`update hotel_bookings set state='Held',expires=now()+interval '45 minutes' where id=${booking}`;
  expect((await open(desk, { queue: 'Expiring holds' })).work?.total).toBe(1);
  const publish = (who: StaffUserData) =>
    db.$transaction((tx) =>
      configureDesk(
        tx,
        who,
        p,
        {
          revision: 0,
          reason: 'Management decision',
          timing: { holdMinutes: 30, cleanMinutes: 20, repairMinutes: 90, handoverMinutes: 60 },
        },
        'ReceptionTiming',
      ),
    );
  await expect(publish(desk)).rejects.toMatchObject({ status: 403 });
  await publish(owner);
  await expect(publish(owner)).rejects.toMatchObject({ status: 409 });
  expect(await db.auditLog.count({ where: { propertyId: p, action: 'reception.timing' } })).toBe(1);
  expect((await open(desk, { queue: 'Expiring holds' })).work?.total).toBe(0);
  await db.$executeRaw`update hotel_bookings set expires=now()-interval '1 second' where id=${booking}`;
  expect((await open(desk, { queue: 'Expiring holds', booking })).selected?.state).toBe('Expired');
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${other.assignment},${p},${other.id},'runner',array['reception.view'])`;
  for (const queue of ['Handovers', 'Pending transfers', 'Outstanding balances'] as const)
    await expect(open(other, { queue })).rejects.toMatchObject({ status: 403 });
});
it('keeps unresolved handovers, inspection and repair deadlines in the correct hotel', async () => {
  const { p, room, booking, desk, owner, other, setup, open } = await fixture();
  await setup();
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version,updated) values(${p},${room},${desk.id},'Cleaned',1,now()-interval '2 hours')`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomBlock',${room},'{"condition":"Maintenance"}',${desk.id})`;
  expect((await open(desk, { queue: 'Cleaning' })).work?.rows[0]).toMatchObject({
    owner: 'Clerk',
    detail: 'Awaiting inspection',
    overdue: true,
  });
  expect((await open(desk, { queue: 'Repairs', booking })).selected?.detail?.readiness).toContain(
    'Repair block',
  );
  const outlet = await db.outlet.create({
    data: { propertyId: p, type: 'bar', nameI18n: { en: 'Desk' } },
  });
  for (const [status, complaint] of [
    ['open', false],
    ['resolved', false],
    ['open', true],
  ] as const) {
    await db.$executeRaw`insert into staff_desk_items(id,property_id,outlet_id,kind,author,assignee,title,note,status,guest_complaint,created) values(${uuid()},${p},${outlet.id},'handover',${owner.id},${other.id},'Queue','Follow up',${status},${complaint},now()-interval '3 hours')`;
  }
  const hand = await open(desk, { queue: 'Handovers' });
  expect(hand.work?.total).toBe(1);
  expect(hand.work?.rows[0]).toMatchObject({ owner: 'Clerk', overdue: true, detail: 'Follow up' });
});
it('refreshes two independent sessions after cancellation and rejects the stale clerk draft', async () => {
  const { p, booking, desk: second, member, setup, open } = await fixture();
  await setup();
  const first = await member('front_desk');
  const { auth, authenticate } = sessionLab(p);
  const clerk = await authenticate((await auth.issueSession(first.id)).accessToken);
  const desk = await authenticate((await auth.issueSession(second.id)).accessToken);
  expect(clerk.familyId).not.toBe(desk.familyId);
  const options = { booking, queue: 'Arrivals' } as const;
  const [a, b] = await Promise.all([open(clerk, options), open(desk, options)]);
  const draft = { booking, bookingRevision: String(b.selected?.detail?.revision) };
  const cancel = (user: StaffUserData, fields: typeof draft) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return command(await context(tx, p, user), {
        id: uuid(),
        kind: 'Cancel',
        fields,
        reason: 'Test cancellation',
      });
    });
  const results = await Promise.allSettled([
    cancel(clerk, { booking, bookingRevision: String(a.selected?.detail?.revision) }),
    cancel(desk, draft),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
  expect(
    await db.$queryRaw`select actor from hotel_evidence where property_id=${p} and operation='Cancel'`,
  ).toHaveLength(1);
  for (const user of [desk, clerk]) {
    const refreshed = await open(user, options);
    expect(refreshed.work?.total).toBe(0);
    expect(refreshed.selected?.state).toBe('Cancelled');
    expect(refreshed.selected?.detail?.revision).toBe(Number(draft.bookingRevision) + 1);
  }
  expect(draft.bookingRevision).toBe(String(b.selected?.detail?.revision));
});
it('offers only supported actions after inventory, inspection, payment and repair checks', async () => {
  const { p, room, booking, desk, owner, setup, open } = await fixture();
  await setup();
  await db.$executeRaw`insert into booking_categories(property_id,code,label,capacity,adults,children,beds,amenities) values(${p},'DBL','Double',2,2,0,1,'Desk')`;
  await db.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity,verified_by,approved_by)values(${p},${room},'101','DBL',2,${desk.id},${owner.id})`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomType',${room},'{"type":"DBL","capacity":"2"}',${owner.id})`;
  const detail = async () => (await open(desk, { booking })).selected?.detail;
  expect((await detail())?.action).toBe('Request inspection');
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version) values(${p},${room},${desk.id},'Released',2)`;
  expect((await detail())?.action).toBe('Review payment');
  await db.$executeRaw`update hotel_bookings set deposit=24600 where id=${booking}`;
  expect((await detail())?.operation).toBe('Arrival');
  await db.$executeRaw`insert into booking_restrictions(property_id,room,id,starts,ends,reason,work_version)values(${p},${room},${uuid()},(now() at time zone 'Africa/Lagos')::date-2,(now() at time zone 'Africa/Lagos')::date-1,'Review',1)`;
  expect((await open(desk, { queue: 'Repairs' })).work?.rows[0]?.overdue).toBe(true);
  expect((await detail())?.operation).toBeUndefined();
});
it('includes vacant rooms and clips a calendar at exclusive boundaries without disclosing guest data', async () => {
  const { p, open, owner, desk, room, booking, setup } = await fixture();
  await setup();
  await db.room.create({ data: { propertyId: p, number: '002' } });
  const today = (await open()).today;
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,expires)
 select property_id,gen_random_uuid()::text,room,'HOLD-'||n,arrival+n,arrival+n+1,plan,nightly,'Held',now()+case when n=3 then interval '-1 hour' else interval '1 hour' end from hotel_bookings cross join unnest(array[-1,2,3,7]) n where id=${booking}`;
  const calendar = (await open(desk, { tab: 'Calendar', start: today })).board!;
  expect(calendar.rooms).toHaveLength(2);
  expect(calendar.rooms[0]?.events.map((e) => e.kind)).toEqual(['Confirmed', 'Held']);
  expect(calendar.rooms[0]?.events[0]?.end).toBe(calendar.rooms[0]?.events[1]?.start);
  expect(calendar.rooms[1]?.events).toHaveLength(0);
  expect(calendar.rooms[0]?.next?.booking).toBe(booking);
  expect(JSON.stringify(calendar)).not.toContain('PRIVATE');
  const publish = (user: StaffUserData) =>
    db.$transaction((tx) =>
      configureDesk(
        tx,
        user,
        p,
        { revision: 0, calendar: { days: 3, order: 'floor' }, reason: 'Desk choice' },
        'ReceptionCalendar',
      ),
    );
  await expect(publish(desk)).rejects.toMatchObject({ status: 403 });
  await publish(owner);
  await expect(publish(owner)).rejects.toMatchObject({ status: 409 });
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author)values(${p},${uuid()},'RoomBlock',${room},'{"condition":"Maintenance"}',${owner.id})`;
  await db.roomStay.create({
    data: {
      id: booking,
      roomId: room,
      guestNameDigest: 'do-not-display',
      folioRef: 'SECRET',
      source: 'desk_pilot',
    },
  });
  const grid = (await open(desk, { tab: 'Rooms' })).board!;
  expect(grid.days).toBe(3);
  expect(grid.rooms[0]).toMatchObject({ occupied: true, blocked: true });
  expect(grid.rooms[0]?.events.map((e) => e.kind).sort()).toEqual(['Blocked', 'Held', 'Occupied']);
  expect(JSON.stringify(grid)).not.toContain('SECRET');
});

const continuity = new ReceptionWorkspaceController(
  db,
  { verifyStepUp: (step: string) => step === 'verified' } as unknown as AuthService,
  encryption,
);
it('separates consent by channel and purpose, rejects stale decisions and preserves failed service history', async () => {
  const { owner, p, desk, booking, setup } = await fixture();
  await setup();
  const cfg = {
    page: 'messages',
    channels: ['WhatsApp'],
    topics: ['Arrival'],
    revision: 0,
    reason: 'Approved template',
  } as const;
  const publish = async (proof: string) =>
    continuity.publishPolicy(
      owner,
      p,
      'messages',
      { ...cfg, channels: ['WhatsApp'], topics: ['Arrival'] },
      proof,
    );
  await expect(publish('')).rejects.toMatchObject({ status: 403 });
  await publish('verified');
  await expect(publish('verified')).rejects.toMatchObject({ status: 409 });
  const base = { channel: 'WhatsApp', booking, evidence: 'REF-1', previous: null } as const;
  const grant = {
    ...base,
    id: uuid(),
    kind: 'Consent',
    purpose: 'Marketing',
    status: 'Granted',
  } as const;
  const msg = { ...base, id: uuid(), kind: 'Message', topic: 'Arrival', status: 'Failed' } as const;
  await expect(continuity.event(desk, p, grant)).rejects.toMatchObject({ status: 403 });
  await continuity.event(owner, p, grant);
  await expect(continuity.event(owner, p, msg)).rejects.toMatchObject({ status: 403 });
  const service = { ...grant, purpose: 'Service', id: uuid() } as const;
  await continuity.event(owner, p, service);
  await Promise.all([1, 2].map(() => continuity.event(owner, p, { ...msg, previous: service.id })));
  await continuity.event(owner, p, {
    ...service,
    previous: service.id,
    status: 'Withdrawn',
    id: uuid(),
  });
  await expect(
    continuity.event(owner, p, { ...msg, previous: service.id, id: uuid() }),
  ).rejects.toMatchObject({ status: 409 });
  const result = await continuity.event(owner, p, { kind: 'history', booking });
  expect(result).toMatchObject({
    history: [
      { status: 'Withdrawn' },
      { status: 'Failed' },
      { purpose: 'Service' },
      { purpose: 'Marketing' },
    ],
  });
  expect(deskEvent.safeParse({ ...msg, amount: 10 }).success).toBe(false);
});
async function outage() {
  const f = await fixture();
  const { p, owner, room, booking, desk, setup } = f;
  await setup();
  await db.$executeRaw`insert into booking_categories(property_id,code,label,capacity,adults,children,beds,amenities) values(${p},'DBL','Double',2,2,0,1,'Desk')`;
  await db.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity,verified_by,approved_by)values(${p},${room},'101','DBL',2,${desk.id},${owner.id})`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomType',${room},'{"type":"DBL","capacity":"2"}',${owner.id}),(${p},${uuid()},'Rate','TEST','{"type":"DBL","nightly":"12300"}',${owner.id})`;
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version) values(${p},${room},${desk.id},'Released',2)`;
  await db.$executeRaw`update hotel_bookings set deposit=24600,party_size=1 where id=${booking}`;
  await db.$executeRaw`insert into hotel_nights(property_id,room,night,booking) select property_id,room,arrival+i,id from hotel_bookings cross join generate_series(0,1) i where id=${booking}`;
  await db.staffShift.create({
    data: {
      propertyId: p,
      userId: owner.id,
      role: 'front_desk',
      startsAt: new Date(Date.now() - 5000),
      endsAt: new Date(Date.now() + 3600000),
      createdBy: owner.id,
    },
  });
  const proof = uuid(),
    station = createHash('sha256').update(proof).digest('hex');
  const day = (n: number) =>
    new Date(Date.now() + 3600000 + 86400000 * n).toISOString().slice(0, 10);
  const prepare = {
    kind: 'Prepare',
    id: uuid(),
    station,
    proof,
    start: day(3),
    end: day(4),
    guests: 1,
  } as const;
  const enable = (revision = 0) =>
    continuity.publishPolicy(
      owner,
      p,
      'offline',
      {
        page: 'offline',
        draft: true,
        emergency: true,
        minutes: 30,
        rooms: ['001'],
        stations: [station],
        revision,
        reason: 'Test decision',
      },
      'verified',
    );
  return { ...f, prepare, enable };
}
it('requires station proof, rejects financial payloads and replays once as an unconfirmed enquiry', async () => {
  const { owner, p, prepare, enable, desk } = await outage();
  await expect(continuity.event(owner, p, prepare)).rejects.toMatchObject({ status: 403 });
  await enable();
  await expect(continuity.event(owner, p, { ...prepare, proof: uuid() })).rejects.toMatchObject({
    status: 403,
  });
  const snap = await continuity.event(owner, p, prepare);
  expect(snap).toMatchObject({ draft: true, offers: [{ number: '001' }] });
  const entry = {
    kind: 'Draft',
    id: uuid(),
    permit: prepare.id,
    proof: prepare.proof,
    station: prepare.station,
    index: 0,
    captured: Date.now(),
    reference: 'RX-305',
    contactRef: 'G-1',
    termsRef: 'T-1',
  } as const;
  expect(deskEvent.safeParse({ ...entry, payment: 'Cash' }).success).toBe(false);
  await expect(continuity.event(desk, p, entry)).rejects.toMatchObject({ status: 403 });
  await Promise.all([1, 2].map(() => continuity.event(owner, p, entry)));
  expect(await db.$queryRaw`select state from hotel_bookings where id=${entry.id}`).toEqual([
    { state: 'Enquiry' },
  ]);
  expect(await db.$queryRaw`select booking from hotel_nights where booking=${entry.id}`).toEqual(
    [],
  );
  await expect(
    continuity.event(owner, p, { ...entry, reference: 'Changed' }),
  ).rejects.toMatchObject({ status: 409 });
  await enable(1);
  await expect(continuity.event(owner, p, { ...entry, id: uuid() })).rejects.toMatchObject({
    status: 409,
  });
});
it('serialises exclusive allocation, blocks online arrival and admits once through the existing stay command', async () => {
  const { p, owner, prepare, enable, booking } = await outage();
  await enable();
  await continuity.event(owner, p, { ...prepare, booking });
  await expect(
    continuity.event(owner, p, { ...prepare, id: uuid(), booking }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    db.$transaction(async (tx) =>
      command(await context(tx, p, owner), {
        id: uuid(),
        kind: 'Arrival',
        reason: 'Online duplicate',
        fields: { booking, bookingRevision: '1', guest: 'guest', registration: 'REG', guests: '1' },
      }),
    ),
  ).rejects.toThrow(/exclusive/);
  const entry = {
    kind: 'Admit',
    id: uuid(),
    permit: prepare.id,
    proof: prepare.proof,
    station: prepare.station,
    registration: 'REG-1',
    guest: 'Fixture name',
    captured: Date.now(),
  } as const;
  await expect(continuity.event(owner, p, { ...entry, captured: 1 })).rejects.toMatchObject({
    status: 409,
  });
  await Promise.all([1, 2].map(() => continuity.event(owner, p, entry)));
  expect(await db.roomStay.count({ where: { id: booking } })).toBe(1);
  expect(
    JSON.stringify(await db.$queryRaw`select * from reception_events where property_id=${p}`),
  ).not.toContain('Fixture name');
  await expect(continuity.event(owner, p, { ...entry, id: uuid() })).rejects.toMatchObject({
    status: 409,
  });
});
it('keeps an expired allocation until a different reviewer confirms recovery', async () => {
  const { owner, member, p, booking, prepare, enable } = await outage();
  await enable();
  await continuity.event(owner, p, { ...prepare, booking });
  const reviewer = await member('group_admin');
  const release = (operator: StaffUserData) =>
    continuity.publishPolicy(
      operator,
      p,
      'offline',
      { page: 'release', permit: prepare.id, reason: 'Verified vacancy and reconciled station' },
      'verified',
    );
  await expect(release(reviewer)).rejects.toMatchObject({ status: 400 });
  await db.$executeRaw`update reception_events set details=jsonb_set(details,'{until}','1') where property_id=${p} and id=${prepare.id}`;
  await expect(release(owner)).rejects.toMatchObject({ status: 400 });
  expect(await continuity.readPolicy(reviewer, p, 'offline')).toMatchObject({
    allocations: [{ permit: prepare.id }],
  });
  await release(reviewer);
  expect(await continuity.readPolicy(reviewer, p, 'offline')).toMatchObject({ allocations: [] });
  expect(
    await db.auditLog.count({ where: { actorId: reviewer.id, action: 'reception.release' } }),
  ).toBe(1);
});
it('rejects a stale price without allocating inventory or recording a posting', async () => {
  const { owner, p, prepare, enable } = await outage();
  await enable();
  await continuity.event(owner, p, prepare);
  await db.$executeRaw`update hotel_controls set revision=revision+1 where property_id=${p} and kind='Rate'`;
  const event = {
    kind: 'Draft',
    id: uuid(),
    permit: prepare.id,
    proof: prepare.proof,
    station: prepare.station,
    index: 0,
    captured: Date.now(),
    reference: 'RX-304',
    contactRef: 'G-1',
    termsRef: 'T-1',
  } as const;
  await expect(continuity.event(owner, p, event)).rejects.toMatchObject({ status: 409 });
  expect(
    await db.$queryRaw`select id from hotel_bookings where property_id=${p} and id=${event.id}`,
  ).toEqual([]);
  expect(
    await db.$queryRaw`select id from hotel_evidence where property_id=${p} and id=${event.id}`,
  ).toEqual([]);
});
import { registerAction } from './guest-register.js';
const secure = new PhoneEncryptionService(new ConfigService({ nodeEnv: 'test' }));
const registerDesk = new ReceptionWorkspaceController(
  db,
  { verifyStepUp: (step: string) => step === 'verified' } as unknown as AuthService,
  secure,
);
async function registerFixture() {
  const f = await outage();
  const { owner, p, booking } = f;
  const policy = (page: Parameters<typeof registerDesk.registerPolicy>[2], value: unknown) =>
    registerDesk.registerPolicy(
      owner,
      p,
      page,
      { revision: 0, reason: 'APP-01', value },
      'verified',
    );
  const send = async (body: object, user = f.owner, step = 'verified') =>
    registerDesk.guestAction(user, p, registerAction.parse({ booking, ...body }), step) as Promise<{
      id: string;
    }>;
  const fields = {
    name: 'Synthetic Person',
    address: 'Demo Street',
    occupation: 'Tester',
    idType: 'Test ID',
    signature: 'SIGNED-1',
  };
  const add = {
    op: 'add',
    fields,
    role: 'Lead',
    verified: true,
    assisted: false,
    immigrant: false,
    evidence: 'FORM-1',
  };
  const arrive = (name = fields.name) =>
    db.$transaction(async (tx) =>
      command(await context(tx, p, owner), {
        id: uuid(),
        kind: 'Arrival',
        fields: {
          booking,
          bookingRevision: '1',
          guests: '1',
          guest: secure.blindIndex('room-charge-guest-name', name),
          registration: 'REG-1',
        },
        reason: 'Verified guest',
      }),
    );
  const registration = {
    active: true,
    effective: '2020-01-01',
    jurisdiction: 'TEST',
    form: 'QA',
    idTypes: ['Test ID'],
    required: ['signature'],
  };
  await expect(policy('registration', registration)).rejects.toThrow();
  await policy('privacy', { purpose: 'QA', days: 30 });
  await policy('registration', registration);
  return { ...f, send, add, arrive, policy, fields };
}
it('requires verified particulars and a matching lead at arrival, isolates visitors and enforces overnight capacity', async () => {
  const { send, add, desk, arrive, policy, fields } = await registerFixture();
  await expect(arrive()).rejects.toThrow();
  await expect(send(add, desk)).rejects.toThrow();
  for (const invalid of [
    { assisted: true },
    { immigrant: true },
    { fields: { ...fields, signature: '' } },
  ])
    await expect(send({ ...add, ...invalid })).rejects.toThrow();
  await send(add);
  await expect(send(add)).rejects.toThrow();
  await expect(arrive('Wrong guest')).rejects.toThrow();
  await arrive();
  await policy('visitors', { enabled: true, max: 1, overnight: true });
  const visitor = {
    op: 'visit',
    name: 'Another Person',
    idType: 'Test ID',
    evidence: 'V-01',
    verified: true,
    consent: 'OK-1',
  };
  const v = await send(visitor);
  await expect(send(visitor)).rejects.toThrow();
  const convert = {
    ...add,
    role: undefined,
    op: 'overnight',
    entry: v.id,
    version: 1,
    fields: { ...fields, name: visitor.name },
    chargeApproval: 'PAY-1',
  };
  const { role, ...input } = convert;
  expect(role).toBeUndefined();
  await send(input);
  const v2 = await send({ ...visitor, name: 'Another Guest' });
  await expect(
    send({ ...input, entry: v2.id, fields: { ...fields, name: 'Another Guest' } }),
  ).rejects.toThrow();
  await send({ op: 'exit', entry: v2.id, version: 1, evidence: 'END-1' });
  expect(await send({ op: 'list' })).toMatchObject({ count: 2 });
});
it('masks records, limits linking, audits scoped disclosure and protects held or unexpired records', async () => {
  const { p, send, add, owner, fields, policy, booking } = await registerFixture();
  const row = await send(add);
  const target = { entry: row.id, version: 1, evidence: 'QA-1' };
  expect(JSON.stringify(await send({ op: 'list' }))).not.toContain(fields.name);
  expect(
    JSON.stringify(await db.$queryRaw`select * from guest_register where property_id=${p}`),
  ).not.toContain(fields.name);
  for (const [q, confirmed] of [
    [{ name: fields.name }, false],
    [fields, true],
  ] as const)
    expect(await send({ op: 'search', fields: q })).toMatchObject({ matches: [{ confirmed }] });
  const request = {
    ...target,
    op: 'inspect',
    recipient: 'Test',
    officer: 'OFF-1',
    basis: 'REQ-1',
    from: '2020-01-01',
    to: '2090-01-01',
    verified: true,
  };
  await expect(send(request, owner, 'expired')).rejects.toThrow();
  expect(await send(request)).toMatchObject({ details: { fields } });
  const copy = {
    ...request,
    op: 'export',
    columns: ['occupation'],
    approval: 'APP-1',
    mode: 'Written list',
  };
  await expect(send(copy)).rejects.toMatchObject({ status: 403 });
  await expect(send(copy, owner, 'expired')).rejects.toMatchObject({ status: 403 });
  await expect(send({ ...copy, booking: uuid() })).rejects.toMatchObject({ status: 403 });
  const denials = await db.auditLog.findMany({
    where: { propertyId: p, action: 'guest.export.denied' },
  });
  expect(denials).toHaveLength(3);
  for (const row of denials) {
    expect(row).toMatchObject({
      actorId: owner.id,
      actorType: 'staff',
      targetId: null,
      before: null,
      after: null,
      reason: 'Access denied',
    });
    for (const secret of [
      fields.name,
      fields.address,
      copy.officer,
      copy.recipient,
      copy.approval,
      booking,
      copy.entry,
    ])
      expect(JSON.stringify(row)).not.toContain(secret);
  }
  await policy('authority-requests', { copies: true, recipients: ['Test'] });
  expect(JSON.stringify(await send(copy))).not.toContain(fields.name);
  await send({
    ...target,
    op: 'correct',
    fields: { ...fields, occupation: 'QA' },
    verified: true,
    immigrant: false,
    assisted: false,
  });
  await expect(send(request)).rejects.toThrow();
  await db.$executeRaw`update hotel_bookings set state='Cancelled' where id=${booking}`;
  await expect(send({ ...target, version: 2, op: 'erase' })).rejects.toThrow();
  await send({ ...target, version: 2, op: 'hold', held: true });
  await db.$executeRaw`update guest_register set retain_until=now()-interval '1 day' where property_id=${p}`;
  await expect(send({ ...target, version: 3, op: 'erase' })).rejects.toThrow();
  await send({ ...target, version: 3, op: 'hold', held: false });
  await send({ ...target, version: 4, op: 'erase' });
  expect(await send({ op: 'list' })).toMatchObject({ rows: [] });
  expect(await db.auditLog.count({ where: { propertyId: p, action: 'register.erase' } })).toBe(1);
});
import sharp from 'sharp';
it('checks scan content, independent review, duplicate versions and strict check-in', async () => {
  const { member, fields, policy, send, add, arrive } = await registerFixture();
  await policy('guest-forms', { enabled: true, strict: true, independent: true, days: 30 });
  const row = await send(add);
  const base = { entry: row.id, version: 1, evidence: 'QA-1' };
  const image = (
    await sharp({ create: { width: 60, height: 60, channels: 3, background: 'white' } })
      .png()
      .toBuffer()
  ).toString('base64');
  const upload = {
    ...base,
    op: 'upload',
    form: 'FORM-1',
    location: 'Original safe',
    pages: [image, image],
    previous: 0,
  };
  await expect(send({ ...upload, pages: ['AAAAAAAAAAAA'] })).rejects.toThrow();
  await send(upload);
  await expect(send(upload)).rejects.toThrow();
  await expect(arrive()).rejects.toThrow();
  const review = {
    ...base,
    op: 'review',
    accepted: true,
    legible: true,
    signed: true,
    matched: true,
    paper: 1,
  };
  await expect(send(review)).rejects.toThrow();
  const second = await member('group_admin');
  await expect(send({ ...review, signed: false }, second)).rejects.toThrow();
  await send(review, second);
  expect(await send({ ...base, op: 'read', paper: 1 })).toMatchObject({
    file: { pages: [image, image] },
  });
  await arrive(fields.name);
});
it('requires two guest attributes for a link and independent review for uncertain matches', async () => {
  const { p, booking, owner, member, desk, send, fields, add, arrive } = await registerFixture();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${desk.assignment},${p},${desk.id},'front_desk',array['reception.register.view','reception.register.write'])`;
  await send(add, desk);
  await expect(send({ op: 'search', fields }, desk)).rejects.toThrow();
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${desk.assignment}`;
  await expect(send({ op: 'list' }, desk)).rejects.toThrow();
  const second = uuid();
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,contact_ref,party_size) select property_id,${second},room,'RES-002',arrival+5,departure+5,plan,nightly,state,'TEST2',1 from hotel_bookings where id=${booking}`;
  const [first] = await db.$queryRaw<
    { guest_id: string }[]
  >`select guest_id from guest_register where property_id=${p}`;
  await expect(
    send({
      ...add,
      booking: second,
      fields: { ...fields, address: 'Changed' },
      link: first.guest_id,
    }),
  ).rejects.toThrow();
  const row = await send({ ...add, booking: second });
  const resolve = {
    op: 'resolve',
    booking: second,
    entry: row.id,
    version: 1,
    distinct: false,
    link: first.guest_id,
    fields,
    evidence: 'CASE-1',
  };
  await expect(send(resolve, owner)).rejects.toThrow();
  const other = await member('group_admin');
  await expect(send({ ...resolve, fields: { name: fields.name } }, other)).rejects.toThrow();
  await send(resolve, other);
  expect(await send({ op: 'list', booking: second })).toMatchObject({
    rows: [{ guest: first.guest_id, pending: false }],
  });
  await arrive();
});
import { admissionInput } from './admission-desk.js';
import type { admissionOptions } from '../foundation/admission.js';
type AdmissionPreview = Awaited<ReturnType<typeof admissionOptions>>;
async function admissionFixture(overrides: object = {}) {
  const f = await registerFixture();
  const { p, owner, booking, fields, policy, send, add } = f;
  await policy('arrival', {
    enabled: true,
    allowEarly: true,
    creditLimit: 0,
    alternatives: true,
    depositPercent: 100,
    validMinutes: 15,
    inspectionHours: 12,
    ...overrides,
  });
  const run = async (input: object, user = owner, step = 'verified') =>
    registerDesk.admission(user, p, admissionInput.parse({ booking, ...input }), step);
  const preview = async () => (await run({ op: 'preview' })) as AdmissionPreview;
  const approve = (o: { room: string; token: string }) => ({
    op: 'approve',
    id: uuid(),
    token: o.token,
    room: o.room,
    evidence: 'APP-1',
    consent: 'OK-1',
  });
  const admit = (o: { room: string; token: string }) => ({
    op: 'admit',
    id: uuid(),
    room: o.room,
    token: o.token,
    registration: 'REG-1',
    guest: fields.name,
    accepted: true,
  });
  return { ...f, run, preview, approve, admit, register: () => send(add) };
}
it('requires guest verification and current desk rights and serializes concurrent check-ins', async () => {
  const { register, run, preview, desk, admit, p, booking } = await admissionFixture();
  const [o] = (await preview()).options;
  expect(o.needs).toEqual([]);
  await expect(run({ op: 'preview' }, desk)).rejects.toThrow();
  await expect(run(admit(o))).rejects.toThrow();
  await register();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${desk.assignment},${p},${desk.id},'front_desk',array['reception.admission.checkin'])`;
  const results = await Promise.allSettled([run(admit(o), desk), run(admit(o), desk)]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(await db.roomStay.count({ where: { id: booking } })).toBe(1);
});
it('requires independent, current, capped credit without increasing verified money', async () => {
  const { arrive, booking, register, preview, approve, owner, member, run, admit } =
    await admissionFixture({ creditLimit: 250 });
  await register();
  await db.$executeRaw`update hotel_bookings set deposit=0 where id=${booking}`;
  await expect(arrive()).rejects.toThrow();
  const [o] = (await preview()).options;
  expect(o.needs).toContain('credit');
  await expect(run(approve(o), owner, 'invalid')).rejects.toThrow();
  await run(approve(o));
  await expect(run(admit(o))).rejects.toThrow();
  const clerk = await member('group_admin');
  await db.$executeRaw`update booking_admission_reviews set expires=now()-interval '1 minute' where booking=${booking}`;
  await expect(run(admit(o), clerk)).rejects.toThrow();
  await run(approve(o));
  await db.$executeRaw`update hotel_bookings set deposit=100 where id=${booking}`;
  await expect(run(admit(o), clerk)).rejects.toThrow();
  const [fresh] = (await preview()).options;
  await run(approve(fresh));
  await run(admit(fresh), clerk);
  expect(
    (await db.roomStay.findUniqueOrThrow({ where: { id: booking } })).stayCharges,
  ).toMatchObject({ paid: 100, accommodation: 24600 });
});
it('blocks stale inspections and partial claims and never counts pending finance as a deposit', async () => {
  const { p, room, booking, preview, register, arrive, owner } = await admissionFixture({
    depositPercent: 50,
  });
  await register();
  await db.$executeRaw`update hotel_bookings set deposit=12299 where id=${booking}`;
  await expect(arrive()).rejects.toThrow();
  await db.$executeRaw`update hotel_bookings set deposit=12300 where id=${booking}`;
  expect((await preview()).options).toHaveLength(1);
  await db.$executeRaw`insert into hotel_requests(property_id,id,author,kind,data,note,state,due,policy) values(${p},${uuid()},${owner.id},'Deposit',${JSON.stringify({ booking })}::jsonb,'QA evidence','Pending',now(),'{}')`;
  await expect(arrive()).rejects.toThrow();
  await db.$executeRaw`delete from hotel_requests where property_id=${p}`;
  await db.$executeRaw`update hotel_room_work set updated=now()-interval '14 hours' where room=${room}`;
  await expect(arrive()).rejects.toThrow();
  await db.$executeRaw`update hotel_room_work set updated=now() where room=${room}`;
  await db.$executeRaw`delete from hotel_nights where booking=${booking}`;
  await expect(arrive()).rejects.toThrow();
});
it('keeps the original claim on wait, stale release or failed admission and commits a clean replacement exactly once', async () => {
  const { p, booking, room, owner, member, desk, preview, run, approve, admit, register } =
    await admissionFixture();
  const alt = (await db.room.create({ data: { propertyId: p, number: '002' } })).id;
  await db.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity,verified_by,approved_by)values(${p},${alt},'102','DBL',2,${desk.id},${owner.id})`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomType',${alt},'{"type":"DBL","capacity":"2"}',${owner.id})`;
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version) values(${p},${alt},${desk.id},'Released',2)`;
  await db.$executeRaw`update hotel_room_work set state='Rework' where room=${room}`;
  const clerk = await member('group_admin');
  const r = await preview();
  const [o] = r.options;
  expect(o.room).toBe(alt);
  await run(approve(o));
  await run({ op: 'wait', id: uuid(), token: r.token, evidence: 'WAIT-01' }, clerk);
  expect((await preview()).options[0].approved).toBe(false);
  await run(approve(o));
  await expect(run(admit(o), clerk)).rejects.toThrow();
  await register();
  await db.$executeRaw`update hotel_room_work set version=version+1 where room=${alt}`;
  await expect(run(admit(o), clerk)).rejects.toThrow();
  const nights = () => db.$queryRaw`select room from hotel_nights where booking=${booking}`;
  expect(await nights()).toEqual([{ room }, { room }]);
  const [next] = (await preview()).options;
  await run(approve(next));
  await run(admit(next), clerk);
  expect(await nights()).toEqual([{ room: alt }, { room: alt }]);
  expect((await db.roomStay.findUniqueOrThrow({ where: { id: booking } })).roomId).toBe(alt);
});
it('allows a current walk-in quote, rejects a stale tariff, preserves accepted prices and checks dates', async () => {
  const { booking, room, p, run, preview, register, admit, owner } = await admissionFixture();
  const { pricedRooms } = await import('../foundation/availability.js');
  const [dates] = await db.$queryRaw<
    { start: string; end: string }[]
  >`select arrival::text as start,departure::text as end from hotel_bookings where id=${booking}`;
  const price = await db.$transaction(
    async (tx) =>
      pricedRooms(
        await context(tx, p, owner),
        [{ id: room, number: '001' }],
        dates.start,
        dates.end,
        1,
      )[0].price,
  );
  await db.$executeRaw`update hotel_bookings set state='Held',source='Walk-in',expires=now()+interval '15 minutes',terms_ref='TERMS-1',deposit=0,price_snapshot=${JSON.stringify(price)}::jsonb where id=${booking}`;
  const confirm = { op: 'confirm', id: uuid(), token: (await preview()).token, accepted: true };
  await db.$executeRaw`update hotel_controls set revision=revision+1 where property_id=${p} and kind='Rate'`;
  await expect(run(confirm)).rejects.toThrow();
  await db.$executeRaw`update hotel_controls set revision=revision-1 where property_id=${p} and kind='Rate'`;
  await run(confirm);
  await db.$executeRaw`update hotel_controls set revision=revision+1 where property_id=${p} and kind='Rate'`;
  await db.$executeRaw`update hotel_bookings set deposit=${price.total} where id=${booking}`;
  await register();
  const ready = await preview();
  expect(ready.total).toBe(price.total);
  await run(admit(ready.options[0]));
});
it('requires independent early approval and rejects a past or future reservation', async () => {
  const { booking, room, preview, register, run, admit, approve, member } =
    await admissionFixture();
  await db.$executeRaw`update booking_inventory set arrival_time='24:00' where room=${room}`;
  await register();
  const [early] = (await preview()).options;
  expect(early.needs).toContain('early');
  await expect(run(admit(early))).rejects.toThrow();
  await run(approve(early));
  const second = await member('group_admin');
  await db.$executeRaw`update hotel_bookings set arrival=arrival+1 where id=${booking}`;
  await expect(run(admit(early), second)).rejects.toThrow();
  await db.$executeRaw`update hotel_bookings set arrival=arrival-1 where id=${booking}`;
  await run(admit(early), second);
});
it('invalidates a credit decision after identity correction and blocks revoked reviewer access', async () => {
  const { p, booking, register, preview, approve, desk, run, admit, send, fields } =
    await admissionFixture({ creditLimit: 300 });
  await db.$executeRaw`update hotel_bookings set deposit=0 where id=${booking}`;
  expect((await preview()).options).toEqual([]);
  const row = await register();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${desk.assignment},${p},${desk.id},'front_desk',array['reception.admission.credit'])`;
  const [first] = (await preview()).options;
  await run(approve(first), desk);
  await send({
    op: 'correct',
    entry: row.id,
    version: 1,
    fields: { ...fields, address: 'Updated test address' },
    verified: true,
    immigrant: false,
    assisted: false,
    evidence: 'COR-1',
  });
  await expect(run(admit(first))).rejects.toThrow();
  const [second] = (await preview()).options;
  expect(second.approved).toBe(false);
  await run(approve(second), desk);
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${desk.assignment}`;
  await expect(run(admit(second))).rejects.toThrow();
  expect(await db.roomStay.count({ where: { id: booking } })).toBe(0);
});
it('blocks direct PMS admission and preserves a reservation while a previous occupant overstays', async () => {
  const { RoomChargeService } = await import('../pms/room-charge.service.js');
  const { AuditService } = await import('../audit/audit.service.js');
  const { p, room, owner, booking, register, arrive, preview } = await admissionFixture();
  const service = new RoomChargeService(db, secure, new AuditService(db));
  await expect(
    service.syncStay({ roomId: room, guestName: 'Test', folioRef: uuid() }, owner),
  ).rejects.toThrow('controlled reservation');
  const old = await db.roomStay.create({
    data: {
      roomId: room,
      source: 'local_ledger',
      folioRef: 'OLDER',
      guestNameDigest: 'test',
      checkedInAt: new Date(Date.now() - 86400000),
    },
  });
  await register();
  await expect(arrive()).rejects.toThrow();
  expect((await preview()).options).toHaveLength(0);
  expect(
    await db.$queryRaw`select room from hotel_nights where booking=${booking} and property_id=${p}`,
  ).toEqual([{ room }, { room }]);
  expect((await db.roomStay.findUniqueOrThrow({ where: { id: old.id } })).checkedOutAt).toBeNull();
});
import { documentInput } from './stay-documents.js';
it('recovers a lost admission acknowledgement without a second folio, occupant, night or posting', async () => {
  const { p, booking, register, preview, run, admit, member, room } = await admissionFixture();
  await register();
  const [choice] = (await preview()).options;
  const input = admit(choice);
  await run(input);
  expect(await run(input)).toMatchObject({ stay: booking, message: 'Already recorded' });
  for (const invalid of [
    { registration: 'OTHER' },
    { guest: 'Wrong guest' },
    { room: uuid() },
    { token: '1'.repeat(64) },
  ])
    await expect(run({ ...input, ...invalid })).rejects.toThrow();
  await expect(run(input, await member('group_admin'))).rejects.toThrow();
  expect(
    await db.$queryRaw`select h.stay,h.room,h.segment,h.folio_ref,h.business_day=b.arrival as valid from stay_segments h join hotel_bookings b on b.id=h.booking where h.property_id=${p} and h.booking=${booking}`,
  ).toEqual([{ stay: booking, segment: booking, room, folio_ref: 'RES-001', valid: true }]);
  expect(
    await db.$queryRaw`select role from stay_occupants where property_id=${p} and stay=${booking}`,
  ).toEqual([{ role: 'Lead' }]);
  expect(
    await db.$queryRaw`select room from hotel_nights where property_id=${p} and booking=${booking}`,
  ).toEqual([{ room }, { room }]);
  expect(
    await db.$queryRaw`select id from hotel_evidence where property_id=${p} and operation='Arrival'`,
  ).toEqual([{ id: input.id }]);
  expect(await db.$queryRaw`select event from store_postings where property_id=${p}`).toEqual([]);
});
it('controls first issue, duplicate marking, expired instructions and privacy on committed stays only', async () => {
  const { p, booking, owner, policy, desk, register, preview, run, admit, fields } =
    await admissionFixture();
  const doc = async (body: object, user = owner, step = 'verified') =>
    registerDesk.stayDocument(user, p, documentInput.parse({ ...body, booking }), step);
  const issue = (kind: string, copy = 0) => ({
    id: uuid(),
    op: 'issue',
    kind,
    copy,
    segment: booking,
    revision: 1,
  });
  await policy('stay-cards', { enabled: true, reprints: 1 });
  await policy('room-keys', { enabled: true, reprints: 0, requiresCard: true });
  await register();
  await expect(doc(issue('card'))).rejects.toThrow();
  await run(admit((await preview()).options[0]));
  await expect(doc({ op: 'list' }, desk)).rejects.toThrow();
  await expect(doc(issue('key'))).rejects.toThrow();
  await expect(doc({ ...issue('card'), revision: 2 })).rejects.toThrow();
  const results = await Promise.allSettled([doc(issue('card')), doc(issue('card'))]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(JSON.stringify(results)).toContain('ORIGINAL');
  for (const secret of Object.values(fields)) expect(JSON.stringify(results)).not.toContain(secret);
  await expect(doc(issue('card', 1))).rejects.toThrow();
  await expect(doc({ ...issue('card', 1), reason: 'REP-1' }, owner, 'expired')).rejects.toThrow();
  const second = await doc({ ...issue('card', 1), reason: 'REP-1' });
  expect(JSON.stringify(second)).toContain('DUPLICATE');
  await expect(doc({ ...issue('card', 2), reason: 'REP-2' })).rejects.toThrow();
  expect(JSON.stringify(await doc(issue('key')))).toContain('Key issuance instruction');
  expect(await db.auditLog.count({ where: { propertyId: p, targetType: 'StayDocument' } })).toBe(3);
  await db.roomStay.update({ where: { id: booking }, data: { checkedOutAt: new Date() } });
  await expect(doc({ op: 'list' })).rejects.toThrow();
});
it('does not create a header after failed conversion and does not print a key for a blocked room', async () => {
  const { p, booking, owner, policy, room, register, preview, run, admit } =
    await admissionFixture();
  const [choice] = (await preview()).options;
  await expect(run(admit(choice))).rejects.toThrow();
  expect(await db.$queryRaw`select id from stay_headers where booking=${booking}`).toEqual([]);
  await register();
  await run(admit(choice));
  await policy('room-keys', { enabled: true, reprints: 0, requiresCard: false });
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomBlock',${room},'{"condition":"Maintenance"}',${owner.id})`;
  await expect(
    registerDesk.stayDocument(owner, p, {
      op: 'issue',
      booking,
      segment: booking,
      kind: 'key',
      revision: 1,
      copy: 0,
      id: uuid(),
    }),
  ).rejects.toThrow();
});

import { changeInput } from './residence.js';
import { night, deskFolios } from '../foundation/desk.js';
async function changing(threshold = 500000) {
  const f = await admissionFixture();
  const { p, owner, booking, desk, register, admit, run, preview, policy } = f;
  await register();
  await run(admit((await preview()).options[0]));
  await policy('residence', {
    enabled: true,
    dates: true,
    moves: true,
    requests: true,
    occupants: true,
    consent: true,
    threshold,
    approveMoves: false,
  });
  const alt = (await db.room.create({ data: { propertyId: p, number: '002' } })).id;
  await db.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity,verified_by,approved_by)values(${p},${alt},'102','DBL',2,${desk.id},${owner.id})`;
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${uuid()},'RoomType',${alt},'{"type":"DBL","capacity":"2"}',${owner.id})`;
  await db.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version) values(${p},${alt},${desk.id},'Released',2)`;
  await db.$executeRaw`update hotel_controls set data='{"type":"DBL","nightly":"123.00"}' where property_id=${p} and kind='Rate'`;
  const call = async (body: object, user = owner, step = 'verified') =>
    registerDesk.residenceChange(user, p, changeInput.parse({ booking, ...body }), step);
  const draft = async (body: object) => {
    const fields = { consent: 'ACK-001', ...body };
    const a = await call({ op: 'preview', ...fields });
    if (!('token' in a)) throw Error('Missing preview');
    return { op: 'submit', id: uuid(), token: a.token, ...fields };
  };
  return {
    ...f,
    call,
    draft,
    alt,
    day: (n: number) => new Date(Date.now() + 3600000 + 86400000 * n).toISOString().slice(0, 10),
  };
}
it('refuses a conflicting extension, missing consent, denied staff and over-capacity occupants', async () => {
  const { p, booking, desk, call, draft, day } = await changing();
  await expect(call({ op: 'list' }, desk)).rejects.toThrow();
  await expect(draft({ party: 3 })).rejects.toThrow();
  await expect(call(await draft({ request: 'COT-1', consent: undefined }))).rejects.toThrow();
  const x = await draft({ departure: day(3) });
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state) select property_id,${uuid()},room,'NEXT',departure,departure+2,plan,nightly,'Confirmed' from hotel_bookings where id=${booking}`;
  await expect(call(x)).rejects.toThrow();
  expect(
    await db.$queryRaw`select night from hotel_nights where property_id=${p} and booking=${booking}`,
  ).toHaveLength(2);
});
import { OrderService } from '../order/order.service.js';
import { registerOutput } from '../printer/register.js';
import { PDFPage } from 'pdf-lib';
import { PricingService } from '../cart/pricing.service.js';
import { CartService } from '../cart/cart.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { PmsService } from '../pms/pms.service.js';
import { FirsService } from '../firs/firs.service.js';
it('F07 retains one QR room charge through a move and marks the second desktop print', async () => {
  const { p, room, booking, owner, alt, fields, draft, call } = await changing();
  const cfg = new ConfigService({
    nodeEnv: 'test',
    hotel: { vatRate: 0.075, serviceChargeRate: 0 },
    firs: { mode: 'disabled' },
    pms: { adapter: 'local_ledger' },
    guestPhoneRetentionDays: 30,
  });
  const pricing = new PricingService(cfg),
    carts = new CartService(db, pricing),
    audit = new AuditService(db);
  const orders = new OrderService(
    db,
    pricing,
    carts,
    new ConsentService(db, secure, cfg),
    new RoomChargeService(db, secure, audit),
    new PmsService(db, cfg),
    new FirsService(db, cfg, audit),
    cfg,
  );
  const outlet = await db.outlet.create({
    data: {
      propertyId: p,
      nameI18n: { en: 'Dining' },
      type: 'restaurant',
      daypartConfig: [{ daypart: 'all_day', start: '00:00', end: '00:00' }],
    },
  });
  const session = await db.guestSession.create({
    data: { outletId: outlet.id, roomId: room, qrToken: uuid(), signedTokenHash: uuid() },
  });
  expect(session.orderChannel).toBe('guest_qr');
  const item = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: uuid(),
      baseNameI18n: { en: 'Dinner' },
      baseDescI18n: { en: 'F07' },
      allergenTags: [],
      dietaryTags: [],
    },
  });
  const binding = await db.outletMenuItem.create({
    data: {
      outletId: outlet.id,
      menuItemId: item.id,
      priceMinor: 2500,
      currency: 'NGN',
      availabilityWindows: ['all_day'],
    },
  });
  const cart = await carts.addItem(session.id, outlet.id, {
    outletMenuItemId: binding.id,
    quantity: 1,
    selectedModifiers: [],
    notes: null,
    allergenAcknowledgements: [],
  });
  const place = () =>
    orders.placeOrder(
      session.id,
      {
        cartId: cart.cartId,
        paymentMethod: 'room_charge',
        buyer: null,
        scheduledFor: null,
        allergenAcknowledgements: [cart.items[0]!.id],
        roomCharge: { roomNumber: '001', guestName: fields.name },
        notify: null,
      },
      'order-' + session.id,
    );
  const { order: bill } = await place();
  expect((await place()).order.id).toBe(bill.id);
  const folios = () => db.$transaction((tx) => deskFolios({ tx, p, currency: 'NGN' }));
  expect(await folios()).toMatchObject([{ id: booking, room, due: 2500 }]);
  const print = () =>
    orders.getStaffOrderPrint(
      bill.id,
      outlet.id,
      owner,
      'sales',
      '76mm',
      false,
      async (kind) =>
        (await registerOutput(db, owner.id, p, outlet.id, bill, kind, 'desktop')).repeat,
    );
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const first = await print();
    expect(first.reprint).toBe(false);
    expect(first.bytes.length).toBeGreaterThan(500);
    expect(draw.mock.calls.some(([text]) => text.includes('REPRINT'))).toBe(false);
    draw.mockClear();
    const move = await draft({ room: '002' });
    await Promise.all([call(move), call(move)]);
    draw.mockClear();
    const copy = await print();
    expect(copy.reprint).toBe(true);
    expect(draw.mock.calls.some(([text]) => text.includes('REPRINT'))).toBe(true);
  } finally {
    draw.mockRestore();
  }
  expect(await db.pmsPosting.count({ where: { orderId: bill.id } })).toBe(1);
  expect(await db.order.count({ where: { guestSessionId: session.id } })).toBe(1);
  expect(await folios()).toMatchObject([{ id: booking, room: alt, due: 2500 }]);
});
it('rechecks destination release and replays one move with cleaning and a late restaurant posting', async () => {
  const { p, booking, room, alt, call, draft } = await changing();
  const x = await draft({ room: '002' });
  await db.$executeRaw`update hotel_room_work set state='Rework',version=version+1 where room=${alt}`;
  await expect(call(x)).rejects.toThrow();
  await db.$executeRaw`update hotel_room_work set state='Released',version=version+1 where room=${alt}`;
  await expect(call(x)).rejects.toThrow();
  const outlet = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Terrace' }, type: 'restaurant' },
  });
  const bill = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet.id,
      number: uuid(),
      roomId: room,
      roomStayId: booking,
      paymentMethod: 'room_charge',
      status: 'completed',
      subtotalMinor: 2500,
      totalMinor: 2500,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  const y = await draft({ room: '002' });
  await Promise.all([call(y), call(y)]);
  await expect(call({ ...y, room: '003' })).rejects.toThrow();
  expect(await db.roomStay.count({ where: { folioGroupId: booking } })).toBe(1);
  await db.$queryRaw`select start_room_turnover(${booking})::text`;
  expect(
    await db.$queryRaw`select count(*)::int n from room_turnovers where segment=${booking} and room=${room}`,
  ).toEqual([{ n: 1 }]);
  expect(await db.$queryRaw`select state from hotel_room_work where room=${room}`).toEqual([
    { state: 'Rework' },
  ]);
  expect(await db.$queryRaw`select room from hotel_nights where booking=${booking}`).toEqual([
    { room: alt },
    { room: alt },
  ]);
  const folios = () => db.$transaction((tx) => deskFolios({ tx, p, currency: 'NGN' }));
  expect((await folios())[0].blocked).toBe(true);
  await db.pmsPosting.create({
    data: {
      orderId: bill.id,
      pmsVendor: 'local_ledger',
      pmsFolioRef: 'RES-001',
      amountMinor: 2500,
      status: 'posted',
      idempotencyKey: uuid(),
    },
  });
  expect(await folios()).toMatchObject([{ id: booking, room: alt, blocked: false, due: 2500 }]);
  expect(await call(await draft({ request: 'COT-2' }))).toMatchObject({ state: 'Applied' });
});
it('requires a separate authenticated reviewer and preserves the paid balance on extension and shortening', async () => {
  const { call, draft, member, owner, day, booking } = await changing(0);
  const x = await draft({ departure: day(3) });
  expect(await call(x)).toMatchObject({ state: 'Pending' });
  const other = await member('group_admin');
  const review = { op: 'review', id: x.id, token: x.token, accept: true };
  await expect(call(review, owner)).rejects.toThrow();
  await expect(call(review, other, 'invalid')).rejects.toThrow();
  await call(review, other);
  const root = () => db.roomStay.findUniqueOrThrow({ where: { id: booking } });
  expect((await root()).stayCharges).toMatchObject({ accommodation: 36900, paid: 24600 });
  const y = await draft({ departure: day(2) });
  await call(y);
  await call({ ...review, id: y.id, token: y.token }, other);
  expect((await root()).stayCharges).toMatchObject({ accommodation: 24600, paid: 24600 });
  await expect(draft({ departure: day(1) })).rejects.toThrow();
});
it('keeps companion registration separate from a priced place and preserves a released record', async () => {
  const { call, draft, send, add, fields, p, booking } = await changing();
  const companion = {
    ...add,
    role: 'Companion',
    fields: { ...fields, name: 'Synthetic Other', address: 'Another Street' },
  };
  await expect(send(companion)).rejects.toThrow();
  await call(await draft({ party: 2 }));
  const row = await send(companion);
  await expect(draft({ party: 1 })).rejects.toThrow();
  await call(await draft({ party: 1, release: row.id }));
  expect(
    await db.$queryRaw`select role,departed is null present from stay_occupants where property_id=${p} and stay=${booking} order by role`,
  ).toEqual([
    { role: 'Companion', present: false },
    { role: 'Lead', present: true },
  ]);
});
it('rejects stale approvals and supports a recorded independent rejection', async () => {
  const { call, draft, member, booking } = await changing(0);
  const change = await draft({ request: 'BED-1' });
  await call(change);
  const reviewer = await member('group_admin');
  await db.$executeRaw`update hotel_bookings set revision=revision+1 where id=${booking}`;
  const x = { op: 'review', token: change.token, id: change.id };
  await expect(call({ ...x, accept: true }, reviewer)).rejects.toThrow();
  expect(await call({ ...x, accept: false }, reviewer)).toEqual({ state: 'Rejected' });
});
import { folioInput, splitBalance } from './folio-desk.js';
import { entries, lodging } from '../foundation/folio-ledger.js';
import { bookings as ledgerBookings } from '../foundation/booking-lifecycle.js';
async function ledgerFixture(overrides: object = {}) {
  const f = await admissionFixture(overrides);
  const { p, owner, booking, policy } = f;
  await policy('advances', { enabled: true, importMatch: true });
  await policy('folios', { enabled: true, nightRun: true, byAmount: true, byLine: true });
  const call = async (body: object, user = owner, step = 'verified') =>
    registerDesk.folioAction(user, p, folioInput.parse({ booking, ...body }), step);
  const list = async () => {
    const v = await call({ op: 'list' });
    if (!('token' in v)) throw Error('Missing statement');
    return v;
  };
  const propose = async (total: string, reference: string) => {
    const x = {
      op: 'match',
      id: uuid(),
      token: (await list()).token,
      total,
      reference,
      day: '2026-01-01',
    };
    await call(x);
    return { op: 'review', id: uuid(), proposal: x.id, token: x.token, accept: true };
  };
  return { ...f, call, list, propose };
}
it('matches imported advances independently in parts, prevents double allocation and protects immutable entries', async () => {
  const { p, booking, call, list, propose, register, run, admit, preview, desk, member, owner } =
    await ledgerFixture();
  await expect(call({ op: 'list' }, desk)).rejects.toThrow();
  await register();
  await expect(run(admit((await preview()).options[0]))).rejects.toThrow();
  const second = await member('group_admin');
  const x = await propose('100', 'QA-MATCH1');
  await expect(call(x)).rejects.toThrow();
  await expect(call(x, second, 'bad')).rejects.toThrow();
  await Promise.all([call(x, second), call(x, second)]);
  expect(await list()).toMatchObject({ unmatched: 14600, verified: 10000, applied: 0 });
  await expect(propose('147', 'QA-BAD')).rejects.toThrow();
  await expect(call(await propose('100', 'QA-MATCH1'), second)).rejects.toThrow();
  await call(await propose('146', 'QA-MATCH2'), second);
  await run(admit((await preview()).options[0]));
  expect(await list()).toMatchObject({
    paid: 24600,
    verified: 24600,
    applied: 24600,
    unmatched: 0,
    due: 0,
  });
  await expect(
    db.$executeRaw`update folio_entries set amount=1 where booking=${booking}`,
  ).rejects.toThrow();
  await expect(
    db.$executeRaw`delete from folio_entries where booking=${booking}`,
  ).rejects.toThrow();
  expect(await db.$queryRaw`select event from store_postings where property_id=${p}`).toEqual([]);
  expect(await db.$transaction(async (tx) => entries(await context(tx, p, owner), uuid()))).toEqual(
    [],
  );
});
it('reconciles split amounts and selected service lines and refuses a stale bill', async () => {
  const { booking, call, list, propose, member, register, run, admit, preview } =
    await ledgerFixture();
  const second = await member('group_admin');
  await call(await propose('246', 'QA-PAID'), second);
  await register();
  await run(admit((await preview()).options[0]));
  const extras = async (n: number) =>
    db.roomStay.update({
      where: { id: booking },
      data: {
        stayCharges: { currency: 'NGN', paid: 24600, accommodation: 24600, revision: 2, other: n },
      },
    });
  await extras(20000);
  const token = (await list()).token;
  const x = { op: 'amount', id: uuid(), token, total: '100.01' };
  await call(x);
  await call(x);
  expect((await list()).bill).toMatchObject({ first: 10001, second: 9999, source: 20000 });
  await expect(call({ ...x, total: '120' })).rejects.toThrow();
  await expect(call({ ...x, id: uuid() })).rejects.toThrow();
  const y = { op: 'line', id: uuid(), token: (await list()).token, lines: [0] };
  await expect(call({ ...y, lines: [0, 0] })).rejects.toThrow();
  await call(y);
  expect((await list()).bill).toMatchObject({ first: 12300, second: 7700, lines: [0] });
  await extras(25000);
  await expect(call({ ...y, id: uuid() })).rejects.toThrow();
  expect((await list()).bill).toBeUndefined();
  expect(() =>
    splitBalance(
      [{ label: 'A', value: 10 }],
      0,
      folioInput.parse({ ...y, lines: [0] }) as Extract<
        ReturnType<typeof folioInput.parse>,
        { op: 'line' }
      >,
    ),
  ).toThrow();
});
it('resumes nightly posting and reverses only the changed service day', async () => {
  const { p, booking, owner, register, run, admit, preview } = await admissionFixture();
  await register();
  await run(admit((await preview()).options[0]));
  await db.$transaction(async (tx) => {
    const c = await context(tx, p, owner),
      b = (await ledgerBookings(c)).find((v) => v.id === booking)!;
    await lodging(c, b, 'run');
    expect(await entries(c, booking)).toHaveLength(0);
    c.today = b.departure;
    await lodging(c, b, 'run', b.arrival);
    await lodging(c, b, 'run', b.arrival);
    expect(await entries(c, booking)).toHaveLength(1);
    await lodging(c, b, 'run');
    await lodging(c, b, 'settle');
    expect(await entries(c, booking)).toHaveLength(2);
    const revised = {
      ...b,
      revision: b.revision + 1,
      total: 25300,
      price: {
        plan: b.plan,
        revision: 2,
        managed: true,
        inclusive: true,
        taxBps: 0,
        total: 25300,
        requiresApproval: false,
        lines: [12300, 13000].map((total, i) => ({
          total,
          base: total,
          date: i
            ? new Date(Date.parse(b.arrival) + 86400000).toISOString().slice(0, 10)
            : b.arrival,
          name: 'Rate',
          category: 'Standard',
          terms: 'Accepted',
          supplement: 0,
          discount: 0,
          tax: 0,
          fee: 0,
        })),
      },
    };
    await lodging(c, revised, 'revise');
    await lodging(c, revised, 'revise');
    const rows = await entries(c, booking);
    expect(rows.filter((e) => e.kind === 'reverse' && e.parent)).toHaveLength(1);
    expect(rows.reduce((n, e) => n + e.amount, 0)).toBe(25300);
  });
});

import { vi } from 'vitest';
import { reservations } from '../foundation/rooms.js';
import { enqueue, incident } from '../payment/paystack-inbox.js';
import type { CollectionsService } from '../payment/collections.service.js';
async function receiptFixture(overrides: object = {}, limit = 250) {
  const f = await ledgerFixture(overrides);
  const { p, booking, policy, member, owner, list, call } = f;
  await db.$executeRaw`update hotel_bookings set deposit=0 where id=${booking}`;
  await policy('receipts', {
    enabled: true,
    cash: true,
    pos: true,
    transfer: true,
    paystack: true,
    merchant: 'TD-01',
    limit,
    validMinutes: 15,
    remindMinutes: 5,
  });
  const supervisor = await member('group_admin');
  const claim = async (method: string, reference: string, total = '100') => {
    const id = uuid(),
      token = (await list()).token;
    await call({ op: 'claim', id, token, method, total, reference });
    return { claim: id, token };
  };
  const legacy = (k: string, v: Record<string, string>) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return reservations(
        await context(tx, p, owner),
        k,
        { booking, account: 'Bank', reference: uuid(), ...v },
        uuid(),
      );
    });
  return { ...f, supervisor, claim, legacy };
}
it('requires independent authenticated approval and collection, deduplicates cash and applies mixed partial payments', async () => {
  const { list, claim, call, supervisor, member, open, legacy } = await receiptFixture();
  await expect(legacy('Deposit', { direction: 'Receipt', total: '1' })).rejects.toThrow();
  await expect(claim('cash', 'TOO-LARGE', '247')).rejects.toThrow();
  const q = await claim('cash', 'CASH-01');
  expect((await open(supervisor)).paymentAlerts?.join()).toContain('cash pending');
  expect((await list()).paid).toBe(0);
  await expect(claim('pos', 'OTHER')).rejects.toThrow();
  const approve = { ...q, id: uuid(), op: 'approveCash' };
  await expect(call(approve)).rejects.toThrow();
  await expect(call(approve, supervisor, 'bad')).rejects.toThrow();
  await call(approve, supervisor);
  expect((await list()).paid).toBe(0);
  const collect = { ...q, id: uuid(), op: 'collectCash', approval: approve.id };
  await expect(call(collect, await member('group_admin'))).rejects.toThrow();
  await expect(call(collect, supervisor, 'bad')).rejects.toThrow();
  await Promise.all([call(collect, supervisor), call(collect, supervisor)]);
  expect(await list()).toMatchObject({ paid: 10000, due: 14600 });
  await expect(claim('pos', 'cash-01')).rejects.toThrow();
  const pos = await claim('pos', 'POS-01', '146');
  await call(
    {
      ...pos,
      id: uuid(),
      op: 'verify',
      currency: 'NGN',
      merchant: 'TD-01',
      total: '146',
      reference: 'POS-01',
      evidence: 'TID-01',
    },
    supervisor,
  );
  expect(await list()).toMatchObject({ paid: 24600, due: 0 });
  await legacy('Deposit', { direction: 'Refund', total: '5' });
  expect(await list()).toMatchObject({ paid: 24100, due: 500, verified: 24100 });
});
it('quarantines wrong beneficiary, reference, currency, short and excess transfers, preserving review history', async () => {
  const { claim, call, supervisor, list, p } = await receiptFixture();
  const q = await claim('transfer', 'TX01');
  const queue = await db.$transaction((tx) =>
    receptionDesk(tx, supervisor, { propertyId: p, tab: 'Today', queue: 'Pending transfers' }),
  );
  expect(queue.work?.total).toBe(1);
  const check = {
    ...q,
    op: 'verify',
    currency: 'NGN',
    merchant: 'TD-01',
    reference: 'TX01',
    total: '100',
    evidence: 'STATEMENT-1',
  };
  await expect(call({ ...check, id: uuid() })).rejects.toThrow();
  for (const change of [
    { total: '99.99' },
    { total: '100.01' },
    { currency: 'USD' },
    { reference: 'TX02' },
    { merchant: 'TD-02' },
  ]) {
    expect(await call({ ...check, id: uuid(), ...change }, supervisor)).toMatchObject({
      message: expect.stringContaining('Pending accounts'),
    });
    expect(await list()).toMatchObject({ paid: 0, blocked: true });
  }
  expect(await db.auditLog.count({ where: { propertyId: p, action: 'folio.verify' } })).toBe(5);
  await call({ ...q, id: uuid(), op: 'dismiss', evidence: 'Wrong beneficiary' }, supervisor);
  expect(await list()).toMatchObject({ paid: 0, blocked: false });
});
it('isolates delayed Paystack verification, duplicate callbacks and refund or reversal reports after departure', async () => {
  const { claim, list, p, booking, supervisor, run, admit, preview, register, legacy, open } =
    await receiptFixture();
  const ref = uuid(),
    q = await claim('paystack', ref, '246');
  let amount = 0;
  const gateway = {
    folioGateway: async () => ({
      keys: { secretKey: 'sk_live_fixture' },
      verify: async () => {
        if (!amount) throw Error('Delay');
        return {
          id: uuid(),
          amount,
          reference: ref,
          status: 'success',
          channel: 'card',
          currency: 'NGN',
          paid_at: new Date().toISOString(),
        };
      },
    }),
  };
  const controller = new ReceptionWorkspaceController(
    db,
    { verifyStepUp: () => true } as unknown as AuthService,
    secure,
    gateway as unknown as CollectionsService,
  );
  const check = (id = uuid()) =>
    controller.folioAction(
      supervisor,
      p,
      folioInput.parse({ ...q, booking, id, op: 'checkOnline' }),
      'verified',
    );
  await check();
  amount = 24599;
  await check();
  expect((await list()).paid).toBe(0);
  amount = 24600;
  const verification = uuid();
  await check(verification);
  await check(verification);
  expect((await list()).paid).toBe(24600);
  await register();
  const arrival = admit((await preview()).options[0]);
  await run(arrival);
  expect(await run(arrival)).toMatchObject({ stay: booking, message: 'Already recorded' });
  expect(await list()).toMatchObject({ paid: 24600, applied: 24600 });
  expect(
    await db.$queryRaw`select role from stay_occupants where property_id=${p} and stay=${booking}`,
  ).toEqual([{ role: 'Lead' }]);
  expect(
    await db.$queryRaw`select stay from stay_segments where property_id=${p} and booking=${booking}`,
  ).toEqual([{ stay: booking }]);
  await legacy('Departure', { total: '0' });
  for (const event of ['refund.processed', 'charge.dispute.create', 'charge.reversed']) {
    const report = {
      event,
      data: {
        id: uuid(),
        reference: ref,
        transaction_reference: ref,
        currency: 'NGN',
        amount: 24600,
      },
    };
    await enqueue(db, p, report);
    expect(await enqueue(db, p, report)).toMatchObject({ duplicate: true });
    await incident(db, p, report);
    await incident(db, p, report);
    expect((await open(supervisor)).paymentAlerts?.join()).toContain(event);
  }
  expect(
    await db.$queryRaw`select amount::int from folio_entries where booking=${booking} and kind='advance'`,
  ).toEqual([{ amount: 24600 }]);
  expect(
    (await db.roomStay.findUniqueOrThrow({ where: { id: booking } })).checkedOutAt,
  ).toBeTruthy();
});
it('expires cash approval without auto-collection, requires a new supervisor decision and blocks prior approval reuse', async () => {
  const { claim, call, list, supervisor, member } = await receiptFixture();
  const request = await claim('cash', 'CASH-EXP');
  const id = uuid();
  await call({ ...request, id, op: 'approveCash' }, supervisor);
  const collect = { ...request, op: 'collectCash', id: uuid(), approval: id };
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60000);
  try {
    await expect(call(collect, supervisor)).rejects.toThrow();
    expect((await list()).paid).toBe(0);
    const next = await member('group_admin');
    const approval = uuid();
    await call({ ...request, id: approval, op: 'approveCash' }, next);
    clock.mockRestore();
    await expect(call(collect, supervisor)).rejects.toThrow();
    await call({ ...collect, approval }, next);
    expect((await list()).paid).toBe(10000);
  } finally {
    clock.mockRestore();
  }
});
it('protects in-house extras from checkout bypass and reconciles the final partial receipt on the root', async () => {
  const { booking, register, claim, supervisor, call, run, admit, preview, list, legacy } =
    await receiptFixture();
  const pay = async (reference: string, total: string) => {
    const q = await claim('transfer', reference, total);
    await call(
      {
        ...q,
        op: 'verify',
        id: uuid(),
        reference,
        total,
        merchant: 'TD-01',
        currency: 'NGN',
        evidence: 'BANK-7',
      },
      supervisor,
    );
  };
  await pay('ADV-01', '246');
  await register();
  await run(admit((await preview()).options[0]));
  await db.roomStay.update({
    where: { id: booking },
    data: {
      stayCharges: { currency: 'NGN', paid: 24600, accommodation: 24600, revision: 2, other: 1234 },
    },
  });
  await expect(legacy('Departure', { total: '12.34' })).rejects.toThrow();
  await pay('EXTRA-01', '12.34');
  expect(await list()).toMatchObject({ paid: 25834, applied: 25834, due: 0 });
  await legacy('Departure', { total: '0' });
  expect(
    await db.$queryRaw`select count(*)::int n from folio_entries where booking=${booking} and kind='settle'`,
  ).toEqual([{ n: 0 }]);
});

import { invoices } from '../foundation/management-accounts.js';
import { component } from '../foundation/company-fiscal.js';
async function corporate(extraLimit = 0) {
  const f = await receiptFixture({ creditLimit: 250 });
  const { booking, p, register, run, admit, preview, supervisor, policy, call, list, owner } = f;
  await register();
  const choice = (await preview()).options[0];
  await run(f.approve(choice), supervisor);
  await run(admit(choice));
  const [g] = await db.$queryRaw<
    { guest_id: string }[]
  >`select guest_id from guest_register where booking=${booking} and role='Lead'`;
  const profile = {
    code: 'ACME',
    name: 'Acme',
    agreement: 'AGR-1',
    ceiling: 200,
    extraLimit,
    term: 14,
    travellers: [g.guest_id],
    approvers: [supervisor.id],
    services: ['lodging'],
  };
  await policy('fiscal', {
    prefix: 'TD',
    effective: '2026-01-01',
    evidence: 'TAX-01',
    track: true,
  });
  await policy('debtors', { enabled: true, profiles: [profile] });
  const reserve = async (total: string, service = 'lodging') => {
    const id = uuid();
    await call({
      op: 'reserve',
      token: (await list()).token,
      id,
      company: 'ACME',
      service,
      total,
      evidence: 'TRAVEL-1',
    });
    return id;
  };
  const review = async (
    reservation: string,
    approve = true,
    user = supervisor,
    step = 'verified',
  ) =>
    call(
      {
        op: 'creditReview',
        id: uuid(),
        reservation,
        approve,
        evidence: 'APP-1',
        token: (await list()).token,
      },
      user,
      step,
    );
  const action = async (
    kind: string,
    fields: Record<string, string>,
    user = owner,
    id = uuid(),
  ) => {
    await db.$transaction(async (tx) => {
      await lock(tx, p);
      return command(await context(tx, p, user), {
        kind,
        fields,
        id,
        reason: 'QA decision evidence',
      });
    });
    return id;
  };
  return { ...f, reserve, review, action, profile };
}
it('serialises competing claims for the last credit, protects eligibility and requires independent step-up', async () => {
  const { reserve, review, owner, supervisor, member, legacy, list, open, booking, p } =
    await corporate();
  await expect(reserve('10', 'extras')).rejects.toThrow();
  const both = await Promise.allSettled([reserve('200'), reserve('200')]);
  expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  const id = both.find((x) => x.status === 'fulfilled')!.value;
  expect((await open(supervisor)).paymentAlerts?.join()).toContain('company credit');
  await expect(legacy('Departure', { total: '246' })).rejects.toThrow();
  await expect(review(id, true, owner)).rejects.toThrow();
  await expect(review(id, true, await member('group_admin'))).rejects.toThrow();
  await expect(review(id, true, supervisor, 'bad')).rejects.toThrow();
  await review(id);
  expect(await list()).toMatchObject({ company: 20000, due: 4600, paid: 0 });
  await expect(reserve('1')).rejects.toThrow();
  await review(id, false);
  expect(await list()).toMatchObject({ company: 0, due: 24600 });
  await db.$executeRaw`update guest_register set guest_id=${uuid()} where property_id=${p} and booking=${booking}`;
  await expect(reserve('5')).rejects.toThrow();
});
it('caps credit exceptions, bills once at departure, keeps personal extras separate and records fiscal corrections', async () => {
  const { p, booking, reserve, review, legacy, claim, supervisor, call, list, owner, action } =
    await corporate(20);
  await expect(reserve('221')).rejects.toThrow();
  const id = await reserve('220');
  expect((await list()).credit?.holds[0].exception).toBe(true);
  await review(id);
  await db.roomStay.update({
    where: { id: booking },
    data: {
      stayCharges: { currency: 'NGN', paid: 0, accommodation: 24600, revision: 2, other: 1234 },
    },
  });
  expect(await list()).toMatchObject({ due: 3834, company: 22000 });
  const q = await claim('transfer', 'EX-01', '38.34');
  await call(
    {
      ...q,
      op: 'verify',
      id: uuid(),
      reference: 'EX-01',
      currency: 'NGN',
      merchant: 'TD-01',
      total: '38.34',
      evidence: 'BANK-1',
    },
    supervisor,
  );
  await legacy('Departure', { total: '0' });
  await expect(legacy('Departure', { total: '0' })).rejects.toThrow();
  const read = () =>
    db.$transaction(async (tx) => {
      const c = await context(tx, p, owner);
      return invoices(c.controls, c.today);
    });
  const bills = await read();
  expect(bills).toMatchObject([{ party: 'ACME', face: '220.00', outstanding: '220.00' }]);
  const invoice = bills[0].code;
  const ticket = await action('CreditBill', { invoice, total: '20', reference: 'NOTE-1' });
  await expect(action('Approve', { ticket })).rejects.toThrow();
  await action('Approve', { ticket }, supervisor);
  expect((await read())[0].outstanding).toBe('200.00');
  const fiscal = await db.$queryRaw<
    { number: string; original: string | null }[]
  >`select number,original from reception_fiscal where property_id=${p} order by created`;
  expect(fiscal).toHaveLength(2);
  expect(fiscal[1].original).toBe(invoice);
  expect(fiscal[1].number).toContain('TD-CN-');
  for (const outcomeFiscal of ['Exception', 'Acknowledged']) {
    const task = await action('FiscalDecision', {
      code: invoice,
      outcomeFiscal,
      reference: 'TEST-1',
    });
    await action('Approve', { ticket: task }, supervisor);
  }
  expect(
    await db.$queryRaw`select data->>'status' status from hotel_controls where property_id=${p} and kind='FiscalStatus' and code=${invoice}`,
  ).toEqual([{ status: 'Acknowledged' }]);
  await expect(
    db.$executeRaw`delete from reception_fiscal where property_id=${p}`,
  ).rejects.toThrow();
});
it('keeps the last kobo across split inclusive tax and fee allocations', () => {
  expect(component(3, 50, 100)).toBe(2);
  expect(component(2147483647, 2147483646, 2147483647)).toBe(2147483646);
});
it('serialises the same remaining company limit across distinct occupied folios and restores availability after release', async () => {
  const { booking, p, owner, review } = await corporate();
  const next = uuid();
  const room = await db.room.create({ data: { propertyId: p, number: '111' } });
  await db.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state)
 select property_id,${next},${room.id},'RES-111',arrival,departure,plan,nightly,'Confirmed' from hotel_bookings where id=${booking}`;
  await db.roomStay.create({
    data: {
      id: next,
      roomId: room.id,
      source: 'desk_pilot',
      folioRef: 'RES-111',
      guestNameDigest: 'test',
      checkedInAt: new Date(),
      canCharge: true,
      stayCharges: { currency: 'NGN', paid: 0, revision: 1, accommodation: 24600, other: 0 },
    },
  });
  await db.$executeRaw`insert into guest_register(property_id,id,booking,guest_id,room,role,registration_version,sealed,name_key,charge_digest,creator,arrived,retain_until)
 select property_id,${uuid()},${next},guest_id,${room.id},role,registration_version,sealed,name_key,charge_digest,creator,arrived,retain_until from guest_register where booking=${booking}`;
  const action = (b: string, fields: object) =>
    registerDesk.folioAction(owner, p, folioInput.parse({ booking: b, ...fields }), 'verified');
  const request = async (b: string) => {
    const data = await action(b, { op: 'list' });
    if (!('token' in data)) throw Error('Missing statement');
    return {
      op: 'reserve',
      company: 'ACME',
      service: 'lodging',
      id: uuid(),
      token: data.token,
      total: '200',
      evidence: 'AUTH-1',
    };
  };
  const x = await request(booking),
    y = await request(next);
  const both = await Promise.allSettled([action(booking, x), action(next, y)]);
  expect(both.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
  const first = both[0].status === 'fulfilled';
  if (first) await review(x.id, false);
  else {
    const d = await action(next, { op: 'list' });
    if (!('token' in d)) throw Error('No statement');
    await action(next, {
      op: 'creditReview',
      evidence: 'CANCEL',
      approve: false,
      reservation: y.id,
      token: d.token,
      id: uuid(),
    });
  }
  const loser = first ? next : booking;
  await action(loser, await request(loser));
  expect(
    await db.$queryRaw`select amount from reception_credit where property_id=${p} and state='reserved'`,
  ).toEqual([{ amount: 20000 }]);
});
it('settles NGN 98,000 including a prior shift advance, preserves current collections and serialises guest copies', async () => {
  const {
    claim,
    call,
    supervisor,
    owner,
    desk,
    p,
    booking,
    list,
    register,
    preview,
    run,
    admit,
    legacy,
    policy,
  } = await receiptFixture({}, 100000);
  await db.$executeRaw`update hotel_bookings set nightly=4900000 where id=${booking}`;
  const bank = async (reference: string, total: string) => {
    const q = await claim('transfer', reference, total);
    await call(
      {
        ...q,
        id: uuid(),
        op: 'verify',
        currency: 'NGN',
        merchant: 'TD-01',
        reference,
        total,
        evidence: 'BANK-1',
      },
      supervisor,
    );
  };
  // Record the advance on the preceding open day. Posting dates are immutable.
  await db.$executeRaw`insert into lodging_calendar(property_id,day,cutoff,automatic,enabled)
    values (${p},(now() at time zone 'Africa/Lagos')::date-1,'04:00',false,true)`;
  await bank('ADV-01', '30000');
  await db.$executeRaw`update lodging_calendar set enabled=false where property_id=${p}`;
  const cash = await claim('cash', 'CASH-01', '18000');
  const approval = uuid();
  await call({ ...cash, id: approval, op: 'approveCash' }, supervisor);
  await call({ ...cash, id: uuid(), op: 'collectCash', approval }, supervisor);
  await bank('TX-02', '50000');
  expect(await list()).toMatchObject({ paid: 9800000, due: 0 });
  await register();
  await run(admit((await preview()).options[0]));
  const read = () =>
    db.$transaction(async (tx) => {
      const c = await context(tx, p, owner);
      return night(c, c.today);
    });
  const issue = {
    op: 'issue' as const,
    booking,
    kind: 'Receipt' as const,
    serial: 1,
    paper: '58mm' as const,
  };
  await expect(registerDesk.finalDocuments(owner, p, issue)).rejects.toThrow();
  await legacy('Departure', { total: '0' });
  const report = await read();
  expect(report).toMatchObject({
    cash: 1800000,
    bank: 5000000,
    room: 9800000,
    receivable: 0,
    advances: -3000000,
  });
  await expect(registerDesk.finalDocuments(owner, p, issue)).rejects.toThrow();
  await policy('documents', { enabled: true, copies: true, invoice: true });
  await expect(registerDesk.finalDocuments(desk, p, issue)).rejects.toThrow();
  for (const [kind, paper] of [
    ['Folio', 'a4'],
    ['Invoice', '80mm'],
    ['Receipt', '58mm'],
  ] as const) {
    const doc = await registerDesk.finalDocuments(owner, p, { ...issue, kind, paper });
    expect(Buffer.from(doc.pdf!, 'base64').subarray(0, 4).toString()).toBe('%PDF');
  }
  await expect(registerDesk.finalDocuments(owner, p, issue)).rejects.toThrow();
  const copy = { ...issue, serial: 2, paper: 'a4' as const };
  await expect(registerDesk.finalDocuments(owner, p, copy, 'bad')).rejects.toThrow();
  const results = await Promise.allSettled(
    [1, 2].map(() => registerDesk.finalDocuments(owner, p, copy, 'verified')),
  );
  expect(results.filter((r) => r.status === 'fulfilled')).toMatchObject([
    { value: { title: 'COPY 1 · Guest Receipt' } },
  ]);
  expect((await read()).key).toBe(report.key);
});

async function drawerFixture() {
  const f = await receiptFixture();
  const { p, policy, member } = f;
  const reviewer = await member('group_admin');
  const { read } = await import('../foundation/controls.js');
  const act = (user: typeof f.owner, kind: string, fields: Record<string, string>, id = uuid()) =>
    db.$transaction(async (tx) => {
      await lock(tx, p);
      return command(await context(tx, p, user), {
        kind,
        id,
        reason: 'Verified QA evidence',
        fields,
      });
    });
  const view = (user: typeof f.owner) =>
    db.$transaction(async (tx) => read(await context(tx, p, user)));
  const shifts = {
    enabled: true,
    drawers: 'Lobby|Main\nOffice|Safe',
    floatLimit: 5000,
    dropLimit: 3000,
    varianceLimit: 500,
    rosterRequired: false,
  };
  await expect(policy('shifts', { ...shifts, drawers: 'A|Main\nB|main' })).rejects.toThrow();
  await policy('shifts', shifts);
  await policy('handover', { dueMinutes: 45 });
  const receive = (user: typeof f.owner, stationTill = 'Lobby · Main') =>
    act(user, 'OpenDrawer', { stationTill, shiftName: 'Evening', countedFloat: '5000' });
  return { ...f, act, view, receive, reviewer };
}
it('reception drawer: preserves a ₦1,000 shortage beside a delayed transfer until independent resolution', async () => {
  const { owner, supervisor, reviewer, act, view, receive, claim, call, p } = await drawerFixture();
  await expect(claim('transfer', 'T-001')).rejects.toThrow(/Open a reception/);
  await receive(owner);
  await expect(receive(supervisor)).rejects.toThrow(/custody/);
  await expect(receive(owner, 'Office · Safe')).rejects.toThrow(/custody/);
  const q = await claim('transfer', 'T-001');
  const before = await view(owner);
  expect(before.forms.CloseDrawer.hint).not.toContain('expected');
  const incoming = before.choices.incoming.find((x) => x.endsWith(supervisor.id))!;
  const fields = {
    custody: before.choices.custody[0],
    cashCount: '4000',
    posCount: '0',
    bankCount: '0',
    onlineCount: '0',
    batchReference: 'None',
    incoming,
    handoverNote: 'Delayed transfer',
  };
  const close = uuid();
  await act(owner, 'CloseDrawer', fields, close);
  await act(owner, 'CloseDrawer', fields, close);
  await expect(receive(supervisor)).rejects.toThrow();
  const offered = await view(supervisor);
  expect(offered.forms.AcceptDrawer.hint).toContain('difference ₦-1000.00');
  expect(offered.forms.AcceptDrawer.hint).toContain('bank counted ₦0.00 expected ₦0.00');
  expect(offered.forms.AcceptDrawer.hint).toContain('T-001 ₦100.00');
  const custodyOffer = offered.choices.custodyOffer[0];
  await expect(act(owner, 'AcceptDrawer', { custodyOffer })).rejects.toThrow();
  await act(supervisor, 'AcceptDrawer', { custodyOffer });
  const decision = { reviewShift: custodyOffer, evidenceRef: 'QA-1000' };
  await expect(act(reviewer, 'ResolveDrawer', decision)).rejects.toThrow(/pending claims/);
  await receive(supervisor);
  await call(
    {
      ...q,
      id: uuid(),
      op: 'verify',
      currency: 'NGN',
      merchant: 'TD-01',
      reference: 'T-001',
      total: '100',
      evidence: 'STATEMENT-1',
    },
    supervisor,
  );
  const rows = await db.$queryRaw<
    { actor: string; method: string; drawer: string }[]
  >`select actor,method,drawer from reception_shift_entries where property_id=${p} order by created`;
  expect(rows.map((r) => [r.actor, r.method])).toEqual([
    [owner.id, 'pending'],
    [supervisor.id, 'bank'],
  ]);
  expect(rows[0].drawer).not.toBe(rows[1].drawer);
  for (const user of [owner, supervisor])
    await expect(act(user, 'ResolveDrawer', decision)).rejects.toThrow();
  await act(reviewer, 'ResolveDrawer', decision);
  await expect(act(reviewer, 'ResolveDrawer', decision)).rejects.toThrow();
  const resolved = await view(reviewer);
  expect(resolved.choices.reviewShift).toEqual([]);
  expect(resolved.forms.ResolveDrawer.hint).toContain('Resolved');
  expect(resolved.forms.ResolveDrawer.hint).toContain('difference ₦-1000.00');
});
it('reception drawer: serialises ownership, separates safe drops, payouts and supervisor collections', async () => {
  const { p, owner, supervisor, reviewer, receive, act, view, claim, call, legacy } =
    await drawerFixture();
  const race = await Promise.allSettled([receive(owner), receive(owner)]);
  expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  await receive(supervisor, 'Office · Safe');
  const q = await claim('cash', 'CS-123');
  const approval = uuid();
  await call({ ...q, id: approval, op: 'approveCash' }, supervisor);
  const collect = { ...q, id: uuid(), op: 'collectCash', approval };
  await call(collect, supervisor);
  await call(collect, supervisor);
  await legacy('Deposit', { direction: 'Refund', total: '10', account: 'Cash' });
  for (const cashAction of ['Payout', 'Safe drop']) {
    const out = { cashAction, voucher: cashAction.replace(' ', ''), total: '100' };
    await act(owner, 'DrawerOut', out);
    const movement = (await view(reviewer)).choices.movement[0];
    await expect(act(owner, 'ReviewOut', { movement, outcomeCash: 'Confirm' })).rejects.toThrow();
    await act(reviewer, 'ReviewOut', { movement, outcomeCash: 'Confirm' });
    await expect(act(owner, 'DrawerOut', out)).rejects.toThrow();
  }
  const booked = await db.$queryRaw<
    { actor: string; amount: number }[]
  >`select actor,amount::int from reception_shift_entries where property_id=${p} and method='cash' order by created`;
  expect(booked).toEqual([
    { actor: supervisor.id, amount: 10000 },
    { actor: owner.id, amount: -1000 },
    { actor: owner.id, amount: -10000 },
    { actor: owner.id, amount: -10000 },
  ]);
  await expect(
    db.$executeRaw`delete from reception_shift_entries where property_id=${p}`,
  ).rejects.toThrow();
});
it('reception drawer: separates POS from verified bank and attributes a later correction to its own operator', async () => {
  const { p, owner, supervisor, reviewer, receive, act, view, claim, call, desk } =
    await drawerFixture();
  await expect(receive(desk)).rejects.toThrow();
  await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${desk.assignment},${p},${desk.id},'front_desk',array['drawer.open'])`;
  const rights = await view(desk);
  expect(rights.forms.OpenDrawer).toBeDefined();
  expect(rights.forms.ResolveDrawer).toBeUndefined();
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${desk.assignment}`;
  await expect(receive(desk)).rejects.toThrow();
  await receive(owner);
  await receive(supervisor, 'Office · Safe');
  const q = await claim('pos', 'POS-001');
  await call(
    {
      ...q,
      id: uuid(),
      op: 'verify',
      currency: 'NGN',
      merchant: 'TD-01',
      reference: 'POS-001',
      total: '100',
      evidence: 'BATCH-01',
    },
    supervisor,
  );
  const before = await view(supervisor);
  const incoming = before.choices.incoming.find((x) => x.endsWith(reviewer.id))!;
  await act(supervisor, 'CloseDrawer', {
    custody: before.choices.custody[0],
    cashCount: '5000',
    posCount: '100',
    bankCount: '0',
    onlineCount: '0',
    batchReference: 'BATCH-01',
    incoming,
    handoverNote: 'None',
  });
  const closed = await view(reviewer);
  expect(closed.forms.AcceptDrawer.hint).toContain('pos counted ₦100.00 expected ₦100.00');
  await act(reviewer, 'AcceptDrawer', { custodyOffer: closed.choices.custodyOffer[0] });
  const { finance } = await import('../foundation/finance.js');
  await db.$transaction(async (tx) => {
    await lock(tx, p);
    await finance(
      await context(tx, p, owner),
      'Correction',
      { event: 'reservation/pos-001', total: '1', reference: 'ADJ-001' },
      uuid(),
    );
  });
  expect(
    await db.$queryRaw`select actor,amount::int from reception_shift_entries where property_id=${p} and method='pos' order by created`,
  ).toEqual([
    { actor: supervisor.id, amount: 10000 },
    { actor: owner.id, amount: -100 },
  ]);
});
