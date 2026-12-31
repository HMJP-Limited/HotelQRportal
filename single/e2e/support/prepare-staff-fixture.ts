import { PrismaClient } from '@prisma/client';

/** Assign an operational role only inside the disposable, explicitly named fixture. */
export async function prepareStaffFixture(databaseUrl: string, email: string) {
  const database = new URL(databaseUrl);
  const fixtureDatabaseHosts = [
    'hotelqrportal-postgres',
    'hotelqr-ci-postgres',
    'hotelqr-docs-postgres',
  ];
  if (
    process.env.NODE_ENV === 'production' ||
    !fixtureDatabaseHosts.includes(database.hostname) ||
    !/^\/hotelqr(?:_perf|_docs|_test)?$/.test(database.pathname)
  )
    throw new Error('Refusing to modify roles outside a local HotelQR fixture database');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const property = await prisma.property.findFirstOrThrow({
      where: { groupId: 'performance-fixture' },
    });
    // The approving administrator cannot be the employee receiving the shift.
    await prisma.user.upsert({
      where: { email: 'schedule.runner@hotelqr.test' },
      create: {
        name: 'Schedule Runner',
        email: 'schedule.runner@hotelqr.test',
        propertyId: property.id,
        roleAssignments: { create: { propertyId: property.id, role: 'runner', scope: 'hotel' } },
      },
      update: {},
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const assignment = await prisma.roleAssignment.findFirst({
      where: { userId: user.id, propertyId: property.id, role: 'manager', outletId: null },
    });
    if (!assignment)
      await prisma.roleAssignment.create({
        data: { userId: user.id, propertyId: property.id, role: 'manager', scope: 'hotel' },
      });
  } finally {
    await prisma.$disconnect();
  }
}
