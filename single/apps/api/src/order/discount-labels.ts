import type { Prisma } from '@prisma/client';
import { billPayments } from '../finance/bill-balance.js';

export const discountLabelCredits = {
  ...billPayments.managerActions,
  select: { amountMinor: true, action: true },
} satisfies Prisma.Order$managerActionsArgs;

export function orderDiscountLabels(
  order: {
    managerActions: { action: string; amountMinor: number }[];
    items: { menuItemSnapshot: Prisma.JsonValue; status?: string }[];
  },
  splitPortion = false,
) {
  const discountMinor = splitPortion
    ? 0
    : order.managerActions.reduce(
        (sum, credit) => sum + (credit.action === 'discount' ? credit.amountMinor : 0),
        0,
      );
  const promotions = order.items
    .filter((item) => item.status !== 'voided' && item.status !== 'cancelled')
    .map(
      (item) => item.menuItemSnapshot as { discountMinor?: number; promotionName?: string } | null,
    )
    .filter(
      (snapshot) => Number.isSafeInteger(snapshot?.discountMinor) && snapshot!.discountMinor! > 0,
    );
  return {
    discountMinor,
    promotionMinor: promotions.reduce((sum, item) => sum + item!.discountMinor!, 0),
    promotionName: promotions.find((item) => item?.promotionName)?.promotionName,
  };
}
