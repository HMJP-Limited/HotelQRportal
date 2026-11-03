import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyPassword } from './password.js';
import { StaffSetupService } from './staff-setup.service.js';

const setupToken = 'staff-setup-test-token-that-is-long-enough-2026';
const schemaName = `staff_setup_${randomUUID().replaceAll('-', '')}`;
const controlPrisma = new PrismaClient();
let isolatedPrisma: PrismaClient;
let staffSetup: StaffSetupService;
let placeholderSetup: StaffSetupService;
let schemaCreated = false;

describe('One-time hotel super-admin setup', () => {
  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required for staff setup integration');

    await controlPrisma.$connect();
    await controlPrisma.$executeRawUnsafe(`CREATE SCHEMA "${schemaName}"`);
    schemaCreated = true;
    await controlPrisma.$executeRawUnsafe(
      `CREATE TYPE "${schemaName}"."QrCardDesign" AS ENUM ('signature_evergreen','ivory_editorial','midnight_brass','sage_retreat','poolside_azure','champagne_deco','terracotta_courtyard','gallery_minimal','burgundy_reserve','asaba_mosaic','cobalt_atelier','dew_afterglow','rose_quartz','monochrome_studio','palm_pavilion')`,
    );
    await controlPrisma.$executeRawUnsafe(`
      CREATE TABLE "${schemaName}"."properties" (
        "id" TEXT PRIMARY KEY,
        "mobileCode" TEXT UNIQUE,
        "reservationUrl" TEXT,
        "name" TEXT NOT NULL,
        "groupId" TEXT,
        "baseCurrency" TEXT NOT NULL DEFAULT 'NGN',
        "timeZone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
        "locale" TEXT NOT NULL DEFAULT 'en-NG',
        "taxConfig" JSONB,
        "serviceChargePolicy" JSONB,
        "gratuityPolicy" JSONB,
        "branding" JSONB,
        "brandRevision" INTEGER NOT NULL DEFAULT 0,
        "staffPortalTheme" TEXT NOT NULL DEFAULT 'slate_operations',
        "staffAuthTheme" TEXT,
        "qrCardDesign" "${schemaName}"."QrCardDesign" NOT NULL DEFAULT 'signature_evergreen',
        "qrCardDesignRevision" INTEGER NOT NULL DEFAULT 0,
        "currencyDisplay" JSONB,
        "retentionPolicy" JSONB,
        "allergenStandard" TEXT NOT NULL DEFAULT 'eu14',
        "allergenTags" TEXT[] NOT NULL DEFAULT ARRAY['gluten','crustaceans','eggs','fish','peanuts','soybeans','milk','tree_nuts','celery','mustard','sesame','sulphites','lupin','molluscs']::TEXT[],
        "status" TEXT NOT NULL DEFAULT 'active',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL
      )
    `);
    await controlPrisma.$executeRawUnsafe(`
      CREATE TABLE "${schemaName}"."users" (
        "id" TEXT PRIMARY KEY,
        "propertyId" TEXT REFERENCES "${schemaName}"."properties"("id") ON DELETE SET NULL,
        "email" TEXT NOT NULL UNIQUE,
        "name" TEXT NOT NULL,
        "employeeNumber" TEXT,
        "jobTitle" TEXT,
        "department" TEXT,
        "employmentType" TEXT NOT NULL DEFAULT 'employee',
        "photoDataUrl" TEXT,
        "passwordHash" TEXT,
        "ssoSubject" TEXT,
        "ssoIssuer" TEXT,
        "scimExternalId" TEXT UNIQUE,
        "status" TEXT NOT NULL DEFAULT 'active',
        "mfaSecret" TEXT,
        "authVersion" INTEGER NOT NULL DEFAULT 0,
        "invitedAt" TIMESTAMP(3),
        "activatedAt" TIMESTAMP(3),
        "suspendedAt" TIMESTAMP(3),
        "deactivatedAt" TIMESTAMP(3),
        "lastAuthenticatedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL
      )
    `);
    await controlPrisma.$executeRawUnsafe(`
      CREATE TABLE "${schemaName}"."role_assignments" (
        "id" TEXT PRIMARY KEY,
        "userId" TEXT NOT NULL REFERENCES "${schemaName}"."users"("id") ON DELETE RESTRICT,
        "propertyId" TEXT NOT NULL REFERENCES "${schemaName}"."properties"("id") ON DELETE CASCADE,
        "outletId" TEXT,
        "role" TEXT NOT NULL,
        "scope" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await controlPrisma.$executeRawUnsafe(`
      CREATE TABLE "${schemaName}"."audit_logs" (
        "id" TEXT PRIMARY KEY,
        "actorId" TEXT,
        "actorType" TEXT NOT NULL,
        "propertyId" TEXT,
        "action" TEXT NOT NULL,
        "targetType" TEXT,
        "targetId" TEXT,
        "before" JSONB,
        "after" JSONB,
        "reason" TEXT,
        "ip" TEXT,
        "userAgent" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const isolatedUrl = new URL(databaseUrl);
    isolatedUrl.searchParams.set('schema', schemaName);
    isolatedPrisma = new PrismaClient({ datasources: { db: { url: isolatedUrl.toString() } } });
    await isolatedPrisma.$connect();

    staffSetup = new StaffSetupService(
      isolatedPrisma,
      new ConfigService({
        staff: { setupToken },
        superAdmin: { publicOrigin: 'https://owner.example.invalid' },
        hotel: { brandName: 'Integration Hotel', defaultCurrency: 'NGN' },
      }),
    );
    placeholderSetup = new StaffSetupService(
      isolatedPrisma,
      new ConfigService({
        staff: { setupToken: 'replace-with-a-random-staff-setup-token' },
        superAdmin: { publicOrigin: 'https://owner.example.invalid' },
        hotel: { brandName: 'Integration Hotel', defaultCurrency: 'NGN' },
      }),
    );
  });

  it('exposes setup only while the hotel identity store is unclaimed and configured', async () => {
    await expect(placeholderSetup.status()).resolves.toEqual({
      setupAvailable: true,
      setupConfigured: false,
      hotelName: 'Integration Hotel',
      superAdminOrigin: 'https://owner.example.invalid',
    });
    await expect(
      placeholderSetup.create({
        setupToken: 'replace-with-a-random-staff-setup-token',
        email: 'placeholder@example.invalid',
        name: 'Placeholder Owner',
        password: 'Placeholder3498@#D',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(staffSetup.status()).resolves.toEqual({
      setupAvailable: true,
      setupConfigured: true,
      hotelName: 'Integration Hotel',
      superAdminOrigin: 'https://owner.example.invalid',
    });
  });

  it('atomically permits exactly one first-owner claim and records the security event', async () => {
    const claims = [
      {
        setupToken,
        email: 'owner-a@example.invalid',
        name: 'Owner A',
        password: 'HotelOwner3498@#A',
      },
      {
        setupToken,
        email: 'owner-b@example.invalid',
        name: 'Owner B',
        password: 'HotelOwner3498@#B',
      },
    ];
    const results = await Promise.allSettled(
      claims.map((claim, index) =>
        staffSetup.create(claim, {
          ip: `192.0.2.${index + 20}`,
          userAgent: `staff-setup-test-${index}`,
        }),
      ),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toMatchObject([
      { reason: { status: 403, response: { error: { code: 'STAFF_SETUP_DISABLED' } } } },
    ]);

    const users = await isolatedPrisma.user.findMany();
    expect(users).toHaveLength(1);
    const winningClaim = claims.find((claim) => claim.email === users[0]!.email)!;
    await expect(verifyPassword(winningClaim.password, users[0]!.passwordHash!)).resolves.toBe(
      true,
    );
    expect(users[0]!.passwordHash).not.toContain(winningClaim.password);

    const roles = await isolatedPrisma.roleAssignment.findMany();
    expect(roles).toMatchObject([
      {
        userId: users[0]!.id,
        role: 'group_admin',
        scope: 'hotel',
        outletId: null,
      },
    ]);
    const property = await isolatedPrisma.property.findFirstOrThrow();
    expect(property.groupId).toMatch(/^[0-9a-f-]{36}$/);

    const audit = await isolatedPrisma.auditLog.findMany();
    expect(audit).toMatchObject([
      {
        actorId: users[0]!.id,
        actorType: 'staff',
        action: 'staff.super_admin.initialized',
        targetType: 'user',
        targetId: users[0]!.id,
      },
    ]);
    expect(JSON.stringify(audit)).not.toContain(setupToken);

    await expect(staffSetup.status()).resolves.toEqual({
      setupAvailable: false,
      setupConfigured: false,
      hotelName: 'Integration Hotel',
      superAdminOrigin: 'https://owner.example.invalid',
    });
    await expect(
      staffSetup.create({ ...claims[0]!, email: 'late-owner@example.invalid' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  afterAll(async () => {
    if (isolatedPrisma) await isolatedPrisma.$disconnect();
    if (schemaCreated) await controlPrisma.$executeRawUnsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
    await controlPrisma.$disconnect();
  });
});
