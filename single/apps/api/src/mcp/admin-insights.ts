import { z } from 'zod';
import type { RegisterRead, ToolContext } from './tools.js';

const owner = ['group_admin'];
const empty = z.object({}).strict();
const recent = z.object({ limit: z.int().min(1).max(100).default(25) }).strict();

async function backup(c: ToolContext) {
  const state = await c.native('superadmin/backup-settings/' + c.property).catch(() => null);
  const parsed = z
    .object({
      active: z.string(),
      schedule: z.object({
        frequency: z.string(),
        time: z.string(),
        enabled: z.boolean(),
        day: z.number(),
      }),
      next: z.string().nullable(),
      zone: z.string(),
      history: z.array(z.object({ at: z.string(), action: z.string(), ok: z.boolean() })),
    })
    .safeParse(state);
  if (!parsed.success) return { status: 'unavailable' };
  const { history, ...config } = parsed.data;
  return { ...config, recent: history.slice(0, 10) };
}

export function registerInsights(read: RegisterRead) {
  read(
    'list_fiscal_exceptions',
    'finance',
    owner,
    'List unresolved FIRS invoice transmissions and retry status without tax identifiers or provider payloads.',
    recent,
    (c, q) =>
      c.db.firsInvoiceRecord.findMany({
        where: { order: { propertyId: c.property }, status: { notIn: ['reported', 'cleared'] } },
        select: {
          id: true,
          orderId: true,
          status: true,
          errorCode: true,
          attempts: true,
          lastAttemptAt: true,
          nextAttemptAt: true,
          sandbox: true,
          clearanceOverrideAt: true,
        },
        take: q.limit,
        orderBy: { updatedAt: 'desc' },
      }),
    true,
  );
  read(
    'get_integration_health',
    'finance',
    owner,
    'Review configured providers and recorded PMS posting outcomes. Configuration does not establish live connectivity.',
    empty,
    async (c) => {
      const propertyId = c.property;
      const [config, postings] = await Promise.all([
        c.db.property.findUniqueOrThrow({
          where: { id: propertyId },
          select: {
            integrationConfig: {
              select: {
                pmsProvider: true,
                pspProvider: true,
                printerProvider: true,
                updatedAt: true,
              },
            },
            firsProviderConfig: { select: { provider: true, mode: true, updatedAt: true } },
          },
        }),
        c.db.pmsPosting.groupBy({
          by: ['status'],
          where: { order: { propertyId } },
          _count: true,
          _max: { createdAt: true },
        }),
      ]);
      return { ...config, postings, warehouseExport: 'on_demand' };
    },
    true,
  );

  read(
    'list_webhook_failures',
    'management',
    owner,
    'Review webhook failures and disabled subscriptions. Excludes destinations, payloads and signing keys.',
    recent,
    async (c, q) => {
      const propertyId = c.property;
      const [subscriptions, failures] = await Promise.all([
        c.db.webhookSubscription.findMany({
          where: { propertyId },
          take: 100,
          select: {
            id: true,
            name: true,
            status: true,
            deliveries: {
              where: { status: 'delivered' },
              orderBy: { deliveredAt: 'desc' },
              select: { deliveredAt: true },
              take: 1,
            },
          },
        }),
        c.db.webhookDelivery.findMany({
          where: {
            subscription: { propertyId },
            event: { propertyId },
            OR: [{ status: 'dead_letter' }, { status: 'pending', attempts: { gt: 0 } }],
          },
          take: q.limit,
          orderBy: { updatedAt: 'desc' },
          select: {
            subscriptionId: true,
            event: { select: { type: true } },
            status: true,
            lastStatusCode: true,
            attempts: true,
            nextAttemptAt: true,
            updatedAt: true,
          },
        }),
      ]);
      return { subscriptions, failures };
    },
    true,
  );

  read(
    'get_device_fleet',
    'management',
    owner,
    'Count mobile and POS devices by platform and approval status with last contact times.',
    empty,
    async (c) => {
      const where = { propertyId: c.property };
      const [totals, devices] = await Promise.all([
        c.db.staffDevice.groupBy({ by: ['platform', 'status'], where, _count: true }),
        c.db.staffDevice.findMany({
          where,
          orderBy: { seenAt: 'desc' },
          take: 100,
          select: { id: true, platform: true, status: true, seenAt: true },
        }),
      ]);
      return {
        totals,
        devices: devices.map(({ id, ...d }) => ({ ...d, reference: id.slice(-8) })),
      };
    },
    true,
  );
  read(
    'list_pos_update_issues',
    'management',
    owner,
    'Compare approved Windows POS versions, pending targets, failures and last reported status with available releases.',
    empty,
    async (c) => {
      const info = await c.native('superadmin/pos-updates/' + c.property);
      return z
        .object({
          devices: z.array(
            z.object({
              name: z.string().optional(),
              outlet: z.string().nullish(),
              version: z.string().nullish(),
              target: z.string().nullish(),
              requested: z.string().optional(),
              status: z.string().nullish(),
              paused: z.boolean().nullish(),
              listening: z.boolean(),
              seenAt: z.string().nullish(),
            }),
          ),
          releases: z.array(z.object({ version: z.string() })),
        })
        .parse(info);
    },
    true,
  );

  read(
    'get_property_settings_summary',
    'management',
    owner,
    'Review property, currency, staff themes, brand assets, allergen settings and POS menu defaults.',
    empty,
    async (c) => {
      const [settings, assets, menus] = await Promise.all([
        c.db.property.findUniqueOrThrow({
          where: { id: c.property },
          select: {
            name: true,
            baseCurrency: true,
            timeZone: true,
            locale: true,
            status: true,
            brandRevision: true,
            staffPortalTheme: true,
            staffAuthTheme: true,
            currencyDisplay: true,
            allergensEnabled: true,
            allergenStandard: true,
            guestInformationRevision: true,
            qrCardDesignRevision: true,
          },
        }),
        c.db.brandAsset.findMany({
          where: { propertyId: c.property },
          select: { kind: true, width: true, height: true, updatedAt: true },
        }),
        c.native('superadmin/pos-menus/' + c.property),
      ]);
      return { settings, assets, menus };
    },
    true,
  );
  read(
    'get_loyalty_summary',
    'management',
    owner,
    'Aggregate loyalty balances and reward activity by type without individual guest records.',
    empty,
    async (c) => {
      const propertyId = c.property;
      const [accounts, activity] = await Promise.all([
        c.db.loyaltyAccount.groupBy({
          by: ['status'],
          where: { propertyId },
          _count: true,
          _sum: { pointsBalance: true },
        }),
        c.db.loyaltyEntry.groupBy({
          by: ['type'],
          where: { account: { propertyId } },
          _count: true,
          _sum: { points: true, valueMinor: true },
          _max: { createdAt: true },
        }),
      ]);
      return { accounts, activity };
    },
    true,
  );

  read(
    'list_mcp_access',
    'management',
    owner,
    'Review enabled MCP clients, granted groups and non-revoked authorisations without tokens.',
    empty,
    (c) =>
      c.db.mcpClient.findMany({
        where: { propertyId: c.property },
        select: {
          name: true,
          enabled: true,
          roles: true,
          blockedTools: true,
          groups: true,
          grants: {
            where: {
              propertyId: c.property,
              revokedAt: null,
              expiresAt: { gt: new Date() },
              accessHash: { not: null },
            },
            orderBy: { expiresAt: 'asc' },
            take: 100,
            select: { groups: true, outletId: true, expiresAt: true, lastUsedAt: true },
          },
        },
      }),
    true,
  );
  read(
    'get_mcp_activity_summary',
    'management',
    owner,
    'Count recent MCP calls by tool and command outcomes, excluding all arguments and results.',
    z.object({ days: z.int().min(1).max(90).default(7) }).strict(),
    async (c, q) => {
      const where = {
        propertyId: c.property,
        createdAt: { gte: new Date(Date.now() - q.days * 86400000) },
      };
      const [events, commands] = await Promise.all([
        c.db.auditLog.groupBy({
          by: ['action'],
          where: { ...where, action: { startsWith: 'mcp.' } },
          _count: true,
          _max: { createdAt: true },
        }),
        c.db.mcpCommand.groupBy({ by: ['tool', 'status'], where, _count: true }),
      ]);
      return { since: where.createdAt.gte, events, commands };
    },
    true,
  );
  read(
    'get_data_governance_summary',
    'management',
    owner,
    'Review retention settings, financial archive coverage, guest consent records and available backup evidence.',
    empty,
    async (c) => {
      const propertyId = c.property;
      const [policy, archives, consents, backups] = await Promise.all([
        c.db.property.findUniqueOrThrow({
          where: { id: propertyId },
          select: { retentionPolicy: true },
        }),
        c.db.financialArchive.findMany({
          where: { propertyId },
          select: { calendarYear: true, retainedUntil: true, recordCount: true, createdAt: true },
          orderBy: { calendarYear: 'desc' },
          take: 50,
        }),
        c.db.consentRecord.groupBy({
          by: ['scope', 'granted'],
          where: { guestSession: { outlet: { propertyId } }, withdrawnAt: null },
          _count: true,
        }),
        backup(c),
      ]);
      return { ...policy, archives, consents, backups };
    },
    true,
  );
}
