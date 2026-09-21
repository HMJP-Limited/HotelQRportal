import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hashPassword } from './auth/password.js';
import { STAFF_SUPER_ADMIN_SETUP_LOCK_ID } from './auth/staff-setup.js';

const prisma = new PrismaClient();

function requiredPassword(name: string, value: string | undefined) {
  if (
    !value ||
    value.length < 10 ||
    value.startsWith('replace-') ||
    !/[a-z]/.test(value) ||
    !/[A-Z]/.test(value) ||
    !/[0-9]/.test(value) ||
    !/[^A-Za-z0-9]/.test(value)
  ) {
    throw new Error(
      `${name} must contain at least 10 characters including upper, lower, number and symbol`,
    );
  }
  return value;
}

async function bootstrapHotelAdmin() {
  const existingAdmin = await prisma.roleAssignment.findFirst({
    where: { role: 'group_admin' },
    include: { user: { select: { email: true } } },
  });
  if (existingAdmin) {
    console.log(`Hotel bootstrap admin already exists: ${existingAdmin.user.email}`);
    return;
  }

  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const configuredPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email && !configuredPassword) {
    console.log(
      'Hotel owner setup is available: use SUPERADMIN_SETUP_TOKEN in the Super Admin Portal',
    );
    return;
  }
  if (!email || !email.includes('@')) throw new Error('BOOTSTRAP_ADMIN_EMAIL is required');
  const password = requiredPassword('BOOTSTRAP_ADMIN_PASSWORD', configuredPassword);
  const passwordHash = await hashPassword(password);
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STAFF_SUPER_ADMIN_SETUP_LOCK_ID})`;
    const claimed = await tx.roleAssignment.findFirst({
      where: { role: 'group_admin' },
      include: { user: { select: { email: true } } },
    });
    if (claimed) return { created: false, email: claimed.user.email };

    let property = await tx.property.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!property) {
      property = await tx.property.create({
        data: {
          name: process.env.HOTEL_BRAND_NAME ?? 'Hotel',
          groupId: randomUUID(),
          baseCurrency: process.env.DEFAULT_CURRENCY ?? 'NGN',
          timeZone: process.env.TZ ?? 'Africa/Lagos',
          locale:
            process.env.DEFAULT_LANGUAGE === 'en'
              ? 'en-NG'
              : (process.env.DEFAULT_LANGUAGE ?? 'en-NG'),
        },
      });
    } else if (!property.groupId) {
      property = await tx.property.update({
        where: { id: property.id },
        data: { groupId: randomUUID() },
      });
    }

    const user = await tx.user.upsert({
      where: { email },
      create: {
        email,
        name: 'Hotel Super Admin',
        propertyId: property.id,
        passwordHash,
        activatedAt: new Date(),
      },
      update: { status: 'active', passwordHash, activatedAt: new Date() },
    });
    await tx.roleAssignment.create({
      data: { userId: user.id, propertyId: property.id, role: 'group_admin', scope: 'hotel' },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorType: 'staff',
        propertyId: property.id,
        action: 'staff.super_admin.initialized',
        targetType: 'user',
        targetId: user.id,
        after: {
          email: user.email,
          name: user.name,
          role: 'group_admin',
          mfaRequired: true,
          method: 'unattended_environment_bootstrap',
        },
      },
    });
    return { created: true, email: user.email };
  });

  console.log(
    result.created
      ? `Hotel super admin created: ${result.email}`
      : `Hotel super admin creation is disabled; an account already exists: ${result.email}`,
  );
}

async function main() {
  await bootstrapHotelAdmin();
}

main()
  .catch((error: unknown) => {
    console.error('Admin bootstrap failed', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
