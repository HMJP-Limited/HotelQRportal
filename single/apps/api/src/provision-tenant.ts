import { Prisma, PrismaClient } from '@prisma/client';
import { hashPassword } from './auth/password.js';

const prisma = new PrismaClient();

async function main() {
  if (process.env.DEPLOYMENT_MODE !== 'saas') throw new Error('DEPLOYMENT_MODE must be saas');
  const groupId = requiredUuid('SAAS_GROUP_ID');
  const name = required('TENANT_PROPERTY_NAME', 160);
  const mobileCode = required('TENANT_MOBILE_CODE', 24).toUpperCase();
  if (!/^[A-Z0-9-]{3,24}$/.test(mobileCode)) throw new Error('TENANT_MOBILE_CODE is invalid');
  const email = required('TENANT_ADMIN_EMAIL', 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('TENANT_ADMIN_EMAIL is invalid');
  const password = required('TENANT_ADMIN_PASSWORD', 256);
  if (password.length < 12)
    throw new Error('TENANT_ADMIN_PASSWORD must contain at least 12 characters');
  const adminName = required('TENANT_ADMIN_NAME', 120);
  const adminRole = process.env.TENANT_ADMIN_ROLE ?? 'property_admin';
  if (!['property_admin', 'group_admin'].includes(adminRole))
    throw new Error('TENANT_ADMIN_ROLE must be property_admin or group_admin');
  const baseCurrency = requiredCurrency(process.env.DEFAULT_CURRENCY ?? 'NGN');

  await prisma.$connect();
  const result = await prisma.$transaction(
    async (tx) => {
      if (await tx.property.findUnique({ where: { mobileCode } }))
        throw new Error('TENANT_MOBILE_CODE is already provisioned');
      if (await tx.user.findUnique({ where: { email } }))
        throw new Error('TENANT_ADMIN_EMAIL is already provisioned');
      const property = await tx.property.create({
        data: { name, groupId, mobileCode, baseCurrency },
      });
      const user = await tx.user.create({
        data: {
          propertyId: property.id,
          email,
          name: adminName,
          passwordHash: await hashPassword(password),
          roleAssignments: {
            create: {
              propertyId: property.id,
              role: adminRole,
              scope: adminRole === 'group_admin' ? 'group' : 'property',
            },
          },
        },
      });
      await tx.auditLog.create({
        data: {
          actorType: 'system',
          propertyId: property.id,
          action: 'saas.tenant_provisioned',
          targetType: 'property',
          targetId: property.id,
          after: { groupId, adminUserId: user.id, adminRole } as Prisma.InputJsonValue,
        },
      });
      return { propertyId: property.id, adminUserId: user.id, adminRole, groupId };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

function required(name: string, max = 4096) {
  const value = process.env[name]?.trim();
  if (!value || value.length > max || /replace-me|change-me/i.test(value))
    throw new Error(`${name} is required`);
  return value;
}

function requiredUuid(name: string) {
  const value = required(name, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
    throw new Error(`${name} must be a UUID`);
  return value;
}

function requiredCurrency(value: string) {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('DEFAULT_CURRENCY must be an ISO 4217 code');
  return currency;
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
