import { PrismaClient } from '@prisma/client';
import { hashPassword } from './auth/password.js';

const prisma = new PrismaClient();

async function bootstrapAdmin() {
  const existingAdmin = await prisma.roleAssignment.findFirst({
    where: { role: 'group_admin', user: { status: 'active' } },
    include: { user: { select: { email: true } } },
  });
  if (existingAdmin) {
    console.log(`Bootstrap admin already exists: ${existingAdmin.user.email}`);
    return;
  }

  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !email.includes('@')) throw new Error('BOOTSTRAP_ADMIN_EMAIL is required');
  if (!password || password.length < 16 || password.startsWith('replace-')) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must contain at least 16 non-placeholder characters');
  }

  let property = await prisma.property.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!property) {
    property = await prisma.property.create({
      data: {
        name: process.env.HOTEL_BRAND_NAME ?? 'Hotel',
        baseCurrency: process.env.DEFAULT_CURRENCY ?? 'NGN',
        timeZone: process.env.TZ ?? 'Africa/Lagos',
        locale:
          process.env.DEFAULT_LANGUAGE === 'en'
            ? 'en-NG'
            : (process.env.DEFAULT_LANGUAGE ?? 'en-NG'),
      },
    });
  }

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      name: 'Hotel Administrator',
      propertyId: property.id,
      passwordHash,
    },
    update: { status: 'active' },
  });

  const assignment = await prisma.roleAssignment.findFirst({
    where: { userId: user.id, propertyId: property.id, role: 'group_admin' },
  });
  if (!assignment) {
    await prisma.roleAssignment.create({
      data: { userId: user.id, propertyId: property.id, role: 'group_admin', scope: 'hotel' },
    });
  }

  console.log(`Bootstrap admin created: ${email}`);
}

bootstrapAdmin()
  .catch((error: unknown) => {
    console.error('Admin bootstrap failed', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
