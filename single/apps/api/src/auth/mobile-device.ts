import { checkSkuAccess, skuPlatform } from './hotel-sku-access.js';
import { checkVersion, releases } from './staff-release.js';
import { androidProfile, checkTerminal } from './terminal.js';
import { createHash } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
export const deviceCookie = '__Host-hqr_staff_device';
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export async function assertMobileDevice(
  db: PrismaClient,
  familyId: string,
  cookie?: string,
  path?: string,
) {
  const session = await db.staffRefreshSession.findUnique({
    where: { id: familyId },
    select: { mobileDeviceId: true, mobilePlatform: true, mobileVersion: true },
  });
  if (!session?.mobileDeviceId) {
    if (session?.mobilePlatform)
      throw new ForbiddenException('Sign in again to register this device.');
    return;
  }
  const device = await db.staffDevice.findUnique({
    where: { id: session.mobileDeviceId },
    select: {
      id: true,
      platform: true,
      terminal: true,
      propertyId: true,
      digest: true,
      status: true,
      property: { select: { approvedMobileOnly: true } },
    },
  });
  if (
    !device ||
    !cookie ||
    digest(cookie) !== device.digest ||
    device.status === 'blocked' ||
    (device.property.approvedMobileOnly && device.status !== 'approved')
  )
    throw new ForbiddenException({
      error: { code: 'DEVICE_APPROVAL', message: 'Device approval required.' },
    });
  if (device.platform === skuPlatform || session.mobileVersion?.startsWith('sku-')) {
    await checkSkuAccess(db, device);
    if (
      path?.startsWith('/api/v1/staff/sku/') &&
      ![
        '/api/v1/staff/sku/' + device.propertyId,
        '/api/v1/staff/sku/' + device.propertyId + '/stores',
      ].includes(path)
    )
      throw new ForbiddenException('Choose the device property.');
    if (
      !path ||
      !/^\/api\/v1\/(?:staff\/sku\/[a-f0-9-]{36}(?:\/stores)?|auth\/(?:logout|session\/(?:activity|clock)))$/.test(
        path,
      )
    )
      throw new ForbiddenException('Hotel SKU session only.');
  } else if (device.platform === 'android' || device.platform === 'ios')
    checkVersion(
      (await releases(db, device.propertyId)).find((r) => r.platform === device.platform),
      session.mobileVersion,
    );
  if (device.platform === 'windows' || (device.platform === 'android' && device.terminal != null)) {
    const root = await db.staffRefreshSession.findUniqueOrThrow({
      where: { id: familyId },
      select: { user: { select: { roleAssignments: true } } },
    });
    const profile = androidProfile(device, root.user.roleAssignments, session.mobileVersion);
    checkTerminal(device, root.user.roleAssignments);
    if (profile?.lockStation && profile.station !== 'all') return profile.station;
  }
}
