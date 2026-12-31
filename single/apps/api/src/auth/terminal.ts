import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
export const terminalPolicy = z
  .object({
    name: z.string().trim().min(1).max(50),
    outletId: z.union([z.literal(''), z.string().uuid()]),
    printer: z.string().trim().max(220),
    start: z.enum([
      '',
      '/',
      '/assisted-orders',
      '/assisted-orders/cashier',
      '/assisted-orders/table-checks',
      '/runner',
      '/kds',
      '/finance',
      '/manager',
      '/reports',
    ]),
    cash: z.boolean(),
    idleLock: z.boolean().optional(),
    shiftHours: z.number().int().min(1).max(24).optional(),
    station: z.enum(['all', 'general', 'hot', 'cold', 'bar', 'pastry']).optional(),
    channel: z.enum(['pilot', 'stable']).optional(),
  })
  .strict();

type Assignment = { role?: string; propertyId: string; outletId?: string | null };
// The authenticated Super Admin may manage an approved device without rewriting
// their assignment. The terminal policy (station, routes and cash settings) still applies.
function ownsDevice(roles: Assignment[], p: string) {
  return roles.some((r) => r.propertyId === p && r.role === 'group_admin' && !r.outletId);
}
export function checkTerminal(
  device: { platform: string; terminal: unknown; status: string; propertyId: string },
  roles: Assignment[],
) {
  if (device.platform !== 'windows') return;
  const policy = terminalPolicy.safeParse(device.terminal);
  if (device.status !== 'approved' || !policy.success)
    throw new ForbiddenException('Approve this terminal in QR Admin.');
  if (
    policy.data.outletId &&
    !ownsDevice(roles, device.propertyId) &&
    (!roles.length ||
      roles.some((r) => r.propertyId !== device.propertyId || r.outletId !== policy.data.outletId))
  )
    throw new ForbiddenException('This terminal requires an account assigned only to its outlet.');
  return policy.data;
}

// Limit direct ESC/POS routing to private IPv4 networks. No hostnames or URLs.
const destination = z
  .string()
  .regex(/^(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}:[1-9]\d{0,4}$/)
  .refine((v) => {
    const [host, port] = v.split(':');
    return (
      Number(port) <= 65535 &&
      host!.split('.').every((x) => Number(x) <= 255 && String(Number(x)) === x)
    );
  });
const deviceAddress = z.union([
  destination,
  z.literal('sunmi'),
  z.string().regex(/^bt:(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/),
  z
    .string()
    .regex(/^usb:\d{1,5}:\d{1,5}$/)
    .refine((v) =>
      v
        .split(':')
        .slice(1)
        .every((n) => Number(n) > 0 && Number(n) <= 65535),
    ),
]);
const printRoute = z
  .object({
    outletId: z.string().uuid(),
    route: z.enum(['receipt', 'kitchen', 'bar']),
    address: deviceAddress,
    backup: z.union([deviceAddress, z.literal('')]),
    model: z.enum(['58', '76', '80', 'xp80']),
    silent: z.boolean(),
    prep: z.boolean().optional(),
    calibration: z
      .object({
        dots: z.number().int().min(320).max(576).multipleOf(8),
        density: z.number().int().min(110).max(210),
        feed: z.number().int().min(1).max(10),
        cut: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.address !== v.backup &&
      (!v.calibration ||
        v.calibration.dots <= (v.model === '58' ? 384 : v.model === '76' ? 512 : 576)),
  );

export const androidPolicy = terminalPolicy
  .pick({ name: true, outletId: true, start: true, cash: true, station: true })
  .extend({
    kiosk: z.boolean(),
    lockStation: z.boolean().optional(),
    rescue: z
      .object({
        target: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
        pilot: z.number().int().min(25).max(9999),
        version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
        sha: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .strict()
      .refine((r) => r.version.localeCompare(r.target, 'en', { numeric: true }) > 0)
      .optional(),
    operations: z
      .object({
        layout: z.enum(['auto', 'mobile', 'tablet', 'pos']),
        retrySeconds: z.number().int().min(10).max(120),
        attempts: z.number().int().min(1).max(5),
        orderHours: z.number().int().min(1).max(8),
        printMinutes: z.number().int().min(1).max(15),
        delayMinutes: z.number().int().min(1).max(90),
      })
      .strict()
      .optional(),
    routes: z.array(printRoute).max(150),
  })
  .strict()
  .refine(
    (v) =>
      (!v.lockStation ||
        (!!v.outletId &&
          !!v.station &&
          v.station !== 'all' &&
          v.routes.every(
            (r) => r.route === 'receipt' || (r.route === 'bar') === (v.station === 'bar'),
          ))) &&
      v.routes.every((r) => !v.outletId || r.outletId === v.outletId) &&
      new Set(v.routes.map((r) => r.outletId + r.route)).size === v.routes.length,
  );

export function androidProfile(
  device: { platform: string; terminal: unknown; status: string; propertyId: string },
  roles: Assignment[],
  version?: string | null,
) {
  if (device.platform !== 'android' || device.terminal == null) return null;
  const policy = androidPolicy.safeParse(device.terminal);
  const [major, minor] = String(version).split('.').map(Number);
  if (
    device.status !== 'approved' ||
    !policy.success ||
    !(major! > 1 || (major === 1 && minor! >= 2))
  )
    throw new ForbiddenException('Use Pilot 13 or later on this approved Android device.');
  if (major === 1 && minor! < 6 && policy.data.operations)
    throw new ForbiddenException('Install Pilot 17 for managed operations.');
  if (
    (policy.data.lockStation || policy.data.rescue) &&
    !(major! > 2 || (major === 2 && minor! >= 3))
  )
    throw new ForbiddenException('Install Pilot 24 for station restrictions.');
  const { outletId, routes } = policy.data;
  if (major === 1 && minor! < 5 && routes.some((r) => r.calibration))
    throw new ForbiddenException('Install Pilot 16 for managed calibration.');
  if (major === 1 && minor! < 3 && routes.some((r) => !destination.safeParse(r.address).success))
    throw new ForbiddenException('Install Pilot 14 to use a managed local printer.');
  if (
    major === 1 &&
    minor! < 4 &&
    routes.some((r) => r.backup && !destination.safeParse(r.backup).success)
  )
    throw new ForbiddenException('Install Pilot 15 to use a local backup printer.');
  const assigned = roles.filter((r) => r.propertyId === device.propertyId);
  if (
    !assigned.length ||
    (outletId &&
      !ownsDevice(roles, device.propertyId) &&
      roles.some((r) => r.outletId !== outletId || r.propertyId !== device.propertyId))
  )
    throw new ForbiddenException('This device requires an account assigned only to its outlet.');
  return {
    ...policy.data,
    routes: routes.filter((route) =>
      assigned.some((r) => !r.outletId || r.outletId === route.outletId),
    ),
  };
}
