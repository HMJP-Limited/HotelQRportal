import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StaffRevocationService } from './staff-revocation.service.js';
const prisma = new PrismaClient();
let userId = '',
  first: StaffRevocationService,
  second: StaffRevocationService;
const notices: string[] = [],
  other: string[] = [];
const until = async (check: () => boolean) => {
  const end = Date.now() + 3000;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};
describe('committed staff session revocation notifications', () => {
  beforeAll(async () => {
    expect(new URL(process.env.DATABASE_URL!).pathname).toMatch(/_tests?$/);
    userId = (
      await prisma.user.create({
        data: { name: 'Revocation test', email: `revocation-${randomUUID()}@example.invalid` },
      })
    ).id;
    const config = new ConfigService({ database: { url: process.env.DATABASE_URL } });
    first = new StaffRevocationService(config);
    second = new StaffRevocationService(config);
    first.watch((id) => {
      if (id) notices.push(id);
    });
    second.watch((id) => {
      if (id) other.push(id);
    });
    await first.onModuleInit();
    await second.onModuleInit();
  });
  afterAll(async () => {
    await first?.onModuleDestroy();
    await second?.onModuleDestroy();
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });
  it('waits for COMMIT and reaches every API listener', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } });
      await new Promise((r) => setTimeout(r, 50));
      expect(notices).toEqual([]);
      expect(other).toEqual([]);
    });
    await until(() => notices.includes(userId) && other.includes(userId));
    expect(first.isReady()).toBe(true);
  });
  it('does not publish a transaction that rolls back', async () => {
    notices.length = 0;
    other.length = 0;
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } });
        throw new Error('rollback fixture');
      }),
    ).rejects.toThrow('rollback fixture');
    await new Promise((r) => setTimeout(r, 75));
    expect(notices).toEqual([]);
    expect(other).toEqual([]);
  });
  it('ignores profile edits and notifies for suspension/deactivation', async () => {
    await prisma.user.update({
      where: { id: userId },
      data: { name: 'Updated revocation fixture' },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(notices).toEqual([]);
    await prisma.user.update({ where: { id: userId }, data: { status: 'suspended' } });
    await until(() => notices.includes(userId));
  });
});
