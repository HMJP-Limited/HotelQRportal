import type { Prisma } from '@prisma/client';
import type { NotificationEvent } from '@hotelqr/contracts';
const events: Record<string, NotificationEvent> = {
  accepted: 'order.accepted',
  cancelled: 'order.cancelled',
  ready: 'order.ready',
  out_for_delivery: 'runner.at_door',
  delivered: 'order.delivered',
};
export async function enqueueOrderNotification(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    propertyId: string;
    outletId: string;
    guestSessionId: string | null;
    isSynthetic: boolean;
    revision: number;
    status: string;
  },
  sourceKey?: string,
  custom?: NotificationEvent,
) {
  const event = custom ?? events[order.status];
  if (!event || order.isSynthetic) return;
  await tx.notificationEvent.createMany({
    data: {
      propertyId: order.propertyId,
      orderId: order.id,
      outletId: order.outletId,
      guestSessionId: order.guestSessionId,
      event,
      sourceKey: sourceKey ?? `${order.id}:${order.revision}:${event}`,
      expiresAt: new Date(Date.now() + 3600000),
    },
    skipDuplicates: true,
  });
}
