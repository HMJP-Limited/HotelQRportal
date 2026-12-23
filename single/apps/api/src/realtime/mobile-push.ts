import { applePush } from './apple-push.js';
import { firebase, type FirebaseSender } from './firebase.js';
import type { PrismaClient } from '@prisma/client';

export type MobileEvent = 'amended' | 'cancelled' | 'placed' | 'ready' | 'payment';

// The phone gets a generic signal only. Ticket data is fetched after unlocking.
export async function notifyMobile(
  db: PrismaClient,
  outletId: string,
  event: MobileEvent,
  orderId?: string,
  sender: Pick<FirebaseSender, 'send'> | undefined = firebase(),
  managersOnly = false,
) {
  if (!sender && !applePush) return;
  const outlet = await db.outlet.findUnique({
    where: { id: outletId },
    select: { propertyId: true },
  });
  if (!outlet) return;
  const roles = managersOnly
    ? ['manager', 'property_admin', 'group_admin']
    : event === 'amended' || event === 'cancelled'
      ? [
          'kitchen',
          'bar',
          'runner',
          'cashier',
          'waiter',
          'manager',
          'property_admin',
          'group_admin',
          'front_desk',
        ]
      : event === 'payment'
        ? ['cashier']
        : event === 'ready'
          ? ['runner', 'waiter', 'manager', 'group_admin']
          : ['kitchen', 'waiter', 'manager', 'property_admin', 'group_admin'];
  if (
    !managersOnly &&
    event === 'placed' &&
    orderId &&
    (await db.order.findFirst({
      where: {
        id: orderId,
        outletId,
        items: { some: { outletMenuItem: { kitchenStation: 'bar' } } },
      },
      select: { id: true },
    }))
  )
    roles.push('bar');
  const now = new Date();
  const sessions = await db.staffRefreshSession.findMany({
    where: {
      OR: [
        ...(sender ? [{ mobilePushToken: { startsWith: 'fcm:' }, mobilePlatform: 'android' }] : []),
        ...(applePush ? [{ mobilePushToken: { startsWith: 'apns:' }, mobilePlatform: 'ios' }] : []),
      ],
      mobileDeviceId: { not: null },
      revokedAt: null,
      expiresAt: { gt: now },
      idleUntil: { gt: now },
      user: {
        status: 'active',
        roleAssignments: {
          some: {
            propertyId: outlet.propertyId,
            OR: [
              { outletId: null, role: { in: roles } },
              { outletId, role: { in: roles.filter((r) => r !== 'group_admin') } },
            ],
          },
        },
      },
    },
    select: { mobilePushToken: true },
  });
  const targets = [
    ...new Set(sessions.flatMap((s) => (s.mobilePushToken ? [s.mobilePushToken] : []))),
  ];
  let failed = false;
  for (let i = 0; i < targets.length; i += 8) {
    const batch = targets.slice(i, i + 8);
    const results = await Promise.allSettled(
      batch.map((token) =>
        token.startsWith('apns:')
          ? applePush!.send(token.slice(5), { event, outletId })
          : sender!.send(token.slice(4), {
              event,
              outletId,
              ...(orderId && ['amended', 'cancelled'].includes(event)
                ? { requestId: orderId }
                : {}),
            }),
      ),
    );
    const invalid = batch.filter((_, index) => {
      const result = results[index];
      if (result?.status !== 'fulfilled') {
        failed = true;
        return false;
      }
      return result.value === 'invalid';
    });
    if (invalid.length)
      await db.staffRefreshSession.updateMany({
        where: { mobilePushToken: { in: invalid } },
        data: { mobilePushToken: null },
      });
  }
  if (failed) throw new Error('Mobile alert delivery failed');
}
