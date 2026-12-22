import { productPriceMode } from './catalog-inventory.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  ProductWorkspaceProductSchema,
  ProductWorkspaceUpdateSchema,
  productCatalogueGroup,
} from '@hotelqr/contracts';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { applyMovement } from './store.controller.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import type { ProductWorkspaceService } from './product-workspace.service.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';

const uuid = z.string().uuid(),
  qty = z.number().int().nonnegative().max(1000000),
  short = z.string().trim().min(1).max(120);
const skuLine = z
  .object({
    item: uuid,
    source: z.union([uuid, z.literal('shared')]),
    revision: z.number().int().nonnegative(),
    quantity: qty,
  })
  .strict();
const variants = z
  .object({
    kind: z.literal('profile'),
    item: uuid,
    previous: uuid.optional(),
    minimum: qty,
    shelf: z.string().trim().max(100),
    consume: z.boolean().optional(),
    family: z.string().trim().max(120),
    supplier: uuid.optional(),
    ingredients: z
      .array(z.object({ item: uuid, quantity: z.number().positive().max(100000) }).strict())
      .max(100)
      .optional(),
  })
  .strict();
export const requestSchema = z.discriminatedUnion('kind', [
  variants,
  z
    .object({
      kind: z.literal('procurement'),
      supplier: uuid,
      lines: z
        .array(skuLine.extend({ unitCost: z.number().int().nonnegative().max(2147483647) }))
        .min(1)
        .max(100),
      note: short,
    })
    .strict(),
  z
    .object({
      kind: z.literal('loss'),
      line: skuLine,
      category: z.enum(['damage', 'spoilage', 'supplier return', 'loss']),
      note: short,
    })
    .strict(),
  z
    .object({
      kind: z.literal('supplierEdit'),
      supplier: uuid,
      previous: z.string().datetime(),
      name: short,
      contact: short,
    })
    .strict(),
  z.object({ kind: z.literal('supplier'), name: short, contact: short }).strict(),
  z
    .object({
      kind: z.literal('purchase'),
      line: skuLine,
      supplier: uuid,
      unitCost: z.number().int().nonnegative().max(2147483647),
    })
    .strict(),
  z
    .object({ kind: z.literal('count'), lines: z.array(skuLine).min(1).max(100), note: short })
    .strict(),
  z
    .object({
      kind: z.literal('price'),
      products: z.array(ProductWorkspaceProductSchema).min(1).max(100),
      until: z.string().datetime().optional(),
      due: z.string().datetime().optional(),
      approval: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('resolve'),
      id: uuid,
      decision: z.enum(['cancel', 'approve', 'receive']),
      lot: short.optional(),
      index: z.number().int().nonnegative().max(99).optional(),
      quantity: qty.optional(),
      expires: z.string().date().optional(),
      revision: z.number().int().nonnegative().optional(),
    })
    .strict(),
]);
type Request = z.infer<typeof requestSchema>;
interface Entry {
  id: string;
  actor: string;
  state: string;
  payload: Request;
  property_id: string;
  reviewer: string | null;
}
type Db = Prisma.TransactionClient;
export async function operations(db: Db, p: string) {
  return db.$queryRaw`SELECT DISTINCT ON (id) id,actor,payload,state,reviewer,created,updated,due FROM (
  SELECT * FROM sku_operations WHERE property_id=${p} AND (kind='supplier' OR state IN ('pending','scheduled'))
  UNION ALL SELECT * FROM sku_operations WHERE property_id=${p} AND kind='purchase' AND state='completed' AND coalesce(payload->>'expires','')<>''
  UNION ALL (SELECT DISTINCT ON (payload->>'item') * FROM sku_operations WHERE property_id=${p} AND kind='profile' ORDER BY payload->>'item',created DESC)
  UNION ALL (SELECT * FROM sku_operations WHERE property_id=${p} AND kind NOT IN ('profile','supplier') AND state NOT IN ('pending','scheduled') AND (kind<>'purchase' OR coalesce(payload->>'expires','')='') ORDER BY updated DESC LIMIT 300)
  ) t`;
}
async function get(db: Db, p: string, id: string) {
  const [row] = await db.$queryRaw<
    Entry[]
  >`select * from sku_operations where property_id=${p} and id=${id} for update`;
  if (!row) throw new NotFoundException('Record unavailable');
  return row;
}
async function finish(
  tx: Db,
  row: Entry,
  actor: string,
  state: string,
  metadata: Record<string, string> = {},
) {
  const n =
    await tx.$executeRaw`UPDATE sku_operations SET reviewer=${actor}, state=${state}, updated=now(),payload=payload || ${JSON.stringify(metadata)}::jsonb WHERE id=${row.id} AND property_id=${row.property_id} AND state=${row.state}`;
  if (n !== 1) throw new ConflictException('This request has changed.');
}
export async function skuOperation(
  db: PrismaClient,
  workspace: ProductWorkspaceService,
  p: string,
  actor: StaffUserData,
  req: Request,
) {
  if (req.kind === 'resolve' && req.decision === 'approve') {
    const [price] = await db.$queryRaw<
      Entry[]
    >`select * from sku_operations where property_id=${p} and id=${req.id} and kind='price' and state='pending' and due is null`;
    if (price && price.payload.kind === 'price') {
      if (price.actor === actor.id)
        throw new ForbiddenException('A different administrator must approve this.');
      await workspace.update(
        { propertyId: p, products: price.payload.products },
        actor,
        undefined,
        (tx) => finish(tx, price, actor.id, 'completed'),
      );
      return { id: price.id };
    }
  }
  return db.$transaction(
    async (tx) => {
      const id = randomUUID();
      if (req.kind === 'supplierEdit') {
        const old = await get(tx, p, req.supplier);
        if (
          old.payload.kind !== 'supplier' ||
          new Date((old as Entry & { updated: Date }).updated).toISOString() !== req.previous
        )
          throw new ConflictException('Supplier changed. Refresh inventory.');
        await tx.$executeRaw`update sku_operations set payload=payload||${JSON.stringify({ name: req.name, contact: req.contact })}::jsonb,updated=now() where property_id=${p} and id=${old.id}`;
      }
      if (req.kind === 'resolve') {
        const row = await get(tx, p, req.id);
        if (!['pending', 'scheduled'].includes(row.state))
          throw new ConflictException('Request already processed');
        const action = row.payload;
        if (req.decision === 'cancel') {
          await finish(tx, row, actor.id, 'cancelled');
          return { id: row.id };
        }
        if (row.state !== 'pending') throw new ConflictException('Already scheduled');
        if (
          (action.kind === 'procurement' || action.kind === 'purchase') &&
          req.decision === 'receive'
        ) {
          const index = req.index ?? 0;
          const lines =
            action.kind === 'purchase'
              ? [{ ...action.line, unitCost: action.unitCost }]
              : action.lines;
          const l = lines[index] as (typeof lines)[number] & { received?: number };
          if (!l || !req.lot || req.revision === undefined)
            throw new BadRequestException('Select a purchase line, batch and current balance');
          const left = l.quantity - (l.received ?? 0);
          const units = req.quantity ?? left;
          if (!units || units > left || (action.kind === 'purchase' && units !== left))
            throw new ConflictException('Quantity exceeds outstanding units');
          await applyMovement(tx, l.item, actor, {
            kind: 'receive',
            source: l.source,
            quantity: units,
            unitsPerPack: 1,
            reason: 'PO ' + row.id + ' · ' + req.lot,
            revision: req.revision,
            requestId: randomUUID(),
          });
          const balance = await tx.stockBalance.findUniqueOrThrow({
            where: { menuItemId_locationKey: { menuItemId: l.item, locationKey: l.source } },
          });
          await tx.$executeRaw`insert into sku_lots(property_id,balance_id,receipt,lot,expires,remaining,unit_cost) values(${p},${balance.id},${row.id},${req.lot},${req.expires ?? null}::date,${units},${l.unitCost})`;
          l.received = (l.received ?? 0) + units;
          if (action.kind === 'procurement') {
            await tx.$executeRaw`update sku_operations set payload=${JSON.stringify(action)}::jsonb where id=${row.id} and property_id=${p}`;
            if (lines.some((v) => ((v as { received?: number }).received ?? 0) < v.quantity)) {
              await finish(tx, row, actor.id, 'pending');
              return { id: row.id };
            }
          }
          await finish(tx, row, actor.id, 'completed', {
            lot: req.lot,
            expires: req.expires ?? '',
          });
        } else if (action.kind === 'loss' && req.decision === 'approve') {
          if (row.actor === actor.id)
            throw new ForbiddenException('A different administrator must approve this.');
          const l = action.line;
          await applyMovement(
            tx,
            l.item,
            actor,
            {
              kind: 'waste',
              source: l.source,
              quantity: l.quantity,
              unitsPerPack: 1,
              reason: action.category + ' · ' + action.note,
              revision: l.revision,
              requestId: randomUUID(),
            },
            undefined,
            true,
          );
          await finish(tx, row, actor.id, 'completed');
        } else if (req.decision === 'receive') throw new BadRequestException('Not a purchase');
        if (action.kind === 'purchase' || action.kind === 'procurement' || action.kind === 'loss') {
          if (action.kind === 'loss' && req.decision !== 'approve') throw new BadRequestException();
          if (action.kind !== 'loss' && req.decision !== 'receive') throw new BadRequestException();
          return { id: row.id };
        }
        if (row.actor === actor.id || req.decision !== 'approve')
          throw new ForbiddenException('A different administrator must approve this.');
        if (action.kind === 'count') {
          for (const l of [...action.lines].sort((a, b) => a.item.localeCompare(b.item)))
            await applyMovement(
              tx,
              l.item,
              actor,
              {
                kind: 'count',
                source: l.source,
                quantity: l.quantity,
                unitsPerPack: 1,
                reason: 'Stocktake ' + row.id + ' · ' + action.note,
                revision: l.revision,
                requestId: randomUUID(),
              },
              undefined,
              true,
            );
          await finish(tx, row, actor.id, 'completed');
        } else if (action.kind === 'price' && action.due)
          await finish(tx, row, actor.id, 'scheduled');
        else throw new BadRequestException('Select the correct action');
        return { id: row.id };
      }
      if (
        (req.kind === 'profile' || req.kind === 'purchase' || req.kind === 'procurement') &&
        req.supplier &&
        (await get(tx, p, req.supplier)).payload.kind !== 'supplier'
      )
        throw new BadRequestException('Select a supplier');
      const ids = new Set(
        req.kind === 'profile'
          ? [req.item, ...(req.ingredients ?? []).map((v) => v.item)]
          : req.kind === 'purchase' || req.kind === 'loss'
            ? [req.line.item]
            : req.kind === 'count' || req.kind === 'procurement'
              ? req.lines.map((v) => v.item)
              : req.kind === 'price'
                ? req.products.map((v) => v.menuItemId)
                : [],
      );
      const items = await tx.menuItem.findMany({
        where: { propertyId: p, id: { in: [...ids] } },
        select: {
          id: true,
          sourceData: true,
          sku: true,
          stockTracked: true,
          stockUnit: true,
          stockBalances: true,
        },
      });
      if (items.length !== ids.size || items.some((i) => productCatalogueGroup(i) === 'services'))
        throw new BadRequestException('Check products at this property');
      if (req.kind === 'profile' && req.ingredients?.some((i) => i.item === req.item))
        throw new BadRequestException('Cannot add product as its own ingredient');
      if (req.kind === 'profile' && req.consume) {
        const parts = req.ingredients ?? [];
        if (!parts.length || new Set(parts.map((v) => v.item)).size !== parts.length)
          throw new BadRequestException('Enter distinct ingredients.');
        for (const part of parts) {
          const product = items.find((i) => i.id === part.item);
          if (!product?.stockTracked || !Number.isInteger(part.quantity))
            throw new BadRequestException(
              'Use tracked ingredients and whole base units, for example 25 ml.',
            );
          Object.assign(part, { unit: product.stockUnit });
        }
      }
      if (req.kind === 'profile') {
        await tx.$queryRaw`select id from menu_items where id=${req.item} and "propertyId"=${p} for update`;
        const [prior] = await tx.$queryRaw<
          { id: string }[]
        >`select id from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${req.item} order by created desc limit 1`;
        if (prior?.id !== req.previous)
          throw new ConflictException('Profile changed. Reload inventory.');
      }
      if (req.kind === 'purchase' && !req.line.quantity)
        throw new BadRequestException('Enter a positive quantity');
      if (
        req.kind === 'count' ||
        req.kind === 'purchase' ||
        req.kind === 'procurement' ||
        req.kind === 'loss'
      ) {
        const lines = req.kind === 'purchase' || req.kind === 'loss' ? [req.line] : req.lines;
        if (req.kind !== 'count' && lines.some((l) => !l.quantity))
          throw new BadRequestException('Enter a positive quantity');
        if (new Set(lines.map((l) => l.item + l.source)).size !== lines.length)
          throw new BadRequestException('Duplicate count');
        for (const l of lines) {
          const product = items.find((i) => i.id === l.item)!;
          const balance = product.stockBalances.find((b) => b.locationKey === l.source);
          if (!product.stockTracked || !balance || balance.revision !== l.revision)
            throw new ConflictException('Refresh and review current balances');
          Object.assign(l, { expected: balance.onHand });
        }
      }
      let state = 'completed',
        due: string | null = null;
      if (
        req.kind === 'purchase' ||
        req.kind === 'count' ||
        req.kind === 'procurement' ||
        req.kind === 'loss'
      )
        state = 'pending';
      if (req.kind === 'price') {
        const check = ProductWorkspaceUpdateSchema.safeParse({
          propertyId: p,
          products: req.products,
        });
        if (
          !check.success ||
          (!req.approval && !req.due) ||
          req.products.some(
            (r) =>
              r.assignedOutletIds !== undefined ||
              r.outlets?.some((o) =>
                Object.keys(o).some(
                  (k) => !['outletId', 'expectedRevision', 'priceMode', 'priceMinor'].includes(k),
                ),
              ),
          )
        )
          throw new BadRequestException('Check the price proposal');
        if (req.until && (!req.due || Date.parse(req.until) <= Date.parse(req.due)))
          throw new BadRequestException('End the promotion after its start.');
        due = req.due ?? null;
        if (due && Date.parse(due) <= Date.now())
          throw new BadRequestException('Choose a future date');
        state = req.approval ? 'pending' : 'scheduled';
      }
      await tx.$executeRaw`insert into sku_operations(id,property_id,actor,kind,payload,state,due) values(${id},${p},${actor.id},${req.kind},${JSON.stringify(req)}::jsonb,${state},${due}::timestamptz)`;
      return { id };
    },
    { isolationLevel: 'Serializable', timeout: 30000 },
  );
}
export async function runPrices(db: PrismaClient, workspace: ProductWorkspaceService) {
  const entries = await db.$queryRaw<
    Entry[]
  >`select * from sku_operations where state='scheduled' and due<=now() order by due limit 20`;
  for (const row of entries)
    await runWithTenantScope([row.property_id], async () => {
      const p = row.property_id,
        id = row.reviewer ?? row.actor;
      if (row.payload.kind !== 'price') return;
      try {
        const user = await db.user.findFirst({
          where: { id, status: 'active' },
          select: {
            name: true,
            email: true,
            roleAssignments: {
              where: {
                propertyId: p,
                outletId: null,
                role: { in: ['group_admin', 'property_admin'] },
              },
            },
          },
        });
        if (!user?.roleAssignments.length) throw new ForbiddenException();
        const promo = row.payload;
        if (promo.until && Date.parse(promo.until) <= Date.now())
          throw new ConflictException('Promotion already expired');
        const before = promo.until
          ? await db.menuItem.findMany({
              where: { propertyId: p, id: { in: promo.products.map((v) => v.menuItemId) } },
              include: { outletMenuItems: true },
            })
          : [];
        await workspace.update(
          { propertyId: p, products: promo.products },
          {
            id,
            name: user.name,
            email: user.email,
            propertyId: p,
            roles: user.roleAssignments.map((r) => ({ role: r.role, propertyId: p })),
          },
          undefined,
          async (tx) => {
            if (promo.until) {
              const restore = [];
              for (const old of before) {
                const change = promo.products.find((v) => v.menuItemId === old.id)!;
                if (change.expectedRevision !== old.revision)
                  throw new ConflictException('Refresh price');
                if (change.basePriceMinor !== undefined && old.basePriceMinor === null)
                  throw new BadRequestException('Set a base price first');
                const latest = await tx.menuItem.findUniqueOrThrow({
                  where: { id: old.id },
                  include: { outletMenuItems: true },
                });
                restore.push({
                  menuItemId: old.id,
                  expectedRevision: latest.revision,
                  ...(change.basePriceMinor !== undefined
                    ? { basePriceMinor: old.basePriceMinor }
                    : {}),
                  outlets: latest.outletMenuItems.map((o) => {
                    const previous = old.outletMenuItems.find((v) => v.id === o.id)!;
                    const edited = change.outlets?.find((v) => v.outletId === o.outletId);
                    const mode = productPriceMode(old, previous);
                    return {
                      outletId: o.outletId,
                      expectedRevision: o.revision,
                      ...(edited?.priceMode
                        ? {
                            priceMode: mode,
                            ...(mode === 'custom' ? { priceMinor: previous.priceMinor } : {}),
                          }
                        : {}),
                    };
                  }),
                });
              }
              const payload = requestSchema.parse({
                kind: 'price',
                products: restore,
                approval: false,
                due: promo.until,
              });
              await tx.$executeRaw`insert into sku_operations(id,property_id,actor,kind,payload,state,due) values(${randomUUID()},${p},${id},'price',${JSON.stringify(payload)}::jsonb,'scheduled',${promo.until}::timestamptz)`;
            }
            await finish(tx, row, id, 'completed');
          },
        );
      } catch (e) {
        if (!(
          e instanceof ForbiddenException ||
          e instanceof ConflictException ||
          e instanceof BadRequestException ||
          e instanceof NotFoundException
        ))
          throw e;
        await db.$executeRaw`update sku_operations set state='conflict',updated=now() where id=${row.id} and state='scheduled'`;
      }
    });
}
