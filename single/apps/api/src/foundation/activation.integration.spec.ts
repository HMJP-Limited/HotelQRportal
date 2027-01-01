import { randomUUID as uuid } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, it, expect } from 'vitest';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { workforce } from './workforce.js';
import { lock } from './finance.js';
import type { Data, Input } from './model.js';
import { forms, descriptor } from './workforce-forms.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());
it('checks independent staff intake and payroll readiness on a real property', async () => {
  const propertyId = uuid();
  await db.property.create({
    data: { id: propertyId, name: 'Payroll QA', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
  });
  const cipher = new PhoneEncryptionService(new ConfigService({ nodeEnv: 'test' }));
  async function member(role: string, duty?: string) {
    const assignment = uuid();
    const actor = {
      id: uuid(),
      familyId: uuid(),
      email: uuid() + '@example.invalid',
      name: role,
      propertyId,
      roles: [{ role, propertyId }],
      assignment,
    };
    await db.user.create({
      data: {
        id: actor.id,
        name: actor.name,
        email: actor.email,
        propertyId,
        roleAssignments: { create: { id: assignment, role, propertyId } },
      },
    });
    if (duty)
      await db.$executeRaw`insert into hotel_duties values(${propertyId},${assignment},${duty})`;
    return actor;
  }
  const admin = await member('group_admin'),
    manager = await member('hotel_manager'),
    a = await member('accountant', 'HR'),
    b = await member('accountant', 'HR'),
    worker = await member('waiter'),
    outsider = await member('waiter');
  type User = typeof a;
  const call = (u: User, input?: Input & { scan?: string }) =>
    db.$transaction(async (tx) => {
      await lock(tx, propertyId);
      return workforce(tx, propertyId, u, cipher, input);
    });
  const create = async (u: User, kind: string, fields: Data) => {
    const id = uuid();
    await call(u, { id, kind, fields, reason: 'fixture case' });
    return id;
  };
  const approve = (u: User, id: string) => create(u, 'Approve', { id });
  const submit = async (u: User, v: User, k: string, fields: Data) => {
    const id = await create(u, k, fields);
    await approve(v, id);
    return id;
  };
  const start = '2026-01-01',
    reference = 'test evidence';
  const year = new Date().getUTCFullYear();
  const table = {
    start: year + '-01-01',
    instructions: '800000,0\nunlimited,10',
    reference: 'Fictional QA only',
  };
  await expect(create(admin, 'TaxTable', { ...table, start: year + '-02-01' })).rejects.toThrow();
  await expect(
    create(admin, 'TaxTable', { ...table, start: year - 1 + '-01-01' }),
  ).rejects.toThrow();
  const rule = await create(admin, 'TaxTable', table);
  await expect(approve(admin, rule)).rejects.toThrow();
  await approve(manager, rule);
  await expect(create(admin, 'TaxTable', table)).rejects.toThrow();
  const policy = Object.fromEntries(
    forms.Policy.keys.map((k) => [k, descriptor(k).initial ?? 'Enabled']),
  );
  await submit(admin, manager, 'Policy', {
    ...policy,
    employer: 'Test hotel',
    start,
    reference,
    pensionBase: 'Gross',
    'Group life': 'External',
  });
  const verifiedThrough = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const invitation = { login: worker.id, verifiedThrough, reference: 'QA' };
  const inviteId = await create(a, 'StaffInvite', invitation);
  await expect(approve(a, inviteId)).rejects.toThrow();
  await approve(b, inviteId);
  await expect(create(a, 'StaffInvite', invitation)).rejects.toThrow();
  const intake = {
    inviteId,
    legalName: 'Test Worker',
    contact: 'Example',
    emergency: 'QA',
    residence: 'Example City',
    previousEmployment: 'None',
    documentReference: 'DOC-A',
    bank: 'Training bank',
    lastFour: '0012',
    pensionReference: 'P-A',
    taxReference: 'T-A',
    attestation: descriptor('attestation').options![0],
  };
  await expect(create(outsider, 'Starter', intake)).rejects.toThrow();
  const id = await create(worker, 'Starter', intake);
  await expect(create(worker, 'Starter', intake)).rejects.toThrow();
  await expect(approve(worker, id)).rejects.toThrow();
  await approve(b, id);
  const gate = {
    serviceTeam: 'Bar',
    owner: 'Training',
    day: new Date().toISOString().slice(0, 10),
    verifiedThrough,
    reference: 'QA',
  };
  await expect(create(admin, 'ReadinessGate', { ...gate, activation: 'Live' })).rejects.toThrow();
  await submit(admin, manager, 'ReadinessGate', { ...gate, activation: 'Paused' });
});
