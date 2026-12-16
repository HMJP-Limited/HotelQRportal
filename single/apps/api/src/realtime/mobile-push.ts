import type { PrismaClient } from '@prisma/client';

export type MobileEvent = 'placed' | 'ready' | 'payment';

// The phone gets a generic signal only. Ticket data is fetched after unlocking.
export async function notifyMobile(
  db: PrismaClient,
  outletId: string,
  event: MobileEvent,
  orderId?: string,
) {
  const outlet = await db.outlet.findUnique({
    where: { id: outletId },
    select: { propertyId: true },
  });
  if (!outlet) return;
  const roles =
    event === 'payment'
      ? ['cashier']
      : event === 'ready'
        ? ['runner', 'waiter', 'manager', 'group_admin']
        : ['kitchen', 'waiter', 'manager', 'property_admin', 'group_admin'];
  if (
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
      mobilePushToken: { not: null },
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
  for (let i = 0; i < targets.length; i += 100) {
    const batch = targets.slice(i, i + 100);
    const auth = process.env.EXPO_ACCESS_TOKEN;
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
      },
      body: JSON.stringify(
        batch.map((to) => ({
          to,
          title:
            event === 'payment'
              ? 'Payment to verify'
              : event === 'ready'
                ? 'Ready for collection'
                : 'New order',
          body: 'Open HotelQR Staff to review your queue.',
          sound: 'default',
          channelId: event,
          priority: 'high',
          ttl: 120,
          data: { event, outletId },
        })),
      ),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error('Push delivery unavailable');
    const result = (await response.json()) as {
      data: { status: string; details?: { error?: string } }[];
    };
    const invalid = batch.filter(
      (_, index) => result.data[index]?.details?.error === 'DeviceNotRegistered',
    );
    if (invalid.length)
      await db.staffRefreshSession.updateMany({
        where: { mobilePushToken: { in: invalid } },
        data: { mobilePushToken: null },
      });
    if (result.data.some((t) => t.status === 'error')) throw new Error('Mobile alert rejected');
  }
}
