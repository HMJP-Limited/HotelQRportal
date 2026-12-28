import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';
import { addTenantProperty, currentTenantScope } from './tenant-context.js';

type Where = Record<string, unknown>;

const directPropertyModels = new Set([
  'CollectionAccount',
  'CollectionAllocation',
  'CollectionCredit',
  'WalletPosting',
  'McpPolicy',
  'McpClient',
  'McpGrant',
  'McpCommand',
  'NotificationTemplate',
  'GreetingCampaign',
  'GreetingContact',
  'GreetingDispatch',
  'CelebrationProfile',
  'NotificationRule',
  'NotificationEvent',
  'NotificationDelivery',
  'NotificationAttempt',
  'ReportSchedule',
  'ReportRun',
  'ReportArtifact',
  'ReportRecipient',
  'ReportDelivery',
  'ReportNotification',
  'ReportEmailChannel',
  'PropertyEmailTemplate',
  'SmsChannelConfig',
  'ReportWebhookReceipt',
  'StaffAccessConfig',
  'StaffDevice',
  'StaffDepartment',
  'StaffJobTitle',
  'ReservationHandoff',
  'AppOrderHandoff',
  'PromoCampaign',
  'Outlet',
  'Room',
  'RoleAssignment',
  'StaffShift',
  'StaffShiftExtension',
  'MenuItem',
  'MenuCategory',
  'StockBalance',
  'StockMovement',
  'StockReservation',
  'ProductImage',
  'BrandAsset',
  'Order',
  'OrderAttribution',
  'LoyaltyAccount',
  'ServiceRequest',
  'ManagerActionRequest',
  'WebhookSubscription',
  'WebhookEvent',
  'FirsProviderConfig',
  'PropertyIntegrationConfig',
  'IntegrationSecret',
  'AuditLog',
  'FinancialArchive',
  'PrintJob',
  'ExpenseCategory',
  'Supplier',
  'RecurringExpense',
  'Expense',
  'Budget',
  'BusinessDay',
  'PosDayRule',
  'PosCloseout',
]);

// These records are deliberately global: throttles are keyed only by a one-way
// principal hash and idempotency records by an opaque, operation-specific scope.
const explicitlyUnscopedModels = new Set(['StaffAuthThrottle', 'IdempotencyRecord']);

const scopedOperations = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'upsert',
]);

export class TenantPrismaClient extends PrismaClient {
  constructor(options?: Prisma.PrismaClientOptions) {
    super(options);
    this.$use(tenantMiddleware);
    // Prisma 5 can report success if a deferred constraint fails at COMMIT
    // in an interactive transaction. Flush the stock checks while errors still
    // propagate to the caller. Batch transactions already surface commit errors.
    this.$transaction = new Proxy(this.$transaction, {
      apply(target, client, args) {
        const [work, options] = args;
        if (typeof work !== 'function') return Reflect.apply(target, client, args);
        return Reflect.apply(target, client, [
          async (tx: Prisma.TransactionClient) => {
            const result = await work(tx);
            await tx.$executeRaw`SET CONSTRAINTS shift_items, shift_status, shift_split, shift_attribution, shift_routing IMMEDIATE`;
            return result;
          },
          options,
        ]);
      },
    });
  }
}

// The financial retention worker and statutory processes use the full, unmodified ledger.
const historicalRead = new AsyncLocalStorage<boolean>();
export function salesLedger<T>(include: boolean, f: () => Promise<T>) {
  return historicalRead.run(include, f);
}
const saleChildren = new Set([
  'OrderItem',
  'OrderEvent',
  'CashCollection',
  'CashPayout',
  'Payment',
  'ManagerActionRequest',
  'PmsPosting',
  'OrderAttribution',
]);
export const tenantMiddleware: Prisma.Middleware = async (params, next) => {
  const scope = currentTenantScope();
  if (
    scope &&
    params.model &&
    scopedOperations.has(params.action) &&
    params.action !== 'upsert' &&
    !historicalRead.getStore()
  ) {
    const active = { retiredBatchId: null };
    const guard =
      params.model === 'Order' ? active : saleChildren.has(params.model) ? { order: active } : null;
    if (guard) {
      const where = params.args?.where ?? {};
      params.args = { ...params.args, where: { ...where, AND: [...whereList(where.AND), guard] } };
    }
  }
  if (!scope || !params.model) return next(params);
  const propertyIds = [...scope.propertyIds];
  const boundary = tenantBoundary(params.model, propertyIds);
  if (!boundary) {
    if (explicitlyUnscopedModels.has(params.model)) return next(params);
    throw new Error(`Tenant boundary is not defined for ${params.model}`);
  }

  if (params.action === 'create') {
    if (params.model === 'Property') {
      if (!scope.allowPropertyCreation) throw tenantViolation(params.model, 'create');
      const result = await next(params);
      const id = (result as { id?: unknown })?.id;
      if (typeof id === 'string') addTenantProperty(id);
      return result;
    }
    assertWriteScope(params.model, params.args?.data, scope.propertyIds);
    return next(params);
  }

  if (params.action === 'createMany' || params.action === 'createManyAndReturn') {
    if (params.model === 'Property') throw tenantViolation(params.model, params.action);
    const rows = Array.isArray(params.args?.data) ? params.args.data : [params.args?.data];
    for (const row of rows) assertWriteScope(params.model, row, scope.propertyIds);
    return next(params);
  }

  if (!scopedOperations.has(params.action)) return next(params);
  if (params.action === 'update' || params.action === 'updateMany') {
    assertPropertyMutation(params.model, params.args?.data, scope.propertyIds);
  }
  if (params.action === 'upsert') {
    assertWriteScope(params.model, params.args?.create, scope.propertyIds);
    assertPropertyMutation(params.model, params.args?.update, scope.propertyIds);
  }
  const existingWhere = params.args?.where as Where | undefined;
  params.args = {
    ...(params.args ?? {}),
    where: existingWhere
      ? {
          ...existingWhere,
          AND: [...whereList(existingWhere.AND), boundary],
        }
      : boundary,
  };
  return next(params);
};

