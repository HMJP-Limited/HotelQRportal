import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import {
  GuestCardSchema,
  SaveGuestCardSchema,
  PreviewNotificationTemplateSchema,
  NotificationRetrySchema,
  ReportScheduleSchema,
  ReportScheduleUpdateSchema,
  UpdateOutletSchema,
  UpdateRoomSchema,
  UpdateTableSchema,
  CreatePromotionSchema,
  UpdatePromotionSchema,
  UpdateMenuCategorySchema,
  CreateMenuItemTranslationSchema,
  CreateMenuRecommendationSchema,
  CreateModifierGroupSchema,
} from '@hotelqr/contracts';
import { posMenuSchema } from '../order/pos-menu.js';
import type { RegisterRead, RegisterWrite, ToolContext } from './tools.js';

const owner = ['group_admin'];
const empty = z.object({}).strict(),
  id = z.uuid();
const admin = (c: ToolContext) => 'admin/properties/' + c.property;
const destination = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('table'), id, changes: UpdateTableSchema }),
  z.object({ kind: z.literal('room'), id, changes: UpdateRoomSchema }),
  z.object({ kind: z.literal('outlet'), id, changes: UpdateOutletSchema }),
]);
async function destinationPreview(c: ToolContext, i: z.output<typeof destination>) {
  const propertyId = c.property;
  const qr = { qrTokens: { where: { status: 'active' }, select: { id: true }, take: 1 } };
  if (!Object.keys(i.changes).length) throw new BadRequestException('Provide changes.');
  const { qrTokens, ...current } =
    i.kind === 'table'
      ? await c.db.table.findFirstOrThrow({
          where: { id: i.id, outlet: { propertyId } },
          select: {
            label: true,
            section: true,
            seats: true,
            directions: true,
            mapUrl: true,
            ...qr,
          },
        })
      : i.kind === 'room'
        ? await c.db.room.findFirstOrThrow({
            where: { id: i.id, propertyId },
            select: {
              number: true,
              floor: true,
              wing: true,
              section: true,
              directions: true,
              mapUrl: true,
              ...qr,
            },
          })
        : await c.db.outlet.findFirstOrThrow({
            where: { id: i.id, propertyId },
            select: {
              nameI18n: true,
              type: true,
              daypartConfig: true,
              leadTimeMinutes: true,
              minOrderAmount: true,
              maxOrderAmount: true,
              ...qr,
            },
          });
  const openChecks =
    i.kind === 'room'
      ? undefined
      : await c.db.diningCheck.count({
          where: {
            closedAt: null,
            outlet: { propertyId },
            ...(i.kind === 'outlet' ? { outletId: i.id } : { tableId: i.id }),
          },
        });
  return { ...i, current, openChecks, hasActiveQR: qrTokens.length > 0 };
}

