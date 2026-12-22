import { requireDirectAllowed } from './stores.js';
import {
  Body,
  ConflictException,
  Controller,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const location = z.union([z.literal('shared'), z.string().uuid()]);
const operation = z
  .object({
    kind: z.enum(['receive', 'count', 'waste', 'transfer']),
    source: location,
    destination: location.optional(),
    quantity: z.number().int().min(0).max(1000000),
    unitsPerPack: z.number().int().min(1).max(10000),
    reason: z.string().trim().min(3).max(300),
    revision: z.number().int().nonnegative(),
    requestId: z.string().uuid(),
  })
  .strict()
  .refine((v) => v.kind === 'count' || v.quantity > 0, 'Enter a positive quantity')
  .refine(
    (v) => (v.kind === 'transfer' ? v.destination && v.destination !== v.source : !v.destination),
    'Select a different destination for transfers',
  );
@Controller('api/v1/admin/menu-items/:id/store-operations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class StoreController {
  constructor(private readonly db: PrismaClient) {}
  @Post()
  async record(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(operation)) input: z.infer<typeof operation>,
  ) {
    return this.db.$transaction((tx) => applyMovement(tx, id, actor, input));
  }
}
export async function applyMovement(
  tx: Prisma.TransactionClient,
  id: string,
  actor: StaffUserData,
  input: z.infer<typeof operation>,
  inventoryGrant?: string,
  reviewed = false,
) {
  const properties = actor.roles
    .filter((r) => ['property_admin', 'group_admin'].includes(r.role) && !r.outletId)
    .map((r) => r.propertyId);
  if (inventoryGrant) properties.push(inventoryGrant);
  const item = await tx.menuItem.findFirst({
    where: { id, propertyId: { in: properties } },
    select: { id: true, propertyId: true },
  });
  if (!item) throw new NotFoundException('Product unavailable');
  await tx.$queryRaw`SELECT id FROM menu_items WHERE id=${id} FOR UPDATE`;
  const key = 'store:' + item.propertyId + ':' + input.requestId;
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        id,
        actor.id,
        input.kind,
        input.source,
        input.destination ?? null,
        input.quantity,
        input.unitsPerPack,
        input.reason,
        input.revision,
      ]),
    )
    .digest('hex');
  const previous = await tx.stockMovement.findUnique({ where: { eventKey: key } });
  if (previous) {
    const log = await tx.auditLog.findFirst({
      where: {
        targetType: 'stock_movement',
        targetId: previous.id,
        action: 'stock.' + input.kind,
      },
      select: { after: true },
    });
    if ((log?.after as { digest?: string })?.digest !== digest)
      throw new ConflictException('Stock reference already used.');
    return previous;
  }
  if (!reviewed && (input.kind === 'waste' || input.kind === 'count'))
    await requireDirectAllowed(tx, item.propertyId);
  const units = input.quantity * input.unitsPerPack;
  if (units > 1000000000) throw new ConflictException('Quantity exceeds the stock limit.');
  const keys = [input.source, ...(input.destination ? [input.destination] : [])].sort();
  const balances = new Map<
    string,
    { id: string; onHand: number; reserved: number; revision: number }
  >();
  for (const locationKey of keys) {
    if (
      locationKey !== 'shared' &&
      !(await tx.outletMenuItem.findFirst({
        where: {
          menuItemId: id,
          outletId: locationKey,
          stockMode: 'outlet',
          outlet: { propertyId: item.propertyId, status: 'active' },
        },
      }))
    )
      throw new ConflictException('Select an active outlet with independent stock.');
    const row = await tx.stockBalance.upsert({
      where: { menuItemId_locationKey: { menuItemId: id, locationKey } },
      create: { menuItemId: id, propertyId: item.propertyId, locationKey },
      update: {},
    });
    balances.set(locationKey, row);
  }
  const source = balances.get(input.source)!;
  if (source.revision !== input.revision)
    throw new ConflictException('Stock changed. Review the current balance.');
  const delta =
    input.kind === 'count' ? units - source.onHand : input.kind === 'receive' ? units : -units;
  for (const locationKey of keys) {
    const balance = balances.get(locationKey)!;
    const change = locationKey === input.source ? delta : units;
    if (balance.onHand + change < balance.reserved || balance.onHand + change > 1000000000)
      throw new ConflictException(
        'Movement would consume reserved stock or exceed the stock limit.',
      );
    const updated = await tx.stockBalance.updateMany({
      where: { id: balance.id, revision: balance.revision },
      data: { onHand: { increment: change }, revision: { increment: 1 } },
    });
    if (!updated.count) throw new ConflictException('Stock changed. Review and retry.');
  }
  const row = await tx.stockMovement.create({
    data: {
      propertyId: item.propertyId,
      balanceId: source.id,
      kind: input.kind,
      quantity: delta,
      actorId: actor.id,
      reason: input.reason,
      eventKey: key,
    },
  });
  if (input.destination)
    await tx.stockMovement.create({
      data: {
        propertyId: item.propertyId,
        balanceId: balances.get(input.destination)!.id,
        kind: 'transfer_in',
        quantity: units,
        actorId: actor.id,
        reason: input.reason,
        eventKey: key + ':in',
      },
    });
  await tx.menuItem.update({
    where: { id },
    data: { stockTracked: true, revision: { increment: 1 } },
  });
  await tx.auditLog.create({
    data: {
      propertyId: item.propertyId,
      actorId: actor.id,
      actorType: 'staff',
      action: 'stock.' + input.kind,
      targetType: 'stock_movement',
      targetId: row.id,
      before: { onHand: source.onHand },
      after: { ...input, digest, onHand: source.onHand + delta },
    },
  });
  return row;
}
export { operation as stockOperationSchema };
