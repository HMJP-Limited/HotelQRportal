import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { historyFilters, ordersMatchingOutletFilters } from './assisted-history.js';
import { outletMoveScope, transferOrder, transferTransaction } from './outlet-transfer.js';

const batchOrders = z
  .array(z.uuid())
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length, 'Select each order once.');
const batchSelection = {
  source: z.uuid(),
  destination: z.uuid(),
};
export const bulkOutletMoveInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('preview'), ...batchSelection, ids: batchOrders }),
  z.strictObject({
    action: z.literal('preview-all'),
    ...batchSelection,
    filters: historyFilters,
    view: z.enum(['mine', 'management']),
  }),
  z.strictObject({
    action: z.literal('move'),
    ...batchSelection,
    reason: z.string().trim().min(5).max(200),
    orders: z
      .array(
        z.strictObject({
          id: z.uuid(),
          revision: z.int().positive(),
          assignment: z.int().nonnegative(),
          total: z.int().positive(),
          paid: z.boolean(),
        }),
      )
      .min(1)
      .refine(
        (orders) => new Set(orders.map(({ id }) => id)).size === orders.length,
        'Select each order once.',
      ),
  }),
]);

export async function bulkMoveOutlet(
  db: PrismaClient,
  user: StaffUserData,
  propertyId: string,
  input: z.infer<typeof bulkOutletMoveInput>,
) {
  if (input.source === input.destination)
    throw new BadRequestException('Choose a different receiving outlet.');
  const { source, destination } = input;
  return transferTransaction(
    db,
    async (tx) => {
      const scope = await outletMoveScope(tx, user, propertyId);
      if (!scope.all && (!scope.outlets.includes(source) || !scope.outlets.includes(destination)))
        throw new ForbiddenException('Move outlet permission is required at both outlets.');
      const matches =
        input.action === 'preview-all'
          ? await ordersMatchingOutletFilters(
              tx,
              user,
              propertyId,
              input.filters,
              input.view,
              source,
            )
          : undefined;
      const ids =
        input.action === 'move'
          ? input.orders.map((order) => order.id)
          : input.action === 'preview'
            ? input.ids
            : (matches ?? []).map((order) => order.id);
      if (input.action === 'move') {
        await tx.$queryRaw`
        SELECT id FROM active_orders WHERE "propertyId"=${propertyId} AND id=ANY(${ids}::text[])
        ORDER BY id FOR UPDATE
      `;
        const moved = [];
        for (const { id, ...change } of input.orders) {
          const outcome = await transferOrder(
            tx,
            user,
            propertyId,
            { id, source, destination, change: { ...change, reason: input.reason } },
            scope,
            true,
          );
          if (!('moved' in outcome))
            throw new ConflictException('Review the selected orders again.');
          moved.push({ id, paid: outcome.paid, revision: outcome.revision });
        }
        return { moved };
      }
      const orders = [];
      for (const id of ids) {
        try {
          const outcome = await transferOrder(
            tx,
            user,
            propertyId,
            { id, source, destination },
            scope,
            true,
          );
          if ('moved' in outcome) throw new ConflictException('Review the selected orders again.');
          orders.push({
            id,
            revision: outcome.revision,
            assignment: outcome.assignment,
            total: outcome.total,
            paid: 'paid' in outcome && outcome.paid === true,
          });
        } catch (error) {
          if (!(
            error instanceof ConflictException ||
            error instanceof NotFoundException ||
            error instanceof ForbiddenException ||
            error instanceof BadRequestException
          ))
            throw error;
          orders.push({ id, error: error.message });
        }
      }
      return matches ? { orders, matches } : { orders };
    },
    75000,
  );
}
