import { stockAlerts } from './stock-alerts.js';
import { stockOverview, command, dutyRead, dutyWrite } from './duty-stock.js';
import { context as hotelScope } from '../foundation/model.js';
import { overview as financeOverview } from '../foundation/finance.js';
import {
  inventoryArchive,
  counterOnly,
  inventoryHistory,
  evidencePhoto,
  runDigests,
  storeRead,
  storeWrite,
  storeCommand,
} from './stores.js';
import { operations, requestSchema, runPrices, skuOperation } from './sku-operations.js';
import { readPresets } from './sku-presets.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Query,
  Param,
  NotFoundException,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { AdminMenuItemService } from '../admin/admin.services.js';
import { CatalogService } from './catalog.service.js';
import { gallery } from './gallery.js';
import { ProductWorkspaceService } from './product-workspace.service.js';
import {
  productAssignedToOutlet,
  productPriceMode,
  syncProductOutlets,
} from './catalog-inventory.js';
import {
  CreateMenuItemSchema,
  CreateModifierGroupSchema,
  CreateMenuItemTranslationSchema,
  ProductWorkspaceProductSchema,
  ProductGalleryUpdateSchema,
  StockAdjustmentSchema,
  LanguageTagSchema,
  DietaryTagSchema,
  ProductImageUploadSchema,
  UpdateMenuItemSchema,
  ProductWorkspaceUpdateSchema,
  productCatalogueGroup,
  retailCode,
  type ScanLink,
} from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { applyMovement, stockOperationSchema } from './store.controller.js';
import { randomUUID } from 'node:crypto';
import { assistedOutletScope } from '../order/assisted-scope.js';
type Tx = Prisma.TransactionClient;
const uuid = z.string().uuid(),
  reason = z.string().trim().min(3).max(200);
const options = z
  .object({
    sales: z.boolean().default(true),
    approval: z.boolean().default(false),
    offline: z.boolean().default(true),
    sound: z.boolean().default(true),
    vibrate: z.boolean().default(true),
    continuous: z.boolean().default(true),
    autoSubmit: z.boolean().default(false),
    labels: z.boolean().default(true),
    grants: z.record(uuid, z.enum(['registrar', 'inventory'])).default({}),
    labelWidth: z.number().int().min(30).max(150).default(50),
    labelHeight: z.number().int().min(20).max(150).default(30),
  })
  .strict();
export const link = z
  .object({
    item: uuid,
    code: z.string().trim().min(3).max(160),
    label: z.string().trim().min(2).max(64),
    units: z.number().int().min(1).max(99).default(1),
    alternative: uuid.optional(),
    stockOnly: z.boolean().default(false),
    replacement: uuid.optional(),
    reason: reason.optional(),
  })
  .strict();
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('register'), entries: z.array(link).min(1).max(250) }),
  z.object({ action: z.literal('settings'), revision: z.number().int(), settings: options }),
  z.object({ action: z.enum(['approve', 'decline', 'retire', 'verify']), id: uuid, reason }),
  z.object({ action: z.literal('stock'), item: uuid, operation: stockOperationSchema }),
  z.object({
    action: z.literal('scan'),
    outlet: uuid,
    code: z.string().trim().min(1).max(64),
    result: z.enum(['matched', 'unknown', 'resolved']),
  }),
]);
type Link = {
  id: string;
  item_id: string;
  normalized: string;
  code: string;
  state: string;
  actor: string;
  details: z.infer<typeof link>;
};
async function policy(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    { settings: unknown; revision: number }[]
  >`select settings - 'appAccess' - 'photoPresets' - 'photoVersion' as settings,revision from sku_options where property_id=${p}`;
  return { settings: options.parse(row?.settings ?? {}), revision: row?.revision ?? 0 };
}
async function links(tx: Tx, p: string) {
  return tx.$queryRaw<
    Link[]
  >`select id,item_id,code,normalized,state,details,actor,created from sku_links where property_id=${p} and state in ('active','pending') order by created desc`;
}
export async function barcodeMenu(db: Tx, p: string, rows: { id: string; menuItemId: string }[]) {
  const index = new Map<string, ScanLink[]>();
  const { settings } = await policy(db, p);
  if (settings.sales) {
    const ids = new Map(rows.map((r) => [r.menuItemId, r.id]));
    for (const l of await links(db, p)) {
      const d = l.details;
      if (l.state !== 'active' || d.stockOnly || !ids.has(l.item_id)) continue;
      const a = d.alternative ? ids.get(d.alternative) : undefined;
      if (d.alternative && !a) continue;
      const list = index.get(l.item_id) ?? [];
      list.push({ id: l.id, key: l.normalized, label: d.label, units: d.units, alternative: a });
      index.set(l.item_id, list);
    }
  }
  return index;
}
function scopedOutlets(actor: StaffUserData, p: string) {
  const roles = actor.roles.filter((r) => r.propertyId === p);
  return roles.some((r) => !r.outletId) ? null : new Set(roles.map((r) => r.outletId));
}
function rights(actor: StaffUserData, p: string, s: Pick<z.infer<typeof options>, 'grants'>) {
  const roles = actor.roles.filter((r) => r.propertyId === p);
  if (!roles.length || actor.lockedStation) throw new ForbiddenException();
  const has = (...names: string[]) => roles.some((r) => !r.outletId && names.includes(r.role));
  const admin = has('group_admin', 'property_admin');
  const manager = admin || has('manager');
  const assigned = actor.grants?.filter((g) => g.propertyId === p && !g.outletId) ?? [];
  const grant = assigned.some((g) => g.tasks.includes('stock.manage'))
    ? 'inventory'
    : (s.grants[actor.id] ??
      (assigned.some((g) => g.tasks.includes('sku.register')) ? 'registrar' : undefined));
  return {
    admin,
    manager,
    register: manager || !!grant,
    inventory: admin || has('manager', 'accountant') || grant === 'inventory',
    stock: admin || grant === 'inventory',
    read: manager || !!grant || has('accountant'),
  };
}