function tenantBoundary(model: string, propertyIds: string[]): Where | undefined {
  const property = { propertyId: { in: propertyIds } };
  const outlet = { outlet: property };
  const order = { order: property };
  const guestSession = { guestSession: { outlet: property } };
  const user = {
    user: {
      OR: [property, { roleAssignments: { some: property } }],
    },
  };

  if (model === 'Property') return { id: { in: propertyIds } };
  if (model === 'User') {
    return { OR: [property, { roleAssignments: { some: property } }] };
  }
  if (directPropertyModels.has(model)) return property;

  switch (model) {
    case 'Table':
    case 'QrToken':
    case 'Cart':
    case 'DiningCheck':
    case 'SettlementLine':
    case 'TableMerge':
      return outlet;
    case 'TableMergeMember':
      return { tableMerge: outlet };
    case 'RoomStay':
      return { room: property };
    case 'StaffBadgeBarcode':
      return { badge: user };
    case 'MfaEnrollment':
    case 'StaffRefreshSession':
    case 'SsoLoginAttempt':
    case 'StaffPasskey':
    case 'StaffAuthChallenge':
    case 'StaffBadgePin':
    case 'StaffBadge':
    case 'StaffCredentialToken':
    case 'StaffMfaRecoveryCode':
      return user;
    case 'MenuItemTranslation':
    case 'ModifierGroup':
      return { menuItem: property };
    case 'ModifierOption':
      return { modifierGroup: { menuItem: property } };
    case 'OutletMenuItem':
      return outlet;
    case 'Promotion':
      return { outletMenuItem: outlet };
    case 'MenuRecommendation':
      return { source: outlet };
    case 'Availability86':
      return { outletMenuItem: outlet };
    case 'GuestSession':
      return outlet;
    case 'PushSubscription':
      return guestSession;
    case 'CartItem':
      return { cart: outlet };
    case 'MobileLoyaltySession':
    case 'LoyaltyEntry':
      return { account: property };
    case 'PromoRedemption':
    case 'OrderReview':
    case 'OrderLocationEvent':
    case 'DeliveryProof':
    case 'AllergyMessage':
    case 'OrderItem':
    case 'DeliveryException':
    case 'OrderEvent':
    case 'CashCollection':
    case 'CashPayout':
    case 'Payment':
    case 'PmsPosting':
    case 'FirsInvoiceRecord':
      return order;
    case 'WebhookDelivery':
      return { subscription: property };
    case 'ConsentRecord':
      return guestSession;
    case 'TillShift':
    case 'CashMovement':
      return { businessDay: property };
    default:
      return undefined;
  }
}

function assertWriteScope(model: string, data: unknown, propertyIds: Set<string>) {
  if (!data || typeof data !== 'object') throw tenantViolation(model, 'create');
  if (model === 'User') {
    const propertyId = scalarString((data as Where).propertyId);
    if (propertyId && propertyIds.has(propertyId)) return;
    throw tenantViolation(model, 'create');
  }
  if (!directPropertyModels.has(model)) return;
  const propertyId = scalarString((data as Where).propertyId);
  if (!propertyId || !propertyIds.has(propertyId)) throw tenantViolation(model, 'create');
}

function assertPropertyMutation(model: string, data: unknown, propertyIds: Set<string>) {
  if (!data || typeof data !== 'object') return;
  if (model === 'Property') return;
  if (model !== 'User' && !directPropertyModels.has(model)) return;
  const value = (data as Where).propertyId;
  if (value === undefined) return;
  const propertyId = scalarString(value);
  if (!propertyId || !propertyIds.has(propertyId)) throw tenantViolation(model, 'update');
}

function scalarString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as Where).set === 'string') {
    return (value as Where).set as string;
  }
  return undefined;
}

function whereList(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function tenantViolation(model: string, operation: string) {
  return new Error(`Tenant scope rejected ${operation} on ${model}`);
}
