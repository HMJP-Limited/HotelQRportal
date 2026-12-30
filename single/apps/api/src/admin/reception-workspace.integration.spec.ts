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
  return { p, booking, owner, desk, other, open, setup };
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
it('guards direct reception requests before sign-in, after idle lock, expiry and sign-out', async () => {
  const { desk, setup } = await fixture();
  await setup();
  const config = new ConfigService({
    nodeEnv: 'test',
    jwt: { secret: 'reception-integration-secret-that-is-long-enough' },
  });
  const guard = new JwtAuthGuard(db, new Reflector(), config);
  const auth = new AuthService(db, guard, new MfaService(config));
  const controller = new ReceptionWorkspaceController(db, auth);
  async function visit(token?: string, search?: string) {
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
    await runWithTenantScope([desk.propertyId], () => guard.canActivate(ctx));
    return controller.show(req.user!, { tab: 'Today' }, search);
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