// The device stays confined to /staff/sku/:property. Never accept property, stock,
// availability or outlet assignment changes in a pricing request.
const amount = z.number().int().min(0).max(2147483647);
const revision = z.number().int().nonnegative();
const target = { menuItemId: uuid, expectedRevision: revision };
const write = z.discriminatedUnion('action', [
  z.object({ action: z.literal('operation'), request: requestSchema }).strict(),
  z
    .object({
      action: z.literal('reviseModifier'),
      ...target,
      groupId: uuid,
      optionIds: z.array(uuid.nullable()).max(100),
      group: CreateModifierGroupSchema,
    })
    .strict(),

  z
    .object({
      action: z.literal('workspace'),
      products: z.array(ProductWorkspaceProductSchema).min(1).max(100),
    })
    .strict(),
  z.object({ action: z.literal('history'), ...target }).strict(),
  z.object({ action: z.literal('balance'), ...target, entry: StockAdjustmentSchema }).strict(),
  z
    .object({
      action: z.literal('arrange'),
      ...target,
      imageFit: ProductGalleryUpdateSchema.shape.imageFit,
      photos: ProductGalleryUpdateSchema.shape.photos,
    })
    .strict(),
  z
    .object({
      action: z.literal('translation'),
      ...target,
      entry: CreateMenuItemTranslationSchema,
      version: revision,
    })
    .strict(),
  z.object({ action: z.literal('modifier'), ...target, group: CreateModifierGroupSchema }).strict(),

  z
    .object({
      action: z.literal('photo'),
      ...target,
      data: ProductImageUploadSchema.shape.data,
      sourceUrl: ProductImageUploadSchema.shape.sourceUrl,
      replaceUrl: z.string().min(1).max(4096).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('gallery'),
      ...target,
      url: z.string().min(1).max(4096),
      operation: z.enum(['cover', 'remove']),
    })
    .strict(),
  z
    .object({
      action: z.literal('edit'),
      ...target,
      changes: UpdateMenuItemSchema.pick({
        sku: true,
        reviewRequired: true,
        reviewNote: true,
        allergenTags: true,
        dietaryTags: true,
        stockTracked: true,
        stockUnit: true,
        imageSourceUrl: true,
        categoryId: true,
        brand: true,
        packageSize: true,
        alcoholic: true,
        kitchenStation: true,
      })
        .extend({
          name: z.string().trim().min(1).max(200).optional(),
          description: z.string().trim().max(4000).optional(),
        })
        .strict()
        .refine((c) => Object.keys(c).length > 0),
    })
    .strict(),
  z
    .object({
      action: z.literal('visibility'),
      ...target,
      active: z.boolean(),
      initial: z
        .object({ priceMinor: amount, outletIds: z.array(uuid).min(1).max(250) })
        .strict()
        .optional(),
      outlets: z.array(z.object({ outletId: uuid, expectedRevision: revision }).strict()).max(250),
    })
    .strict(),
  z
    .object({
      action: z.literal('create'),
      product: CreateMenuItemSchema.pick({
        sku: true,
        baseNameI18n: true,
        baseDescI18n: true,
        categoryId: true,
        brand: true,
        packageSize: true,
        alcoholic: true,
        catalogOutletId: true,
        kitchenStation: true,
        isActive: true,
        costPriceMinor: true,
      })
        .extend({
          catalogueGroup: z.enum(['red', 'blue', 'other']),
          basePriceMinor: amount.optional(),
          catalogManaged: z.boolean().default(true),
          stockTracked: z.boolean().default(false),
          stockUnit: CreateMenuItemSchema.shape.stockUnit,
          dietaryTags: CreateMenuItemSchema.shape.dietaryTags,
          allergenTags: CreateMenuItemSchema.shape.allergenTags,
          reviewRequired: z.boolean().default(false),
          reviewNote: CreateMenuItemSchema.shape.reviewNote,
          isActive: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal('prices'),
      products: z
        .array(
          z
            .object({
              menuItemId: uuid,
              expectedRevision: revision,
              basePriceMinor: amount.optional(),
              costPriceMinor: amount.nullable().optional(),
              outlets: z
                .array(
                  z
                    .object({
                      outletId: uuid,
                      expectedRevision: revision,
                      priceMode: z.enum(['default', 'custom']).optional(),
                      priceMinor: amount.optional(),
                    })
                    .strict(),
                )
                .max(250),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .strict(),
]);
function skuProduct(i: { sku: string; sourceData: unknown }) {
  const group = productCatalogueGroup(i);
  return group !== 'services' && !(group === 'ungrouped' && i.sku.startsWith('PERF-'));
}
@Controller('api/v1/staff/sku')
@UseGuards(JwtAuthGuard)
export class BarcodeController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private items: AdminMenuItemService,
    private workspace: ProductWorkspaceService,
    private catalog: CatalogService,
  ) {}
  private scheduler?: NodeJS.Timeout;
  onModuleInit() {
    let busy = false;
    this.scheduler = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await runPrices(this.db, this.workspace);
        await runDigests(this.db);
      } catch {
        console.error('Could not check scheduled SKU prices or inventory alerts');
      } finally {
        busy = false;
      }
    }, 30000);
    this.scheduler.unref();
  }
  onModuleDestroy() {
    clearInterval(this.scheduler);
  }
  // Navigation must reflect delegated grants without loading a product catalogue
  // or granting access to the general management workspace.
  @Get('properties')
  @Header('Cache-Control', 'no-store')
  async properties(@CurrentUser() actor: StaffUserData) {
    if (actor.lockedStation || !actor.roles.length) return [];
    const ids = [...new Set(actor.roles.map((role) => role.propertyId))];
    const rows = await this.db.$queryRaw<
      { id: string; name: string; grant: string | null; assigned: boolean }[]
    >`
      SELECT p.id, p.name, o.settings->'grants'->>${actor.id}::text AS "grant", exists(select 1 from store_delegations d where d.property_id=p.id and d.staff=${actor.id}) as assigned
      FROM properties p LEFT JOIN sku_options o ON o.property_id=p.id
      WHERE p.id = ANY(${ids}::text[]) ORDER BY p.name, p.id`;
    const isKeeper = (p: string) =>
      actor.roles.some((r) => r.propertyId === p && r.role === 'stock_keeper');
    const storeReadAccess = (p: string) =>
      isKeeper(p) ||
      actor.grants?.some((g) => g.propertyId === p && g.tasks.includes('stock.view'));
    return rows
      .filter(
        ({ id, grant }) =>
          storeReadAccess(id) ||
          rights(actor, id, {
            grants: grant === 'registrar' || grant === 'inventory' ? { [actor.id]: grant } : {},
          }).read,
      )
      .map(({ id, name, grant, assigned }) => ({
        ...(storeReadAccess(id) &&
        !rights(actor, id, {
          grants: grant === 'inventory' || grant === 'registrar' ? { [actor.id]: grant } : {},
        }).read
          ? { storesOnly: true }
          : {}),
        ...(isKeeper(id) ||
        (assigned && grant === 'inventory') ||
        actor.grants?.some(
          (g) => g.propertyId === id && !g.outletId && g.tasks.includes('stock.manage'),
        )
          ? { storeDuty: true }
          : {}),
        id,
        name,
        inventory:
          !!storeReadAccess(id) ||
          grant === 'inventory' ||
          actor.grants?.some(
            (g) => g.propertyId === id && !g.outletId && g.tasks.includes('stock.manage'),
          ) ||
          actor.roles.some(
            (r) =>
              r.propertyId === id &&
              !r.outletId &&
              ['group_admin', 'property_admin', 'manager', 'accountant'].includes(r.role),
          ),
      }));
  }

  @Get(':property/stock-alerts')
  @Header('Cache-Control', 'private, no-store')
  alerts(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() actor: StaffUserData) {
    return stockAlerts(this.db, p, actor);
  }

  @Get(':property/stock-overview')
  @Header('Cache-Control', 'private, no-store')
  overview(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() actor: StaffUserData) {
    return stockOverview(this.db, p, actor);
  }

  @Get(':property/duty-stock')
  @Header('Cache-Control', 'private, no-store')
  dutyStock(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outlet') o?: string,
  ) {
    return dutyRead(this.db, p, actor, o);
  }

  @Post(':property/duty-stock/:outlet')
  changeDutyStock(
    @Param('property', ParseUUIDPipe) p: string,
    @Param('outlet', ParseUUIDPipe) o: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(command)) body: z.infer<typeof command>,
  ) {
    return dutyWrite(this.db, p, o, actor, body);
  }

  @Get(':property/stores')
  @Header('Cache-Control', 'no-store')
  async inventory(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Query('history') history?: string,
    @Query('page') page?: string,
    @Query('archive') archive?: string,
    @Query('search') search?: string,
    @Query('photo') photo?: string,
    @Query('start') start?: string,
    @Query('end') end?: string,
    @Query('account') account?: string,
    @Query('reconcile') reconcile?: string,
    @Query('dashboard') dashboard?: string,
  ) {
    if (reconcile !== undefined) {
      if (
        !z.iso.date().safeParse(reconcile).success ||
        reconcile < '1900-01-01' ||
        reconcile >= '2200-01-01'
      )
        throw new BadRequestException('Check review day');
      return this.db.$transaction(
        async (tx) => {
          const scope = await hotelScope(tx, p, actor);
          if (!scope.access.finance) throw new ForbiddenException();
          const state = await financeOverview(scope, reconcile);
          return {
            finance: {
              days: state.days.map(({ day, signed, clear, outlets }) => ({
                day,
                signed,
                clear,
                outlets: outlets.map(({ name, pending, unmatched, issues, variance }) => ({
                  name,
                  pending,
                  unmatched,
                  issues,
                  variance,
                })),
              })),
              checks: state.checks,
              ready: state.ready,
              driftCount: state.drift.length,
              exceptionCount: state.exceptions.length,
              statement: state.statement.map(({ account, category, verified, mapping }) => ({
                account,
                category,
                verified,
                mapped: !!mapping,
              })),
            },
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 15000 },
      );
    }
    if (history)
      return inventoryHistory(
        this.db,
        p,
        actor,
        rights(actor, p, (await policy(this.db, p)).settings).stock,
        history,
        page || '0',
        search || '',
        start || end ? { start: start || '', end: end || '', account } : undefined,
      );
    if (archive) return inventoryArchive(this.db, p, actor, archive, search);
    if (photo)
      return evidencePhoto(
        this.db,
        p,
        actor,
        rights(actor, p, (await policy(this.db, p)).settings).stock,
        z.string().uuid().parse(photo),
      );
    return storeRead(
      this.db,
      p,
      actor,
      rights(actor, p, (await policy(this.db, p)).settings).stock,
      start || end ? { start: start ?? '', end: end ?? '' } : undefined,
      dashboard === '1',
    );
  }
  @Post(':property/stores')
  async storeAction(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(storeCommand)) b: z.infer<typeof storeCommand>,
  ) {
    return storeWrite(
      this.db,
      p,
      actor,
      rights(actor, p, (await policy(this.db, p)).settings).stock,
      b,
    );
  }
  @Get(':property')
  @Header('Cache-Control', 'no-store')
  async data(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Headers('x-sku-studio') studio?: string,
  ) {
    const { settings, revision } = await policy(this.db, p);
    const access = rights(actor, p, settings);
    if (!access.read)
      throw new ForbiddenException('Hotel SKU registration or reporting access required.');
    const blind = access.stock && !access.admin && (await counterOnly(this.db, p, actor.id));
    const [products, records, people, events, outlets, property, categories] = await Promise.all([
      this.db.menuItem.findMany({
        where: { propertyId: p },
        select: {
          id: true,
          sku: true,
          createdAt: true,
          categoryId: true,
          revision: true,
          basePriceMinor: true,
          costPriceMinor: true,
          catalogManaged: true,
          catalogOutletId: true,
          catalogAssignmentMode: true,
          catalogOutletIds: true,
          baseNameI18n: true,
          sourceData: true,
          packageSize: true,
          imageUrl: true,
          imageAlt: true,
          imageSourceUrl: true,
          imageFit: true,
          allergenTags: true,
          dietaryTags: true,
          translations: access.admin
            ? {
                orderBy: { version: 'desc' },
                select: {
                  language: true,
                  name: true,
                  description: true,
                  version: true,
                  status: true,
                  allergenDisclosure: true,
                },
              }
            : false,
          modifierGroups: access.admin ? { include: { options: true } } : false,
          galleryPhotos: true,
          brand: true,
          alcoholic: true,
          kitchenStation: true,
          baseDescI18n: true,
          reviewRequired: true,
          reviewNote: true,
          isActive: true,
          stockUnit: true,
          stockTracked: true,
          stockBalances: {
            select: { locationKey: true, onHand: true, reserved: true, revision: true },
          },
          outletMenuItems: {
            select: {
              id: true,
              outletId: true,
              priceMinor: true,
              revision: true,
              priceSource: true,
              priceOverrideMinor: true,
              currency: true,
              isAvailable: true,
              stockMode: true,
              supplyLocation: true,
              kitchenStation: true,
              availabilityWindows: true,
              featured: true,
              sortOrder: true,
            },
          },
        },
        orderBy: { sku: 'asc' },
      }),
      links(this.db, p),
      access.admin
        ? this.db.user.findMany({
            where: { roleAssignments: { some: { propertyId: p } }, status: 'active' },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          })
        : [],
      access.manager || !access.register
        ? this.db
            .$queryRaw`select e.id,e.action,e.created,e.details,u.name from sku_events e left join users u on u.id=e.actor where e.property_id=${p} order by e.created desc limit 1000`
        : [],
      this.db.outlet.findMany({
        where: { propertyId: p, status: 'active' },
        select: { id: true, nameI18n: true },
      }),
      this.db.property.findUniqueOrThrow({
        where: { id: p },
        select: {
          name: true,
          timeZone: true,
          branding: true,
          baseCurrency: true,
          allergensEnabled: true,
          allergenTags: true,
        },
      }),
      this.db.menuCategory.findMany({
        where: { propertyId: p, isActive: true },
        select: { id: true, nameI18n: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);
    const scope = scopedOutlets(actor, p);
    const capacity = new Map<string, number>();
    if (access.admin && !blind) {
      const stock = await this.db.$queryRaw<
        { binding: string; units: number }[]
      >`select binding,min(case when needed>0 then floor(free/needed) else 0 end)::float8 units from outlets o cross join lateral store_supply28(${p},o.id) where o."propertyId"=${p} and o.status='active' group by binding`;
      for (const r of stock) capacity.set(r.binding, r.units);
    }
    const allowed = new Set(
      products
        .filter(
          (i) =>
            !scope ||
            i.outletMenuItems.some(
              (o) => scope.has(o.outletId) && productAssignedToOutlet(i, o.outletId),
            ),
        )
        .map((i) => i.id),
    );
    const services = products.filter((i) => productCatalogueGroup(i) === 'services');
    return {
      property: property.name,
      timeZone: property.timeZone,
      ...(access.admin
        ? {
            studio: {
              logoUrl: (property.branding as { logoUrl?: string } | null)?.logoUrl,
              inactive: await this.db.outlet.findMany({
                where: { propertyId: p, status: { not: 'active' } },
                select: { id: true, nameI18n: true },
              }),
              ...(studio === '1'
                ? {
                    operations: await operations(this.db, p),
                    lots: await this.db
                      .$queryRaw`select l.id,b."menuItemId" item,b."locationKey" source,l.lot,l.remaining,l.expires::text expires,l.unit_cost cost,l.receipt from sku_lots l join stock_balances b on b.id=l.balance_id where l.property_id=${p} and l.remaining>0 order by l.expires,l.created`,
                    sales: await this.db
                      .$queryRaw`select m."menuItemId" as item,m."outletId" as outlet, m.currency,sum(i.quantity)::int units,sum(i."linePriceMinor")::text revenue,case when count(c.line_id)=count(*) then sum(c.unit_cost::bigint*i.quantity)::text end cost from order_items i left join sku_sale_cost c on c.line_id=i.id join active_orders o on o.id=i."orderId" join outlet_menu_items m on m.id=i."outletMenuItemId" where o."propertyId"=${p} and o."placedAt">=now()-interval '30 days' and o.status in ('completed','delivered','closed') and not o."isSynthetic" and i.status not in ('voided','cancelled') group by 1,2,3`,
                  }
                : {}),
              languages: LanguageTagSchema.options,
              dietary: DietaryTagSchema.options,
              allergens: property.allergensEnabled ? property.allergenTags : [],
              photography: await readPresets(this.db, p),
            },
          }
        : {}),
      currency: property.baseCurrency,
      categories: categories.map((c) => ({ id: c.id, name: (c.nameI18n as { en: string }).en })),
      access,
      settings: { ...settings, grants: access.admin ? settings.grants : {} },
      revision,
      people,
      outlets: outlets
        .filter((o) => !scope || scope.has(o.id))
        .map((o) => ({ id: o.id, name: (o.nameI18n as { en: string }).en })),
      events: scope ? [] : events,
      links: records.filter(
        (l) =>
          allowed.has(l.item_id) && (!l.details.alternative || allowed.has(l.details.alternative)),
      ),
      products: products
        .filter((i) => allowed.has(i.id))
        .filter((i) => skuProduct(i) || (access.admin && studio === '1' && services.includes(i)))
        .map((i) => ({
          id: i.id,
          sku: i.sku,
          name: (i.baseNameI18n as { en: string }).en || i.sku,
          group: productCatalogueGroup(i),
          categoryId: i.categoryId,
          ...(access.admin
            ? {
                revision: i.revision,
                createdAt: i.createdAt,
                description: (i.baseDescI18n as { en?: string } | null)?.en ?? '',
                brand: i.brand,
                alcoholic: i.alcoholic,
                kitchenStation: i.kitchenStation,
                reviewRequired: i.reviewRequired,
                reviewNote: i.reviewNote,
                photos: gallery(i),
                imageFit: i.imageFit,
                allergenTags: i.allergenTags,
                dietaryTags: i.dietaryTags,
                translations: i.translations,
                modifierGroups: i.modifierGroups,
                basePriceMinor: i.basePriceMinor,
                costPriceMinor: i.costPriceMinor,
              }
            : {}),
          size: i.packageSize,
          image: i.imageUrl,
          active: i.isActive,
          stockUnit: i.stockUnit,
          tracked: i.stockTracked,
          balances:
            access.stock && !blind
              ? i.stockBalances.filter((b) => !scope || scope.has(b.locationKey))
              : [],
          offers: i.outletMenuItems
            .filter((o) => !scope || scope.has(o.outletId))
            .map((o) => ({
              outletId: o.outletId,
              currency: o.currency,
              stockMode: o.stockMode,
              ...(capacity.has(o.id) ? { capacity: capacity.get(o.id) } : {}),
              supplyLocation:
                !scope || (o.supplyLocation && scope.has(o.supplyLocation))
                  ? o.supplyLocation
                  : null,
              routed: !!o.supplyLocation,
              isAvailable: o.isAvailable,
              priceMinor: String(o.priceMinor),
              assigned: productAssignedToOutlet(i, o.outletId),
              ...(access.admin
                ? {
                    revision: o.revision,
                    kitchenStation: o.kitchenStation,
                    availabilityWindows: o.availabilityWindows,
                    featured: o.featured,
                    sortOrder: o.sortOrder,
                    priceMode:
                      o.currency === property.baseCurrency ? productPriceMode(i, o) : 'custom',
                  }
                : {}),
            })),
        })),
    };
  }
  @Put(':property')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async saveCatalogue(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(write)) input: z.infer<typeof write>,
  ) {
    if (!rights(actor, p, { grants: {} }).admin)
      throw new ForbiddenException('Product administration required.');
    if (input.action === 'operation')
      return skuOperation(this.db, this.workspace, p, actor, input.request);
    if (input.action === 'create') {
      if (input.product.catalogManaged && input.product.basePriceMinor === undefined)
        throw new BadRequestException('Choose a default selling price.');
      if (
        input.product.catalogOutletId &&
        !(await this.db.outlet.findFirst({
          where: { id: input.product.catalogOutletId, propertyId: p, status: 'active' },
        }))
      )
        throw new BadRequestException('Choose an active outlet.');
      if (
        input.product.allergenTags.length &&
        !(
          await this.db.property.findUnique({
            where: { id: p },
            select: { allergensEnabled: true },
          })
        )?.allergensEnabled
      )
        throw new BadRequestException('Allergens are disabled.');

      const data = CreateMenuItemSchema.parse({
        ...input.product,
        propertyId: p,
      });
      const key = retailCode(data.sku);
      if (data.sku.toUpperCase().startsWith('PERF-'))
        throw new BadRequestException('Choose a different SKU prefix.');
      const [existing, codes] = await Promise.all([
        this.db.menuItem.findMany({ where: { propertyId: p }, select: { sku: true } }),
        links(this.db, p),
      ]);
      if (
        existing.some(
          (i) =>
            i.sku.toUpperCase() === data.sku.toUpperCase() || (key && retailCode(i.sku) === key),
        )
      )
        throw new ConflictException('This SKU already exists. Open the existing product.');
      if (
        codes.some(
          (l) => l.code.toUpperCase() === data.sku.toUpperCase() || (key && l.normalized === key),
        )
      )
        throw new ConflictException('This code is already a barcode. Choose a separate SKU.');
      try {
        const item = await this.items.create(data, actor.id);
        return { id: item.id };
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002')
          throw new ConflictException('SKU already exists.');
        throw e;
      }
    }
    if (input.action === 'workspace') {
      const result = ProductWorkspaceUpdateSchema.safeParse({
        propertyId: p,
        products: input.products,
      });
      if (!result.success) throw new BadRequestException('Check duplicate entries and batch size.');
      const products = await this.db.menuItem.findMany({
        where: { propertyId: p, id: { in: input.products.map((o) => o.menuItemId) } },
        select: { sku: true, sourceData: true },
      });
      if (
        products.length !== input.products.length ||
        !products.every((i) => skuProduct(i) || productCatalogueGroup(i) === 'services')
      )
        throw new ForbiddenException('Product unavailable.');
      const { updatedProducts } = await this.workspace.update(result.data, actor);
      return { updatedProducts };
    }
    if (input.action !== 'prices') {
      const { menuItemId: id, expectedRevision } = input;
      const item = await this.db.menuItem.findFirst({ where: { id, propertyId: p } });
      if (!item || (!skuProduct(item) && productCatalogueGroup(item) !== 'services'))
        throw new ForbiddenException('Product unavailable.');
      if (item.revision !== expectedRevision)
        throw new ConflictException('Product changed. Reload the catalogue.');
      if (input.action === 'history')
        return {
          events: await this.workspace.history(id, actor),
          balances: await this.catalog.stock(id),
        };
      if (input.action === 'balance') return this.catalog.adjust(id, input.entry, actor.id);
      if (input.action === 'arrange')
        return this.catalog.updateGallery(
          id,
          { expectedRevision, photos: input.photos, imageFit: input.imageFit },
          actor.id,
        );
      if (
        input.action === 'modifier' ||
        input.action === 'reviseModifier' ||
        input.action === 'translation'
      ) {
        return this.db.$transaction(
          async (tx) => {
            const hotel = await tx.property.findUniqueOrThrow({
              where: { id: p },
              select: { allergenTags: true, allergensEnabled: true },
            });
            const updated = await tx.menuItem.updateMany({
              where: { id, propertyId: p, revision: expectedRevision },
              data: { revision: { increment: 1 } },
            });
            if (!updated.count)
              throw new ConflictException('Product changed. Reload the catalogue.');
            let summary;
            if (input.action === 'modifier' || input.action === 'reviseModifier') {
              const { options: choices, ...group } = input.group;
              if (
                choices.length > 100 ||
                group.min > choices.length ||
                (group.max ?? 0) > choices.length ||
                (group.type === 'single' && (group.min > 1 || (group.max ?? 1) !== 1)) ||
                choices.some(
                  (v) =>
                    Math.abs(v.priceDeltaMinor) > 2147483647 ||
                    v.allergenTags.some(
                      (t) => !hotel.allergensEnabled || !hotel.allergenTags.includes(t),
                    ),
                )
              )
                throw new BadRequestException(
                  'Check the number of choices, prices and permitted allergens.',
                );
              const prior =
                input.action === 'reviseModifier'
                  ? await tx.modifierGroup.findFirst({
                      where: { menuItemId: id, id: input.groupId },
                      include: { options: true },
                    })
                  : null;
              if (input.action === 'reviseModifier' && !prior)
                throw new NotFoundException('Group unavailable');
              if (prior && input.action === 'reviseModifier') {
                const keys = input.optionIds.filter((k) => k !== null);
                if (
                  input.optionIds.length !== choices.length ||
                  new Set(keys).size !== keys.length ||
                  keys.some((k) => !prior.options.some((o) => o.id === k))
                )
                  throw new ConflictException('Refresh the modifier group');
                await tx.modifierOption.deleteMany({
                  where: { modifierGroupId: prior.id, id: { notIn: keys } },
                });
                for (const [index, option] of choices.entries()) {
                  const key = input.optionIds[index],
                    old = prior.options.find((o) => o.id === key);
                  if (old)
                    await tx.modifierOption.update({
                      where: { id: old.id },
                      data: {
                        ...option,
                        nameI18n: {
                          ...(old.nameI18n as Record<string, string>),
                          ...option.nameI18n,
                        },
                      },
                    });
                  else
                    await tx.modifierOption.create({
                      data: { ...option, modifierGroupId: prior.id },
                    });
                }
              }
              const saved = prior
                ? await tx.modifierGroup.update({
                    where: { id: prior.id },
                    data: {
                      ...group,
                      nameI18n: {
                        ...(prior.nameI18n as Record<string, string>),
                        ...group.nameI18n,
                      },
                    },
                  })
                : await tx.modifierGroup.create({
                    data: { ...group, menuItemId: id, options: { create: choices } },
                  });
              summary = {
                groupId: saved.id,
                choices: choices.length,
                previous: prior,
                options: choices,
              };
            } else {
              const entry = input.entry;
              const latest = await tx.menuItemTranslation.findFirst({
                where: { menuItemId: id, language: entry.language },
                orderBy: { version: 'desc' },
              });
              if ((latest?.version ?? 0) !== input.version)
                throw new ConflictException('A newer translation exists. Reload the catalogue.');
              if (!hotel.allergensEnabled && entry.allergenDisclosure)
                throw new BadRequestException('Allergens are disabled.');
              const approved = entry.status === 'approved';
              await tx.menuItemTranslation.create({
                data: {
                  ...entry,
                  menuItemId: id,
                  version: input.version + 1,
                  reviewedBy: approved ? actor.id : undefined,
                  reviewedAt: approved ? new Date() : undefined,
                },
              });
              summary = {
                version: input.version + 1,
                language: entry.language,
                status: entry.status,
              };
            }
            await tx.auditLog.create({
              data: {
                propertyId: p,
                actorId: actor.id,
                actorType: 'staff',
                targetType: 'menu_item',
                targetId: id,
                action: 'catalog.' + input.action + '.created',
                before: { revision: expectedRevision },
                after: { ...summary, revision: expectedRevision + 1 },
              },
            });
            return { id };
          },
          { isolationLevel: 'Serializable' },
        );
      }
      if (input.action === 'photo') {
        const { data, replaceUrl } = input;
        return this.catalog.uploadImage(
          id,
          { expectedRevision, data, replaceUrl, append: !replaceUrl, sourceUrl: input.sourceUrl },
          actor.id,
        );
      }
      if (input.action === 'gallery') {
        const current = gallery(item);
        const selected = current.find((photo) => photo.url === input.url);
        if (!selected) throw new ConflictException('Photo changed. Reload the catalogue.');
        const photos = current.filter((photo) => photo !== selected);
        if (input.operation === 'cover') photos.unshift(selected);
        return this.catalog.updateGallery(
          id,
          {
            expectedRevision,
            imageFit:
              item.imageFit === 'contain' || item.imageFit === 'cover' ? item.imageFit : null,
            photos,
          },
          actor.id,
        );
      }
      // Drafts can lack a price. Metadata edits must never run a price or assignment sync.
      return this.db.$transaction(
        async (tx) => {
          const data: Prisma.MenuItemUncheckedUpdateManyInput = { revision: { increment: 1 } };
          if (input.action === 'edit') {
            const { name, description, ...fields } = input.changes;
            if (
              fields.categoryId &&
              !(await tx.menuCategory.findFirst({
                where: { id: fields.categoryId, propertyId: p, isActive: true },
              }))
            )
              throw new BadRequestException('Select an active category at this hotel.');
            if (fields.sku && fields.sku !== item.sku) {
              const sku = fields.sku.toUpperCase(),
                key = retailCode(sku);
              if (
                sku.startsWith('PERF-') ||
                productCatalogueGroup({ ...item, sku: fields.sku }) !== productCatalogueGroup(item)
              )
                throw new BadRequestException('Choose a SKU that preserves menu membership.');
              const products = await tx.menuItem.findMany({
                where: { propertyId: p, id: { not: id } },
                select: { sku: true },
              });
              if (
                products.some(
                  (o) => o.sku.toUpperCase() === sku || (key && retailCode(o.sku) === key),
                ) ||
                (await links(tx, p)).some(
                  (o) => o.code.toUpperCase() === sku || (key && o.normalized === key),
                )
              )
                throw new ConflictException('This SKU or barcode is in use.');
            }
            if (fields.reviewRequired && item.isActive)
              throw new BadRequestException('Hide the product before flagging it for review.');
            if (fields.allergenTags) {
              const h = await tx.property.findUniqueOrThrow({
                where: { id: p },
                select: { allergensEnabled: true, allergenTags: true },
              });
              if (
                !h.allergensEnabled ||
                fields.allergenTags.some((t) => !h.allergenTags.includes(t))
              )
                throw new BadRequestException('Check permitted allergens.');
            }
            if (
              fields.stockTracked === false &&
              (await tx.stockReservation.count({
                where: { propertyId: p, status: 'reserved', balance: { menuItemId: id } },
              }))
            )
              throw new ConflictException('Resolve open reservations before disabling tracking.');
            if (fields.stockTracked === true)
              await tx.stockBalance.upsert({
                where: { menuItemId_locationKey: { menuItemId: id, locationKey: 'shared' } },
                create: { propertyId: p, menuItemId: id },
                update: {},
              });
            Object.assign(data, fields);
            if (name !== undefined)
              data.baseNameI18n = { ...(item.baseNameI18n as Prisma.JsonObject), en: name };
            if (description !== undefined)
              data.baseDescI18n = { ...(item.baseDescI18n as Prisma.JsonObject), en: description };
          } else {
            if (input.active === item.isActive)
              throw new ConflictException(
                'Product visibility already changed. Reload the catalogue.',
              );
            if (input.active && item.reviewRequired)
              throw new BadRequestException(
                'Complete the product review in Product Studio before publishing.',
              );
            const bindings = await tx.outletMenuItem.findMany({
              where: { menuItemId: id },
              include: { outlet: { select: { status: true } } },
            });
            const revisions = new Map(input.outlets.map((o) => [o.outletId, o.expectedRevision]));
            if (
              bindings.length !== revisions.size ||
              bindings.some((o) => revisions.get(o.outletId) !== o.revision)
            )
              throw new ConflictException('Outlet prices changed. Reload the catalogue.');
            if (input.initial) {
              if (!input.active || bindings.length || !item.catalogManaged)
                throw new BadRequestException(
                  'Initial pricing requires a draft without outlet listings.',
                );
              const { outletIds, priceMinor } = input.initial;
              if (
                (await tx.outlet.count({
                  where: { id: { in: outletIds }, propertyId: p, status: 'active' },
                })) !== outletIds.length
              )
                throw new BadRequestException('Select active outlets at this hotel.');
              data.catalogAssignmentMode = 'selected';
              data.catalogOutletIds = outletIds;
              data.basePriceMinor = priceMinor;
            } else if (
              input.active &&
              !bindings.some(
                (o) => o.outlet.status === 'active' && productAssignedToOutlet(item, o.outletId),
              )
            )
              throw new BadRequestException('Assign an active outlet in Product Studio first.');
            data.isActive = input.active;
          }
          const changed = await tx.menuItem.updateMany({
            where: { id, propertyId: p, revision: expectedRevision },
            data,
          });
          if (!changed.count) throw new ConflictException('Product changed. Reload the catalogue.');
          if (input.action === 'visibility' && input.initial)
            await syncProductOutlets(tx, await tx.menuItem.findUniqueOrThrow({ where: { id } }), {
              createMissing: true,
            });
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorId: actor.id,
              actorType: 'staff',
              targetType: 'menu_item',
              targetId: id,
              action:
                input.action === 'edit'
                  ? 'catalog.product.updated'
                  : input.active
                    ? 'catalog.product.published'
                    : 'catalog.product.hidden',
              before: {
                revision: expectedRevision,
                isActive: item.isActive,
                ...(input.action === 'edit'
                  ? {
                      details: {
                        name: (item.baseNameI18n as Record<string, string>).en ?? item.sku,
                        description: (item.baseDescI18n as Record<string, string> | null)?.en ?? '',
                        categoryId: item.categoryId,
                        brand: item.brand,
                        packageSize: item.packageSize,
                        alcoholic: item.alcoholic,
                        kitchenStation: item.kitchenStation,
                        dietaryTags: item.dietaryTags,
                      },
                    }
                  : {}),
              },
              after: {
                revision: expectedRevision + 1,
                changedFields: Object.keys(data),
                ...(input.action === 'edit' ? { changes: input.changes } : {}),
                ...(input.action === 'visibility'
                  ? { isActive: input.active, initial: input.initial ?? null }
                  : {}),
              },
            },
          });
          return { id, revision: expectedRevision + 1 };
        },
        { isolationLevel: 'Serializable' },
      );
    }
    const costs = new Map<string, number | null>();
    const parsed = ProductWorkspaceUpdateSchema.safeParse({
      propertyId: p,
      products: input.products.map(({ costPriceMinor, ...product }) => {
        if (costPriceMinor !== undefined) costs.set(product.menuItemId, costPriceMinor);
        return product;
      }),
    });
    if (!parsed.success)
      throw new BadRequestException('Review product prices, outlet selections and batch size.');
    const products = await this.db.menuItem.findMany({
      where: { propertyId: p, id: { in: input.products.map((row) => row.menuItemId) } },
      select: { sku: true, sourceData: true },
    });
    if (
      products.length !== input.products.length ||
      !products.every((i) => skuProduct(i) || productCatalogueGroup(i) === 'services')
    )
      throw new ForbiddenException('Product unavailable.');
    const { updatedProducts } = await this.workspace.update(parsed.data, actor, costs);
    return { updatedProducts };
  }
  @Post(':property')
  async change(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(body)) b: z.infer<typeof body>,
    @Headers('x-step-up-token') proof?: string,
    @Headers('user-agent') ua = '',
  ) {
    return this.db.$transaction(
      async (tx) => {
        const audit = async (action: string, v: unknown) => {
          const data = JSON.stringify({ data: v, device: ua.slice(0, 120) });
          await tx.$executeRaw`insert into sku_events (id,property_id,actor,action,details) values (${randomUUID()},${p},${actor.id},${action},${data}::jsonb)`;
        };
        if (!actor.roles.some((r) => r.propertyId === p)) throw new ForbiddenException();
        if (b.action === 'scan') {
          if (
            !(await tx.outlet.findFirst({
              where: { ...assistedOutletScope(actor), propertyId: p, id: b.outlet },
            }))
          )
            throw new ForbiddenException();
          if (!retailCode(b.code)) throw new BadRequestException('Invalid code');
          await audit(b.result, b);
          return { ok: true };
        }

        await tx.$executeRaw`INSERT INTO sku_options(property_id) VALUES (${p}) ON CONFLICT DO NOTHING`;
        await tx.$queryRaw`SELECT property_id FROM sku_options WHERE property_id=${p} FOR UPDATE`;
        const { settings, revision } = await policy(tx, p);
        const a = rights(actor, p, settings);
        if (b.action === 'settings') {
          if (!a.admin) throw new ForbiddenException();
          if (!this.auth.verifyStepUp(proof, actor.id))
            throw new ForbiddenException({
              error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity.' },
            });
          if (revision !== b.revision) throw new ConflictException('Reload the latest settings.');
          const users = Object.keys(b.settings.grants);
          if (
            users.length !==
            (await tx.user.count({
              where: {
                id: { in: users },
                roleAssignments: { some: { propertyId: p } },
                status: 'active',
              },
            }))
          )
            throw new BadRequestException('Choose active staff in this property.');
          await tx.$executeRaw`update sku_options set settings=settings || ${JSON.stringify(b.settings)}::jsonb,revision=revision+1 where property_id=${p}`;
          await audit('settings', { before: settings, after: b.settings });
          return { ok: true };
        }
        if (!a.register) throw new ForbiddenException();
        const scope = scopedOutlets(actor, p);
        const permitted = scope
          ? new Set(
              (
                await tx.menuItem.findMany({
                  where: { propertyId: p },
                  select: {
                    id: true,
                    catalogManaged: true,
                    catalogOutletId: true,
                    catalogAssignmentMode: true,
                    catalogOutletIds: true,
                    outletMenuItems: { select: { outletId: true } },
                  },
                })
              )
                .filter((i) =>
                  i.outletMenuItems.some(
                    (o) => scope.has(o.outletId) && productAssignedToOutlet(i, o.outletId),
                  ),
                )
                .map((i) => i.id),
            )
          : null;
        if (b.action === 'stock') {
          if (!a.admin && (await counterOnly(tx, p, actor.id))) throw new ForbiddenException();
          if (
            scope &&
            (!permitted?.has(b.item) ||
              !scope.has(b.operation.source) ||
              (b.operation.destination && !scope.has(b.operation.destination)))
          )
            throw new ForbiddenException('Stock outside assigned outlets');
          if (
            !a.stock ||
            !(await tx.menuItem.findFirst({
              where: { id: b.item, propertyId: p, stockTracked: true },
            }))
          )
            throw new ForbiddenException('Only previously stock-tracked items can be adjusted.');
          // A property inventory grant delegates this movement only. Never extend the session.
          const movement = await applyMovement(tx, b.item, actor, b.operation, p);
          return { ok: true, id: movement.id };
        }
        const existing = await links(tx, p);
        const catalog = await tx.menuItem.findMany({
          where: { propertyId: p },
          select: { id: true, sku: true, sourceData: true },
        });
        function validate(d: z.infer<typeof link>) {
          const k = retailCode(d.code);
          if (!k) throw new BadRequestException('Check the barcode format and retail check digit.');
          if (
            catalog.some(
              (i) => retailCode(i.sku) === k || i.sku.toUpperCase() === d.code.toUpperCase(),
            )
          )
            throw new ConflictException('Internal SKU already in use.');
          if (d.item === d.alternative || (d.alternative && d.units !== 1))
            throw new BadRequestException('Choose a distinct selling unit on a single pack.');
          for (const id of [d.item, d.alternative].filter(Boolean)) {
            const item = catalog.find((i) => i.id === id);
            if (
              !item ||
              (permitted && !permitted.has(item.id)) ||
              productCatalogueGroup(item) === 'services' ||
              item.sku.startsWith('PERF-')
            )
              throw new ForbiddenException('Product outside this catalogue.');
          }
          return k;
        }
        if (b.action === 'register') {
          const results = [];
          for (const d of b.entries) {
            const k = validate(d);
            const live = existing.find((l) => l.normalized === k && l.state === 'active');
            const prior = existing.find(
              (l) => l.normalized === k && l.item_id === d.item && l.state !== 'retired',
            );
            if (prior) {
              if (
                prior.details.units !== d.units ||
                prior.details.alternative !== d.alternative ||
                prior.details.stockOnly !== d.stockOnly
              )
                throw new ConflictException(
                  'Different packaging already linked. Review the assignment.',
                );
              results.push({ id: prior.id, state: prior.state });
              continue;
            }
            if (d.replacement && (!d.reason || live?.id !== d.replacement))
              throw new ConflictException('Review the current barcode and enter a reason.');
            const state = !a.manager || settings.approval || live ? 'pending' : 'active';
            const id = randomUUID();
            await tx.$executeRaw`INSERT INTO sku_links (id,property_id,item_id,code,normalized,details,state,actor) VALUES (${id},${p},${d.item},${d.code},${k},${JSON.stringify(d)}::jsonb,${state},${actor.id})`;
            existing.push({
              id,
              actor: actor.id,
              item_id: d.item,
              code: d.code,
              normalized: k,
              details: d,
              state,
            });
            await audit(live ? 'conflict' : state, { ...d, id });
            results.push({ id, state, conflict: !!live });
          }
          return { results };
        }
        const row = existing.find((l) => l.id === b.id);
        if (!row) throw new ConflictException('Assignment changed. Refresh.');
        if (permitted && !permitted.has(row.item_id)) throw new ForbiddenException();
        if (b.action === 'verify') {
          if (row.state !== 'active') throw new ConflictException();
        } else {
          if (!a.manager) throw new ForbiddenException();
          const next = { approve: 'active', decline: 'declined', retire: 'retired' }[b.action];
          if ((b.action === 'retire') !== (row.state === 'active'))
            throw new ConflictException('Invalid transition.');
          if (b.action === 'approve') {
            if (row.actor === actor.id)
              throw new ForbiddenException('Another manager must approve this submission.');
            validate(row.details);
            const old = existing.find(
              (l) => l.normalized === row.normalized && l.state === 'active',
            );
            if (old) {
              if (!a.admin || row.details.replacement !== old.id || !row.details.reason)
                throw new ConflictException(
                  'Retire or explicitly request replacement of the current link before approval.',
                );
              await tx.$executeRaw`UPDATE sku_links SET state='retired' WHERE property_id=${p} AND id=${old.id}`;
              await audit('replaced', { old, reason: b.reason });
            } else if (row.details.replacement)
              throw new ConflictException(
                'Original mapping has changed. Decline and submit again.',
              );
          }
          await tx.$executeRaw`update sku_links set state=${next} where property_id=${p} and id=${row.id}`;
        }
        await audit(b.action, { ...b, previous: row });
        return { ok: true };
      },
      { timeout: 15000 },
    );
  }
}
