import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from './audit.service.js';

const prisma = new PrismaClient();

describe('NFR-SEC-013 append-only audit history', () => {
  beforeAll(() => prisma.$connect());

  it('allows inserts while the database rejects update, delete, and truncate', async () => {
    const entry = await new AuditService(prisma).log({
      actorType: 'integration',
      action: `integration.append_only.${randomUUID()}`,
      after: { immutable: true },
    });

    await expect(
      prisma.auditLog.update({ where: { id: entry.id }, data: { reason: 'tampered' } }),
    ).rejects.toThrow('append-only');
    await expect(prisma.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow(
      'append-only',
    );
    await expect(prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_logs"')).rejects.toThrow(
      'append-only',
    );

    await expect(
      prisma.auditLog.findUniqueOrThrow({ where: { id: entry.id } }),
    ).resolves.toMatchObject({ after: { immutable: true }, reason: null });
  });

  afterAll(() => prisma.$disconnect());
});