export function registerConfiguration(read: RegisterRead, write: RegisterWrite) {
  read(
    'list_report_schedules',
    'reports',
    owner,
    'Review schedules, next runs, recipient eligibility and delivery channels. Addresses are withheld.',
    empty,
    async (c) => {
      const propertyId = c.property;
      const [schedules, recipients] = await Promise.all([
        c.db.reportSchedule.findMany({
          where: { propertyId },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            id: true,
            title: true,
            pack: true,
            recipientIds: true,
            channels: true,
            status: true,
            timeZone: true,
            frequency: true,
            localTime: true,
            outletIds: true,
            nextRunAt: true,
            lastRunAt: true,
            revision: true,
          },
        }),
        c.db.reportRecipient.findMany({
          where: { propertyId, revokedAt: null },
          select: {
            id: true,
            user: { select: { name: true } },
            emailVerifiedAt: true,
            emailEnabled: true,
            inAppEnabled: true,
            suppressedReason: true,
            revision: true,
          },
          take: 200,
        }),
      ]);
      return {
        schedules,
        recipients: recipients.map(({ suppressedReason, ...r }) => ({
          ...r,
          suppressed: Boolean(suppressedReason),
        })),
      };
    },
    true,
  );
  write(
    'prepare_report_schedule',
    'reports',
    owner,
    'Preview a report schedule, edit or pause. Review all recipients, time zone and next runs before approval.',
    z.discriminatedUnion('action', [
      z.object({
        action: z.literal('create'),
        schedule: ReportScheduleSchema.omit({ propertyId: true }),
      }),
      z.object({ action: z.literal('edit'), id, schedule: ReportScheduleUpdateSchema }),
      z.object({ action: z.literal('pause'), id, revision: z.int().nonnegative() }),
    ]),
    async (c, i) => {
      const propertyId = c.property;
      const current =
        'id' in i
          ? await c.db.reportSchedule.findFirstOrThrow({
              where: { id: i.id, propertyId },
              select: { title: true, revision: true, status: true, recipientIds: true },
            })
          : null;
      if (
        current &&
        current.revision !==
          (i.action === 'pause'
            ? i.revision
            : 'revision' in i.schedule
              ? i.schedule.revision
              : undefined)
      )
        throw new ConflictException('Refresh the schedule.');
      if (i.action === 'pause')
        return {
          method: 'POST',
          path: 'reports/schedules/' + i.id + '/pause',
          body: { revision: i.revision },
          preview: { current, ...i },
        };
      const { revision, ...data } = { revision: undefined as number | undefined, ...i.schedule };
      const body = { ...data, propertyId };
      const recipients = await c.db.reportRecipient.findMany({
        where: { propertyId, revokedAt: null, id: { in: data.recipientIds } },
        select: {
          id: true,
          user: { select: { name: true } },
          revision: true,
          emailVerifiedAt: true,
          emailEnabled: true,
          inAppEnabled: true,
          suppressedReason: true,
        },
        orderBy: { id: 'asc' },
      });
      if (
        recipients.length !== data.recipientIds.length ||
        (data.status === 'active' &&
          (!recipients.length ||
            recipients.some(
              (r) =>
                (data.channels.includes('email') &&
                  (!r.emailEnabled || !r.emailVerifiedAt || r.suppressedReason)) ||
                (data.channels.includes('in_app') && !r.inAppEnabled),
            )))
      )
        throw new ConflictException('Check recipient eligibility.');
      const sample = await c.native('reports/schedules/preview', 'POST', body);
      return {
        method: i.action === 'create' ? 'POST' : 'PUT',
        path: 'reports/schedules' + (i.action === 'edit' ? '/' + i.id : ''),
        body: i.action === 'create' ? body : { ...data, revision },
        preview: {
          change: i,
          current,
          recipients: recipients.map((r) => ({
            name: r.user.name,
            id: r.id,
            revision: r.revision,
          })),
          sample,
        },
      };
    },
    true,
  );

  read(
    'preview_notification',
    'management',
    owner,
    'Render an email, SMS or push template with sample values. No delivery.',
    PreviewNotificationTemplateSchema,
    (c, i) => c.native(admin(c) + '/notifications/templates/preview', 'POST', i),
    true,
  );
  read(
    'list_notification_rules',
    'management',
    owner,
    'Review active notification events and routing channels.',
    empty,
    (c) => c.native(admin(c) + '/notifications/rules'),
    true,
  );
  write(
    'prepare_notification_retry',
    'management',
    owner,
    'Propose a retry of an eligible failed notification. Credential emails are excluded.',
    NotificationRetrySchema.extend({ deliveryId: id }),
    async (c, i) => {
      const row = await c.db.notificationDelivery.findFirstOrThrow({
        where: {
          propertyId: c.property,
          id: i.deliveryId,
          recipientKind: { not: 'system' },
          status: { in: ['failed', 'unknown'] },
          attempts: { lt: 10 },
          expiresAt: { gt: new Date() },
          payloadEnc: { not: null },
        },
        select: { event: true, channel: true, status: true, attempts: true, updatedAt: true },
      });
      if (row.status === 'unknown' && !i.acknowledgeDuplicateRisk)
        throw new ConflictException('Review possible duplicate delivery.');
      return {
        method: 'POST',
        path: admin(c) + '/notifications/history/n:' + i.deliveryId + '/retry',
        body: { acknowledgeDuplicateRisk: i.acknowledgeDuplicateRisk },
        preview: { ...i, ...row },
      };
    },
    true,
  );

  read(
    'get_guest_card_settings',
    'printing',
    owner,
    'Read current guest card text, design and revision for editing.',
    empty,
    (c) => c.native(admin(c) + '/guest-information'),
    true,
  );
  read(
    'preview_guest_card',
    'printing',
    owner,
    'Render a proposed Guest Information Card as SVG without publishing.',
    z.object({
      card: GuestCardSchema,
      paper: z.enum(['a4', 'a5', 'letter']).default('a5'),
      page: z.int().min(1).max(200).default(1),
    }),
    async (c, i) => {
      const r = await c.native<{ svg: string; pages: number }>(
        admin(c) + '/guest-information/preview?paper=' + i.paper + '&page=' + i.page,
        'POST',
        i.card,
      );
      return { page: i.page, pages: r.pages, svg: r.svg };
    },
    true,
  );
  write(
    'prepare_guest_card_update',
    'printing',
    owner,
    'Publish reviewed directory, notices, typography and WhatsApp options against a specific guest card revision.',
    SaveGuestCardSchema,
    async (c, i) => {
      const path = admin(c) + '/guest-information';
      const current = await c.native(path);
      if (current.revision !== i.expectedRevision)
        throw new ConflictException('Reload the published card.');
      await c.native(path + '/preview', 'POST', i.card);
      return { method: 'PUT', path, body: i, preview: { current, proposed: i } };
    },
    true,
  );

  read(
    'preview_destination_changes',
    'management',
    owner,
    'Review a proposed table, room or outlet update with QR coverage and open check count.',
    destination,
    destinationPreview,
    true,
  );
  write(
    'prepare_destination_update',
    'management',
    owner,
    'Update a room, table or outlet without deleting destinations or rotating codes.',
    destination,
    async (c, i) => {
      const preview = await destinationPreview(c, i);
      if (preview.openChecks && ('label' in i.changes || 'type' in i.changes))
        throw new ConflictException(
          'Resolve open checks before changing the table label or outlet type.',
        );
      return { method: 'PUT', path: 'admin/' + i.kind + 's/' + i.id, body: i.changes, preview };
    },
    true,
  );

  write(
    'prepare_menu_configuration',
    'catalogue',
    owner,
    'Review POS menu order and defaults, category order, translation, modifiers or a recommendation.',
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('pos'), data: posMenuSchema }),
      z.object({ kind: z.literal('category'), id, data: UpdateMenuCategorySchema }),
      z.object({ kind: z.literal('translation'), id, data: CreateMenuItemTranslationSchema }),
      z.object({ kind: z.literal('modifiers'), id, data: CreateModifierGroupSchema }),
      z.object({ kind: z.literal('recommendation'), id, data: CreateMenuRecommendationSchema }),
    ]),
    async (c, i) => {
      const propertyId = c.property;
      if (i.kind === 'pos') {
        const path = 'superadmin/pos-menus/' + propertyId;
        const current = await c.native(path);
        if (current.revision !== i.data.revision)
          throw new ConflictException('Reload menu defaults.');
        return { path, method: 'POST', body: i.data, preview: { current, change: i } };
      }
      if (i.kind === 'category') {
        const current = await c.db.menuCategory.findFirstOrThrow({
          where: { propertyId, id: i.id },
          select: { nameI18n: true, sortOrder: true, isActive: true, updatedAt: true },
        });
        return {
          path: 'admin/menu-categories/' + i.id,
          method: 'PUT',
          body: i.data,
          preview: { current, change: i },
        };
      }
      if (i.kind === 'recommendation') {
        const current = await c.db.outletMenuItem.findFirstOrThrow({
          where: { id: i.id, outlet: { propertyId } },
          select: { outletId: true, revision: true },
        });
        await c.db.outletMenuItem.findFirstOrThrow({
          where: { id: i.data.targetOutletMenuItemId, outletId: current.outletId },
          select: { id: true },
        });
        return {
          path: 'admin/outlet-menu/' + i.id + '/recommendations',
          method: 'POST',
          body: i.data,
          preview: { current, change: i },
        };
      }
      const current = await c.db.menuItem.findFirstOrThrow({
        where: { id: i.id, propertyId },
        select: { sku: true, baseNameI18n: true, revision: true },
      });
      return {
        method: 'POST',
        path:
          'admin/menu-items/' + i.id + (i.kind === 'translation' ? '/translations' : '/modifiers'),
        body: i.data,
        preview: { current, change: i },
      };
    },
    true,
  );
  write(
    'prepare_promotion',
    'catalogue',
    owner,
    'Review an outlet promotion, price in minor units and effective window.',
    z.discriminatedUnion('action', [
      z.object({ action: z.literal('create'), outletMenuItemId: id, data: CreatePromotionSchema }),
      z.object({ action: z.literal('edit'), promotionId: id, data: UpdatePromotionSchema }),
    ]),
    async (c, i) => {
      const propertyId = c.property;
      const current =
        i.action === 'edit'
          ? await c.db.promotion.findFirstOrThrow({
              where: { id: i.promotionId, outletMenuItem: { outlet: { propertyId } } },
              select: { outletMenuItemId: true, priceMinor: true, updatedAt: true },
            })
          : null;
      const item = await c.db.outletMenuItem.findFirstOrThrow({
        where: {
          id: i.action === 'create' ? i.outletMenuItemId : current!.outletMenuItemId,
          outlet: { propertyId },
        },
        select: {
          outletId: true,
          currency: true,
          priceMinor: true,
          priceOverrideMinor: true,
          revision: true,
          menuItem: { select: { sku: true, basePriceMinor: true } },
        },
      });
      return {
        path:
          i.action === 'create'
            ? 'admin/outlet-menu/' + i.outletMenuItemId + '/promotions'
            : 'admin/promotions/' + i.promotionId,
        method: i.action === 'create' ? 'POST' : 'PUT',
        body: i.data,
        preview: { item, current, change: i },
      };
    },
    true,
  );
}
