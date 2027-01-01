import { authority, configured } from '../auth/business-policy.js';
import { supplyRows } from '../foundation/registration-gate.js';
import { planStock, type Demand } from './stock-planning.js';
import { builtins } from '../foundation/accounts.js';
import { periodGuard } from '../foundation/finance.js';
import { supplierLink } from './supplier25.js';
import { ConfigService } from '@nestjs/config';
import { ReportCrypto } from '../reports/report-storage.js';
import { ReportMail } from '../reports/report-mail.js';
import { stayStatement } from '../pms/folio-pdf.js';
import { inventoryPlan } from '../foundation/inventory-onboarding.js';
import { guardLocation } from './catalog-inventory.js';
import { firebase } from '../realtime/firebase.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { retailCode, productCatalogueGroup } from '@hotelqr/contracts';
import { type Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

type Tx = Prisma.TransactionClient;
type Values = Record<string, string>;
type Doc = {
  id: string;
  ref: string;
  kind: string;
  state: string;
  item: string | null;
  source: string | null;
  destination: string | null;
  author: string;
  data: Values;
  revision: number;
  updated: Date;
  created: Date;
};
type Rule = {
  item: string;
  location: string;
  category: string;
  pack: number;
  minimum: number;
  target: number;
  days: number;
  supplier: string | null;
};
type Choice = { id: string; name: string };
const invalid = (message: string): never => {
  throw new BadRequestException(message);
};
function check(ok: unknown, message: string): asserts ok {
  if (!ok) invalid(message);
}
const stale = () => {
  throw new ConflictException('This record changed. Refresh and check the latest quantities.');
};
export const storeCommand = z
  .object({
    request: z.string().uuid(),
    action: z.string().min(1).max(50),
    id: z.string().uuid().optional(),
    revision: z.int().positive().optional(),
    values: z.record(z.string().regex(/^[a-zA-Z]+$/), z.string().trim().max(50000)),
    preview: z.boolean().optional(),
    evidence: z
      .string()
      .max(350000)
      .regex(/^\/9j\/[A-Za-z0-9+/=]+$/)
      .optional(),
  })
  .strict();
type Command = z.infer<typeof storeCommand>;
export function units(s: string, zero = false, limit = 1000000000) {
  check(
    /^\d{1,10}$/.test(s) && +s <= limit && (+s > 0 || zero),
    'Enter whole stock units within the allowed range.',
  );
  return +s;
}
export function money(s: string) {
  check(/^\d{1,8}(\.\d{1,2})?$/.test(s), 'Use a positive price with up to two decimals.');
  const n = Math.round(+s * 100);
  check(n > 0 && n <= 2147483647, 'Amount outside supported range.');
  return n;
}
const choices = (...names: string[]) => names.map((name) => ({ id: name, name }));
const requestForms: Record<string, string[]> = {
  Issue: ['item', 'source', 'qty', 'purpose', 'room', 'note'],
  Deposit: ['item', 'source', 'qty', 'supplier', 'cost', 'due', 'note'],
  Transfer: ['item', 'source', 'destination', 'qty', 'note'],
  Count: ['item', 'source', 'due', 'note'],
  Loss: ['item', 'source', 'qty', 'loss', 'note'],
  Return: ['item', 'source', 'qty', 'supplier', 'note'],
  Production: ['item', 'source', 'qty', 'lot', 'expires', 'note'],
  Purchase: ['item', 'source', 'qty', 'supplier', 'cost', 'budget', 'note'],
  Opening: ['item', 'source', 'qty', 'cost', 'lot', 'expires', 'note'],
  Adjustment: ['item', 'source', 'direction', 'qty', 'note'],
  Quote: ['item', 'supplier', 'cost', 'due', 'note'],
  Location: ['name', 'type'],
  Supplier: ['name', 'contact'],
  Material: ['sku', 'name', 'unit', 'cost'],
  Rule: ['item', 'source', 'category', 'pack', 'minimum', 'target', 'days', 'vendor'],
  Recipe: ['item', 'recipe', 'mode', 'yield', 'note'],
  Policy: ['threshold', 'notice', 'review'],
};
const fields: Record<string, string> = {
  fromStore: 'Issuing store',
  item: 'Product or ingredient',
  source: 'Stock location',
  destination: 'Deliver to',
  qty: 'Quantity in base units',
  note: 'Reason or reference',
  due: 'Due date',
  loss: 'Reason for loss',
  supplier: 'Supplier',
  vendor: 'Preferred supplier',
  cost: 'Cost per base unit',
  budget: 'Approved Finance budget',
  lot: 'Batch or receipt number',
  expires: 'Expiry date',
  direction: 'Correction',
  name: 'Name',
  type: 'Location type',
  contact: 'Contact person',
  sku: 'Internal SKU',
  unit: 'Base unit (ml, g, bottle, piece)',
  category: 'Stock type',
  pack: 'Base units per pack',
  minimum: 'Reorder at',
  target: 'Replenish to',
  days: 'Expiry warning in days',
  recipe: 'Ingredients per batch · one SKU = quantity per line',
  mode: 'Deduct ingredients',
  yield: 'Expected output in base units',
  threshold: 'Count variance tolerance (units)',
  notice: 'Escalate pending work after hours',
  review: 'Direct movements, counts and waste',
  invoice: 'Supplier invoice number',
  total: 'Invoice total',
  expense: 'Expense category',
  actual: 'Actual quantity',
  reason: 'Decision note',
  credit: 'Credit note or receipt',
  count: 'Blind count in base units',
  price: 'Accepted unit cost',
  measured: 'Measured output',
  packs: 'Full packs',
  loose: 'Loose units',
  room: 'Room or department',
  purpose: 'Issue type',
  picked: 'Selected quote',
  expiry: 'Quote validity date',
};
const optional = new Set(['expires', 'vendor', 'contact']);
const numeric = new Set([
  'qty',
  'minimum',
  'target',
  'days',
  'threshold',
  'notice',
  'yield',
  'pack',
  'count',
  'actual',
  'measured',
  'packs',
  'loose',
]);
const actions: Record<string, string[]> = {
  Approve: [],
  Reject: ['reason'],
  Dispatch: ['note'],
  Receive: ['actual', 'note'],
  Resolve: ['note'],
  Deliver: ['qty', 'lot', 'expires', 'cost', 'note'],
  Invoice: ['invoice', 'total', 'due', 'expense'],
  PostAdjustment: ['note'],
  Post: ['note'],
  Counted: ['count'],
  Recount: ['count'],
  ReturnCredit: ['credit'],
  Produce: ['measured', 'note'],
  RefundDeposit: ['actual', 'credit'],
  Cancel: ['reason'],
  Accept: ['note'],
  WriteOff: ['reason'],
};
const terminal = ['Closed', 'Rejected', 'Cancelled'];
const commandNames: Record<string, string> = {
  Location: 'Add location',
  Rule: 'Set replenishment rule',
  Supplier: 'Add supplier',
  Material: 'Create hidden material',
  Recipe: 'Save recipe version',
  Policy: 'Approval policy',
  Opening: 'Opening balance',
  Transfer: 'Request stock',
  Loss: 'Report loss',
  Return: 'Supplier return',
  Adjustment: 'Correct balance',
  Count: 'Schedule blind count',
  Purchase: 'Request purchase',
  Production: 'Production batch',
  Quote: 'Supplier quote',
  Counted: 'Enter count',
  RefundDeposit: 'Return containers',
  Issue: 'Department or minibar issue',
  Deposit: 'Returnable packaging',
  PostAdjustment: 'Post approved stock correction',
  Post: 'Send to Finance',
  Deliver: 'Receive goods',
  ReturnCredit: 'Record credit',
  WriteOff: 'Write off shortage',
  Resolve: 'Return missing units',
  Accept: 'Receive outstanding units',
};
function field(key: string, options: Record<string, Choice[]>) {
  return {
    key,
    label: fields[key],
    type: options[key]
      ? 'select'
      : numeric.has(key)
        ? 'number'
        : ['cost', 'total'].includes(key)
          ? 'decimal'
          : ['expires', 'due'].includes(key)
            ? 'date'
            : key === 'recipe' ||
                key === 'lines' ||
                key === 'allocation' ||
                key === 'vendors' ||
                key === 'bins'
              ? 'lines'
              : 'text',
    optional: optional.has(key),
    options: options[key],
  };
}
function permission(
  admin: boolean,
  stock: boolean,
  accounts: boolean,
  d: Doc,
  who: string,
  scope: Set<string> | null,
) {
  const owner = d.author === who;
  const source = stock && (!scope || scope.has(d.source!)),
    destination = stock && (!scope || scope.has(d.destination!));
  switch (d.state) {
    case 'Requested':
      return owner ? ['Cancel'] : admin ? ['Approve', 'Reject'] : [];
    case 'Counting':
      return [...(source ? ['Counted'] : []), ...(admin || owner ? ['Cancel'] : [])];
    case 'Recount':
      return [
        ...(source && d.data.counter !== who ? ['Recount'] : []),
        ...(admin || owner ? ['Cancel'] : []),
      ];
    case 'Review':
      return admin && d.data.counter !== who && d.data.recounter !== who
        ? ['Approve', 'Reject']
        : [];
    case 'Approved':
      return [
        ...(source ? [d.kind === 'Production' ? 'Produce' : 'Dispatch'] : []),
        ...(admin ? ['Cancel'] : []),
      ];
    case 'In transit':
      return destination && who !== d.data.dispatcher ? ['Receive'] : [];
    case 'Discrepancy':
      return admin && who !== d.data.receiver ? ['Resolve', 'Accept', 'WriteOff'] : [];
    case 'Deposited':
      return admin ? ['RefundDeposit'] : [];
    case 'Ordered':
      return admin ? ['Deliver', 'Cancel'] : [];
    case 'Part received':
      return admin ? ['Deliver'] : [];
    case 'Received':
      return admin || accounts ? ['Invoice'] : [];
    case 'Matched':
      return (admin || accounts) && d.data.invoicedBy !== who ? ['Post'] : [];
    case 'Awaiting credit':
      return admin || accounts ? ['ReturnCredit'] : [];
    default:
      return [];
  }
}

async function docs(tx: Tx, p: string) {
  return tx.$queryRaw<
    Doc[]
  >`SELECT id, 'ST-'||number as ref,kind,state,item,source,destination,author,data,revision,created,updated FROM store_documents WHERE property_id=${p} AND (state NOT IN ('Closed','Rejected','Cancelled') OR id IN (SELECT id FROM store_documents WHERE property_id=${p} ORDER BY updated DESC LIMIT 500)) ORDER BY updated DESC`;
}
async function context(tx: Tx, p: string, user: StaffUserData, grant: boolean) {
  const roles = user.roles.filter((r) => r.propertyId === p);
  if (!roles.length || user.lockedStation) throw new ForbiddenException();
  const global = (role: string) => roles.some((r) => r.role === role && !r.outletId);
  const admin = global('property_admin') || global('group_admin'),
    accounts = global('accountant');
  const keepers = roles.filter((r) => r.role === 'stock_keeper');
  const viewers = (user.grants ?? []).filter(
    (g) => g.propertyId === p && g.tasks.includes('stock.view'),
  );
  const stock = admin || grant || keepers.length > 0;
  // A second job (for example, hotel-wide waiter) cannot widen a keeper's authority.
  const permitted =
    admin || grant || accounts
      ? roles
      : keepers.length
        ? keepers
        : [...roles.filter((r) => r.role === 'manager'), ...viewers];
  if (!permitted.length) throw new ForbiddenException();
  const scope = permitted.some((r) => !r.outletId)
    ? null
    : new Set(permitted.map((r) => r.outletId!));
  const property = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { name: true, baseCurrency: true, timeZone: true },
  });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: property.timeZone });
  const locations: Choice[] = [
    { id: 'shared', name: 'Shared stock' },
    ...(
      await tx.outlet.findMany({
        where: { propertyId: p, status: 'active' },
        select: { id: true, nameI18n: true },
      })
    ).map((r) => ({ id: r.id, name: (r.nameI18n as Values).en || r.id })),
    ...(await tx.$queryRaw<
      Choice[]
    >`select id,name||' · '||kind as name from store_locations where property_id=${p} order by name`),
  ];
  const products = (
    await tx.menuItem.findMany({
      where: { propertyId: p },
      select: {
        id: true,
        sku: true,
        baseNameI18n: true,
        isActive: true,
        revision: true,
        sourceData: true,
        stockUnit: true,
        stockTracked: true,
        costPriceMinor: true,
        outletMenuItems: {
          select: {
            outletId: true,
            stockMode: true,
            supplyLocation: true,
            isAvailable: true,
            priceMinor: true,
          },
        },
      },
      orderBy: { sku: 'asc' },
    })
  ).filter(
    (i) =>
      productCatalogueGroup(i) !== 'services' &&
      (!scope || i.outletMenuItems.some((m) => scope.has(m.outletId))),
  );
  const rules = await tx.$queryRaw<Rule[]>`select * from store_rules where property_id=${p}`;
  const [policy] = await tx.$queryRaw<
    { data: Values }[]
  >`select data from store_documents where property_id=${p} and kind='Policy' order by created desc limit 1`;
  const settings = await tx.$queryRaw<
    {
      location: string;
      kind: string;
      data: Values;
      document: string;
      next: string | null;
      result: string | null;
    }[]
  >`select location,kind,data,document,next_run::text as next,result from store_settings21 where property_id=${p}`;
  const list = await docs(tx, p);
  const visible = locations.filter((l) => !scope || scope.has(l.id));
  const options: Record<string, Choice[]> = {
    item: products.map((i) => ({
      id: i.id,
      name: ((i.baseNameI18n as Values).en || i.sku) + ' · ' + i.sku + ' · ' + i.stockUnit,
    })),
    source: visible,
    destination: visible,
    type: choices(
      'Central store',
      'Beverage',
      'Dry food',
      'Cold store',
      'Kitchen',
      'Bar',
      'Housekeeping',
      'Minibar',
      'Maintenance',
      'Quarantine',
      'Returnables',
    ),
    category: choices(
      'Retail',
      'Raw material',
      'Prepared ingredient',
      'Consumable',
      'Returnable',
      'Linen',
      'Minibar',
      'Finished product',
      'Prepared meal',
      'Beverage',
      'Non-stock',
    ),
    purpose: choices(
      'Housekeeping',
      'Minibar',
      'Staff consumption',
      'Maintenance',
      'Staff meal',
      'Complimentary',
      'Management use',
    ),
    direction: choices('Increase', 'Decrease'),
    mode: choices('On sale', 'During production', 'Estimate only'),
    loss: choices('Damage', 'Spillage', 'Expiry', 'Breakage', 'Spoilage', 'Missing'),
    review: choices('Require reviewed documents', 'Allow legacy actions'),
  };
  const duties = stock
    ? (
        await tx.$queryRaw<
          Assignment[]
        >`select location,duty,ceiling from store_delegations where property_id=${p} and staff=${user.id}`
      ).filter((d) => !scope || scope.has(d.location))
    : [];
  // Never replace an explicit assignment or silently expand a blind count.
  if (keepers.length && !duties.some((d) => d.duty === 'Counter')) {
    for (const loc of visible) {
      if (
        keepers.some((r) => !r.outletId || r.outletId === loc.id) &&
        !duties.some((d) => d.location === loc.id)
      )
        duties.push({ location: loc.id, duty: 'Storekeeper', ceiling: 0 });
    }
  }
  const keeper = duties.some((d) => d.duty === 'Storekeeper');
  const manager = duties.some((d) => d.duty === 'Store manager');
  const procurement = manager || duties.some((d) => d.duty === 'Procurement');
  options.allergy = choices('Confirmed');
  options.lock = choices(
    'Keep trading',
    'Pause 15 minutes',
    'Pause 30 minutes',
    'Pause 60 minutes',
    'Pause 120 minutes',
  );
  if (admin) {
    const stays = await tx.roomStay.findMany({
      where: {
        source: 'local_ledger',
        checkedOutAt: null,
        canCharge: true,
        room: { propertyId: p },
      },
      select: { id: true, room: { select: { number: true } }, folioRef: true },
    });
    options.stay = stays.map((s) => ({
      id: s.id,
      name: 'Room ' + s.room.number + ' · ' + s.folioRef,
    }));
    options.member = await tx.user.findMany({
      where: { status: 'active', roleAssignments: { some: { propertyId: p } } },
      select: { id: true, name: true },
    });
    options.asset = await tx.$queryRaw<
      Choice[]
    >`select id,(data->>'tag')||' · '||(data->>'name') name from store_documents where property_id=${p} and kind='Asset' and state='Closed'`;
    options.deviceKind = choices(
      'Barcode scanner',
      'Thermal printer',
      'Label printer',
      'Scale',
      'RFID reader',
    );
    options.stage28 = choices('Opening', 'Closing', 'Activation');
    options.alternate = options.item;
    options.duty = choices(
      'Storekeeper',
      'Store manager',
      'Procurement',
      'Custodian',
      'Counter',
      'Remove',
    );
  }
  if (admin || accounts) {
    options.frequency = choices('Daily', 'Weekly', 'Off');
    options.bill = await tx.$queryRaw<
      Choice[]
    >`select f.expense id,s.name||' · '||f.invoice||' · '||round((f.amount-f.paid-f.credited)/100.0,2) as name from store_finance f join suppliers s on s.id=f.supplier join expenses e on e.id=f.expense where f.property_id=${p} and e.status='approved' and f.amount>f.paid+f.credited`;
  }
  if (admin || accounts || procurement) {
    options.supplier = await tx.supplier.findMany({
      where: { propertyId: p, status: 'active' },
      select: { id: true, name: true },
    });
    options.vendor = options.supplier;
    options.budget = (
      await tx.budget.findMany({
        where: {
          propertyId: p,
          currency: property.baseCurrency,
          ...(scope ? { OR: [{ outletId: null }, { outletId: { in: [...scope] } }] } : {}),
          periodStart: { lte: new Date(today) },
          periodEnd: { gte: new Date(today) },
        },
      })
    ).map((b) => ({ id: b.id, name: b.name + ' · ' + (b.amountMinor / 100).toFixed(2) }));
    options.expense = await tx.expenseCategory.findMany({
      where: { propertyId: p, isActive: true },
      select: { id: true, name: true },
    });
  }
  if (scope && stock)
    options.fromStore = locations.filter(
      (l) => l.id === 'shared' || l.name.endsWith(' · Central store'),
    );
  options.cadence = choices('Daily', 'Weekly', 'Monthly', 'Off');

  options.task = choices(
    'Cleaning',
    'Laundry',
    'Missing linen',
    'Repair',
    'Lost and found',
    'Room restock',
    'Inspection',
  );
  options.flow = choices('Fund', 'Disburse');
  options.stage = choices(
    'Clean to issued',
    'Dirty to laundry',
    'Laundry to clean',
    'Damaged to inspection',
  );
  options.reviewMode = choices('One independent review', 'Two independent reviews');
  options.classification = choices('Asset', 'Liability', 'Equity', 'Income', 'Expense');
  options.result = choices('Passed', 'Failed');
  if (admin || accounts) {
    options.debit = await tx.$queryRaw<
      Choice[]
    >`select account id,account name from store_accounts22 where property_id=${p} order by account`;
    options.creditAccount = options.debit;
  }
  options.categoryChoice = choices('Shortage', 'Overage', 'Guest shortchange', 'Stock loss');
  options.resolutionChoice = choices(
    'Reconciled',
    'Adjustment requested',
    'Recount requested',
    'Claim resolved',
  );
  options.briefChoice = choices('Daily', 'Off');
  options.originalChoice = options.item;
  options.tenderChoice = choices('Bank', 'Cash', 'Settlement clearing');
  if (admin || accounts) {
    options.expenseRef = await tx.$queryRaw<
      Choice[]
    >`select substring(event from 9) id,concat(reference,' · ',amount/100.0,' · ',created::date) name from store_effective24 where property_id=${p} and debit='Operating expenses' and starts_with(event,'expense/') order by created desc`;
    options.shiftChoice = await tx.$queryRaw<
      Choice[]
    >`select t.id,concat(b."businessDate"::text,' · ',o."nameI18n"->>'en',' · ',t."registerName",' · ',(t."countedMinor"-t."openingMinor")/100.0) name from till_shifts t join business_days b on b.id=t."businessDayId" join outlets o on o.id=b."outletId" where b."propertyId"=${p} and t."closedAt" is not null and not exists(select from store_bank25 where shift_id=t.id) and not exists(select from store_allocations26 where shift_id=t.id) order by t."closedAt" desc`;
    options.stayChoice = await tx.$queryRaw<
      Choice[]
    >`select s.id,concat('Room ',r.number,' · ',left(s.id,8),' · v',s."stayCharges"->>'revision') name from room_stays s join rooms r on r.id=s."roomId" where r."propertyId"=${p} and s."folioGroupId" is null and s.source='local_ledger' and s."stayCharges"->>'revision' is not null order by r.number`;
  }
  const blindOnly =
    !admin && !accounts && duties.length > 0 && duties.every((d) => d.duty === 'Counter');
  options.alternate = options.item;
  if (admin || accounts) {
    options.rootStay = await tx.$queryRaw<
      Choice[]
    >`select s.id,concat('Room ',r.number,' · ',s."folioRef") name from room_stays s join rooms r on r.id=s."roomId" where r."propertyId"=${p} and s."folioGroupId" is null and s.source='local_ledger' order by s."checkedInAt" desc`;
  }
  const correction = (key: 'request' | 'review' | 'post', loc?: string | null) =>
    !blindOnly &&
    stock &&
    (admin ||
      !!user.grants?.some(
        (g) =>
          g.propertyId === p &&
          (!loc || !g.outletId || g.outletId === loc) &&
          g.tasks.some((t) => t === 'correction.' + key),
      ));
  const roomRight = (key: string, loc?: string | null) =>
    !blindOnly &&
    stock &&
    (admin ||
      !!user.grants?.some(
        (g) =>
          g.propertyId === p &&
          (!loc || !g.outletId || g.outletId === loc) &&
          g.tasks.some((t) => t === 'roomstock.' + key),
      ));
  const forms = Object.keys(requestForms).filter(
    (k) =>
      admin ||
      (supplyActions.includes(k) && roomRight(k === 'VoidMinibar' ? 'void' : 'issue')) ||
      (k === 'Adjustment' && correction('request')) ||
      (stock &&
        ['Count', 'Transfer', 'Shipment', 'Loss', 'Pour', 'Incident', 'Handover'].includes(k)) ||
      (accounts &&
        [
          'Payment',
          'Subscribe',
          'Petty',
          'VendorReturn',
          'VendorBalance',
          'Entry',
          'ClosePeriod',
          'ReopenPeriod',
          'Account',
        ].includes(k)) ||
      (keeper && ['Opening', 'Intake'].includes(k)) ||
      (duties.some((d) => ['Custodian', 'Storekeeper', 'Store manager'].includes(d.duty)) &&
        ['Custody', 'Roster', 'UsageShift', 'BottleRound', 'AcknowledgeRisk'].includes(k)) ||
      (accounts &&
        [
          ...financial26,
          'MatchBank',
          'BankBatch',
          'DepositTill',
          'PostStay',
          'StatementCase',
          'CostSheet',
          'OpeningLedger',
          'Closing25',
          'Briefing',
        ].includes(k)) ||
      (manager && k === 'Stocktake') ||
      (procurement && k === 'Order'),
  );
  return {
    roomRight,
    correction,
    configured: await configured(tx, p, ['Stores', 'Purchasing']),
    delegatedApproval: !!authority(user, p),
    executive:
      !user.lockedStation &&
      !user.mcpGrantId &&
      !!user.familyId &&
      !!user.mfaAt &&
      (global('group_admin') || (global('director') && global('property_admin'))),
    staffId: user.id,
    admin,
    duties,
    stock,
    accounts,
    scope,
    options,
    property,
    today,
    products,
    rules,
    list,
    locations,
    settings,
    policy: policy?.data,
    blindOnly,
    forms: blindOnly ? [] : forms,
  };
}
type Context = Awaited<ReturnType<typeof context>>;

function formKeys(c: Context, k: string) {
  return requestForms[k].map((key) =>
    c.scope && ['Transfer', 'Shipment'].includes(k) && key === 'source' ? 'fromStore' : key,
  );
}
type Line = {
  item: string;
  sku: string;
  qty: number;
  cost?: number;
  lot?: string;
  expires?: string;
  sent?: number;
  received?: number;
  billed?: number;
  revision?: number;
  unit?: string;
};
const controls: Record<string, string[]> = {
  Controls: ['source', 'tolerance', 'valueLimit', 'pourLimit', 'lead', 'buffer', 'note'],
  Cycle: ['source', 'cadence', 'note'],
  Supply: ['source', 'destination', 'cadence', 'note'],
  BuyPlan: ['source', 'supplier', 'budget', 'cadence', 'note'],
  Isolate: ['source', 'item', 'lot', 'note'],
  RoomTask: ['source', 'task', 'room', 'due', 'note'],
  Zone: ['source', 'item', 'zone', 'bin', 'sequence', 'note'],
  Simulation: ['source', 'item', 'cost', 'total', 'qty', 'note'],
  Depreciate: ['source', 'asset', 'cost', 'months', 'note'],
  CashCount: ['source', 'actual', 'note'],
  CostSheet: ['lines', 'note'],
  RouteStock: ['source', 'lines', 'note'],
  Recall: ['item', 'lot', 'note'],
  Seal: ['source', 'note'],
  Handover: ['source', 'signature', 'note'],
  VendorReturn: ['bill', 'lines', 'credit', 'note'],
  Petty: ['source', 'flow', 'total', 'credit', 'note'],
  Restock: ['source', 'destination', 'note'],
  Linen: ['source', 'destination', 'lines', 'stage', 'note'],
  Asset: ['source', 'name', 'tag', 'room', 'due', 'note'],
  ServiceAsset: ['source', 'asset', 'room', 'due', 'note'],
  Par: ['item', 'source', 'room', 'target', 'note'],
  RoomIssue: ['source', 'item', 'qty', 'room', 'note'],
  RoomReturn: ['source', 'originalStock', 'qty', 'note'],
  RoomDamage: ['source', 'originalStock', 'qty', 'note'],
  VoidMinibar: ['source', 'originalStock', 'note'],
  GuestCharge: ['source', 'stay', 'lines', 'total', 'credit', 'note'],
  Minibar: ['source', 'room', 'lines', 'note'],
  Limit: ['source', 'limit', 'note'],
  Target: ['item', 'goal', 'note'],
};
Object.assign(fields, {
  zone: 'Zone or aisle',
  originalStock: 'Original ST number (for example ST-123)',
  sequence: 'Pick order',
  cadence: 'Repeat',
  task: 'Work type',
  lead: 'Supplier lead time in days',
  buffer: 'Safety stock in days',
  valueLimit: 'Recount above this value in whole currency units (0 disables)',
  pourLimit: 'Loose volume tolerance in base units (0 uses count policy)',
  months: 'Useful life in months',
  tolerance: 'Allowed invoice difference in basis points (100 = 1%, maximum 500)',
  stay: 'Active local room folio',
  goal: 'Target gross margin (%)',
  stage: 'Laundry stage',
  tag: 'Unique asset tag',
  asset: 'Equipment',
  flow: 'Cash movement',
});
numeric.add('goal');
for (const k of ['lead', 'buffer', 'valueLimit', 'pourLimit', 'months', 'tolerance', 'sequence'])
  numeric.add(k);
Object.assign(commandNames, {
  Controls: 'Set receiving and variance limits',
  Cycle: 'Schedule cycle counts',
  Supply: 'Schedule replenishment requests',
  BuyPlan: 'Schedule supplier purchase requests',
  RoomTask: 'Create a room work order',
  Isolate: 'Isolate one lot',
  Dispose: 'Dispose of isolated units',
  ResolveTask: 'Complete work order',
  CashCount: 'Reconcile petty cash (minor units)',
  Depreciate: 'Register depreciation schedule',
  Zone: 'Set warehouse picking sequence',
  Simulation: 'Model unit cost, selling price and volume',
  CostSheet: 'Update cost prices in bulk',
  RouteStock: 'Assign outlet stock source',
  Recall: 'Quarantine a batch across locations',
  Seal: 'Lock stock until local midnight',
  Handover: 'Sign shift handover',
  VendorReturn: 'Return invoiced goods and apply credit',
  Petty: 'Petty cash voucher',
  Restock: 'Prepare replenishment request',
  Linen: 'Send or receive linen',
  Asset: 'Register equipment',
  ServiceAsset: 'Record service and custody',
  Par: 'Set room amenity standard',
  RoomIssue: 'Issue non-sale supplies to a room',
  RoomReturn: 'Return unused room supplies',
  RoomDamage: 'Record damage to issued room supplies',
  VoidMinibar: 'Void an uncollected minibar charge and restock',
  GuestCharge: 'Post minibar stock and charge room',
  Minibar: 'Record minibar consumption',
  Limit: 'Set location PO limit',
  Target: 'Set product margin target',
  Lift: 'Release quarantine',
  ConfirmUse: 'Confirm guest bill reference',
  Amend: 'Replace purchase lines',
  ShortClose: 'Close outstanding quantities',
  SignOff: 'Accept handover',
});
Object.assign(actions, {
  Dispose: ['reason'],
  ResolveTask: ['note'],
  Lift: ['reason'],
  ConfirmUse: ['credit', 'note'],
  Amend: ['lines', 'note'],
  ShortClose: ['reason'],
  SignOff: ['signature', 'note'],
});
function controlAccess(c: Context, d: Doc, who: string): string[] | undefined {
  const owner = who === d.author;

  if (
    ['Order', 'Purchase'].includes(d.kind) &&
    d.state === 'Requested' &&
    !owner &&
    secondReview(c, d)
  ) {
    if (d.data.endorser) return c.admin && d.data.endorser !== who ? ['Approve', 'Reject'] : [];
    return c.admin || c.accounts || permissions(c, d, who)?.includes('Approve')
      ? ['Endorse', 'Reject']
      : [];
  }
  if (
    d.kind === 'Order' &&
    d.state === 'Ordered' &&
    !d.data.expectedDate &&
    canAt(c, d.source, 'Procurement', 'Store manager')
  )
    return [
      'Acknowledge',
      ...(c.admin && !d.data.deliveryStatus ? ['EmailOrder'] : []),
      ...(permissions(c, d, who) || []),
    ];
  if (d.kind === 'Order' && d.state === 'Requested' && owner) return ['Amend', 'Cancel'];
  if (d.kind === 'Order' && d.state === 'Part received' && c.admin && !owner)
    return [...(permissions(c, d, who) || []), 'ShortClose'];
  if (!Object.hasOwn(controls, d.kind)) return;
  if (supplyActions.includes(d.kind) && d.state === 'Requested')
    return owner ? ['Cancel'] : c.roomRight('review', d.source) ? ['Approve', 'Reject'] : [];
  if (d.kind === 'Roster') {
    if (d.state === 'On shift') return owner ? ['EndRoster'] : c.admin ? ['Cancel'] : [];
    if (d.state === 'Review roster')
      return !owner && canAt(c, d.source, 'Store manager') ? ['ReviewRoster'] : [];
  }
  if (d.kind === 'Custody') {
    if (d.state === 'On shift') return owner ? ['CloseShift'] : c.admin ? ['Cancel'] : [];
    if (['Review shift', 'Investigate shift'].includes(d.state))
      return !owner && canAt(c, d.source, 'Store manager') ? ['ResolveShift'] : [];
  }
  if (d.state === 'In custody') return c.admin && !owner ? ['Collect'] : [];
  if (d.state === 'At laundry') return c.admin && !owner ? ['InspectLaundry'] : [];
  if (d.state === 'Laundry discrepancy')
    return c.admin && d.data.inspector !== who ? ['ResolveLaundry'] : [];
  if (d.state === 'Isolated') return c.admin && !owner ? ['Lift', 'Dispose'] : [];
  if (d.kind === 'RoomTask' && d.state === 'Open')
    return c.admin && !owner ? ['ResolveTask'] : owner ? ['Cancel'] : [];
  if (d.state === 'Quarantined') return c.admin && !owner ? ['Lift'] : [];
  if (d.state === 'Awaiting bill') return (c.admin || c.accounts) && !owner ? ['ConfirmUse'] : [];
  if (d.state !== 'Requested') return [];
  if (owner) return ['Cancel'];
  if (d.kind === 'StatementCase') return c.admin || c.accounts ? ['ResolveBank', 'Reject'] : [];
  if (d.kind === 'Certificate') return c.admin ? ['Countersign', 'Reject'] : [];
  if (d.kind === 'Handover')
    return c.stock && (!c.scope || c.scope.has(d.source!)) ? ['SignOff', 'Reject'] : [];
  return c.admin || (c.accounts && ['Petty', 'VendorReturn'].includes(d.kind))
    ? ['Approve', 'Reject']
    : [];
}
async function authorizeCost(tx: Tx, p: string, loc: string, amount: number) {
  const [cap] = await tx.$queryRaw<
    { cap: number }[]
  >`select (data->>'limit')::int cap from store_documents where property_id=${p} and kind='Limit' and source=${loc} and state='Closed' order by updated desc limit 1`;
  check(!cap || amount <= cap.cap * 100, 'Above approved location limit');
}
// After sign-off, additional stock must use a receipt or an audited adjustment.
async function checkOpeningWindow(tx: Tx, p: string) {
  await tx.$queryRaw`select 1 from pg_advisory_xact_lock(hashtextextended(${'hotel-controls/' + p},0))`;
  const [activation] = await tx.$queryRaw<
    unknown[]
  >`select 1 from hotel_controls where property_id=${p} and kind='Rollout' and code='activate'`;
  check(!activation, 'Opening is certified. Use an approved receipt or correction.');
}
async function stockSnapshot(tx: Tx, p: string, loc: string) {
  const lines = await tx.$queryRaw<
    { sku: string; qty: number; revision: number; reserved: number }[]
  >`select i.sku,b."onHand" qty,b.revision,b.reserved from stock_balances b join menu_items i on i.id=b."menuItemId" where b."propertyId"=${p} and b."locationKey"=${loc} order by i.id for update of b`;
  check(lines.length, 'No opening balances here');
  return lines;
}
const supplyActions = ['RoomIssue', 'RoomReturn', 'RoomDamage', 'VoidMinibar'];
async function mappings(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    { text: string }[]
  >`select (data->>'json')::jsonb->>'mappings' as text from hotel_controls where property_id=${p} and kind='GuestPolicy' and code='supplies'`;
  return supplyRows(row?.text || '');
}
async function minibarMapping(tx: Tx, p: string, d: Doc) {
  const rows = await mappings(tx, p);
  if (!rows.length) {
    check(!d.data.centre, 'Review changed minibar mappings');
    return;
  }
  const centres = lineList(d)
    .map((l) => {
      const match = rows.find((x) => x[0] === l.sku && x[1] === d.source && x[2] === 'Minibar');
      check(match, 'Choose approved minibar stock only');
      return match[3];
    })
    .join(', ');
  check(!d.data.centre || d.data.centre === centres, 'Review changed minibar mappings');
  d.data.centre = centres;
}
// Restore the original journal price and the exact batches consumed by this movement.
async function restoreIssue(
  tx: Tx,
  p: string,
  user: string,
  loc: string,
  item: string,
  key: string,
  qty: number,
  prior: number,
  d: Doc,
) {
  const [m] = await tx.$queryRaw<
    { id: string; price: string }[]
  >`select m.id,j.unit::text price from stock_movements m join store_journal j on j.movement=m.id where m."propertyId"=${p} and m."eventKey"=${key} and m.kind='department_issue' and j.location=${loc} and j.item=${item} and -m.quantity>=${qty + prior}`;
  check(m, 'Missing original stock issue');
  await tx.$queryRaw`select set_config('hotelqr.unit_price',${m.price},true)`;
  await movement(
    tx,
    p,
    user,
    item,
    loc,
    qty,
    'department_issue',
    'restore/' + d.id + '/' + m.id,
    d.ref + ' · ' + d.data.originalStock,
  );
  await tx.$queryRaw`select set_config('hotelqr.unit_price','',true)`;
  const lots = await tx.$queryRaw<
    { id: string; n: number }[]
  >`select l.id,a.quantity n from sku_lot_moves a join sku_lots l on l.id=a.batch where a.movement=${m.id} order by l.expires nulls last,l.created,l.id for update of l`;
  for (const lot of lots) {
    const n = Math.min(qty, Math.max(0, lot.n - prior));
    prior = Math.max(0, prior - lot.n);
    if (n) await tx.$executeRaw`update sku_lots set remaining=remaining+${n} where id=${lot.id}`;
    qty -= n;
  }
}
async function supply(tx: Tx, p: string, c: Context, d: Doc, user?: string) {
  const v = d.data,
    loc = d.source!,
    k = d.kind;
  if (k === 'RoomIssue') {
    const i = c.products.find((x) => x.id === d.item);
    const match = (await mappings(tx, p)).find(
      (x) => x[0] === i?.sku && x[1] === loc && x[2] !== 'Minibar',
    );
    check(
      i?.stockTracked &&
        match &&
        (await tx.room.findFirst({ where: { propertyId: p, number: v.room } })),
      'Choose a hotel room and mapped non-sale stock',
    );
    check(
      !user || (v.centre === match[3] && v.category === match[2] && v.unit === i.stockUnit),
      'Review changed supply mapping',
    );
    v.category = match[2];
    v.centre = match[3];
    v.unit = i.stockUnit;
    if (!user) return;
    await movement(
      tx,
      p,
      user,
      i.id,
      loc,
      -units(v.qty),
      'department_issue',
      'room/' + d.id,
      d.ref + ' · ' + v.room + ' · ' + v.centre,
    );
    const [entry] = await tx.$queryRaw<
      { price: string }[]
    >`select j.unit::text price from store_journal j join stock_movements m on m.id=j.movement where m."eventKey"=${'room/' + d.id}`;
    check(+entry?.price > 0, 'Confirm stock cost before issue');
    v.unitMinor = entry.price;
  } else {
    const voiding = k === 'VoidMinibar';
    const [orig] = await tx.$queryRaw<
      Doc[]
    >`select * from store_documents where property_id=${p} and source=${loc} and kind=${voiding ? 'GuestCharge' : 'RoomIssue'} and state='Closed' and 'ST-'||number=upper(${v.originalStock}) for update`;
    check(orig, 'Check original approved ST reference and location');
    const o = orig.data;
    v.originalStock = v.originalStock.toUpperCase();
    v.originalId = orig.id;
    v.room = o.room;
    v.centre = o.centre || 'Minibar';
    const [past] = await tx.$queryRaw<
      { n: number }[]
    >`select coalesce(sum(coalesce((data->>'qty')::int,1)),0)::int n from store_documents where property_id=${p} and state='Closed' and data->>'originalId'=${orig.id} and kind in ('VoidMinibar','RoomReturn','RoomDamage')`;
    if (voiding) {
      check(!past.n && o.stockKey, 'Already reversed or no linked stock movement');
      await tx.$queryRaw`select id from room_stays where id in (${o.stay},${o.folio}) order by id for update`;
      const stay = await tx.roomStay.findFirst({
        where: {
          id: o.stay,
          checkedOutAt: null,
          canCharge: true,
          source: 'local_ledger',
          room: { propertyId: p, number: o.room },
        },
      });
      check(stay && (stay.folioGroupId || stay.id) === o.folio, 'Stay changed');
      const root = await tx.roomStay.findFirstOrThrow({
        where: { id: o.folio, room: { propertyId: p } },
      });
      const old = stayStatement.parse(root.stayCharges),
        amount = money(o.total);
      check(
        old.revision === +o.statementRevision + 1 &&
          old.other >= amount &&
          old.currency === c.property.baseCurrency &&
          old.paid <= old.accommodation + old.other - amount,
        'Review changed or settled room bill',
      );
      v.total = o.total;
      v.receipt = o.receipt;
      v.lines = o.lines;
      if (!user) return;
      for (const l of lineList(orig))
        await restoreIssue(tx, p, user, loc, l.item, o.stockKey + l.item, l.qty, 0, d);
      const after = stayStatement.parse({
        ...old,
        other: old.other - amount,
        revision: old.revision + 1,
      });
      await tx.roomStay.update({ where: { id: o.folio }, data: { stayCharges: after } });
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: user,
          actorType: 'staff',
          targetType: 'room_stay',
          targetId: o.folio,
          action: 'store.minibar.void',
          after: { document: d.id, original: orig.id, amount, revision: after.revision },
        },
      });
      return;
    }
    check(units(v.qty) + past.n <= +o.qty, 'Exceeds outstanding issued quantity');
    d.item = orig.item;
    v.category = o.category;
    v.unitMinor = o.unitMinor;
    if (!user) return;
    // Damage is already out of stock. Only unused returns go back on the shelf.
    if (k === 'RoomReturn')
      await restoreIssue(tx, p, user, loc, orig.item!, 'room/' + orig.id, +v.qty, past.n, d);
  }
  v.costImpact =
    c.property.baseCurrency +
    ' ' +
    (
      ((k === 'RoomDamage' ? 0 : k === 'RoomReturn' ? -1 : 1) * +v.qty * +v.unitMinor) /
      100
    ).toFixed(2);
}

async function requestControl(tx: Tx, p: string, c: Context, d: Doc) {
  const v = d.data,
    loc = d.source!,
    k = d.kind;
  d.state = 'Requested';
  if (supplyActions.includes(k)) {
    if (!c.roomRight(k === 'VoidMinibar' ? 'void' : 'issue', loc)) throw new ForbiddenException();
    await supply(tx, p, c, d);
  }
  if (Object.hasOwn(workflows27, k)) await controls27(tx, p, c, d);
  if (Object.hasOwn(workflows26, k)) await request26(tx, p, c, d);
  if (Object.hasOwn(workflows25, k)) await prepare25(tx, p, c, d);
  if (Object.hasOwn(workflows24, k)) await request24(tx, p, c, d);
  if (Object.hasOwn(workflows23, k)) await request23(tx, p, c, d);
  if (Object.hasOwn(workflows22, k)) await extraRequest(tx, p, c, d);
  if (k === 'Controls')
    check(
      +v.lead <= 365 && +v.buffer <= 365 && +v.tolerance <= 500,
      'Use at most 365 days and 500 basis points',
    );
  if (k === 'Supply') check(loc !== d.destination, 'Choose another destination');
  if (k === 'Depreciate') check(+v.months <= 600, 'Choose up to 600 months');
  if (k === 'RoomTask') d.state = 'Open';
  if (k === 'Simulation') {
    d.state = 'Closed';
    const price = money(v.total),
      cost = money(v.cost);
    check(Number.isSafeInteger((price - cost) * +v.qty), 'Reduce the volume');
    v.result =
      'Gross margin ' +
      ((100 * (price - cost)) / price).toFixed(2) +
      '% · Gross profit ' +
      c.property.baseCurrency +
      ' ' +
      (((price - cost) * +v.qty) / 100).toFixed(2);
  }
  if (k === 'Isolate') {
    const found = await tx.$queryRaw<
      { id: string; balance: string; remaining: number; reserved: number }[]
    >`select l.id,b.id as balance,l.remaining,b.reserved from sku_lots l join stock_balances b on b.id=l.balance_id where l.property_id=${p} and b."locationKey"=${loc} and b."menuItemId"=${d.item} and l.lot=${v.lot} and l.remaining>0 for update of b,l`;
    check(
      found.length === 1 && !found[0].reserved,
      'Choose one unambiguous lot with no open reservations',
    );
    const lot = found[0];
    v.batch = lot.id;
    v.balance = lot.balance;
    v.units = String(lot.remaining);
    d.state = 'Isolated';
    await tx.stockBalance.update({
      where: { id: lot.balance },
      data: { revision: { increment: 1 } },
    });
  }
  if (k === 'Target') check(+v.goal < 100, 'Choose a margin from 1 to 99 percent');
  if (k === 'Seal' || k === 'Handover') {
    const balances = await stockSnapshot(tx, p, loc);
    v.day = c.today;
    v.snapshot = JSON.stringify(balances);
    v.quantities = balances.map((l) => l.sku + ' × ' + l.qty).join('\n');
  }
  if (k === 'Recall') {
    const held = await tx.$queryRaw<
      { id: string; reserved: number }[]
    >`select b.id,b.reserved from sku_lots l join stock_balances b on l.balance_id=b.id where l.property_id=${p} and b."menuItemId"=${d.item} and l.lot=${v.lot} and l.remaining>0 for update of b`;
    check(held.length, 'No remaining lots with this code');
    check(
      held.every((l) => !l.reserved),
      'Resolve open stock reservations before quarantine',
    );
    d.state = 'Quarantined';
    v.affected = String(held.length);
  }
  if (k === 'Restock') {
    check(loc !== d.destination, 'Choose another destination');
    const needs = await tx.$queryRaw<
      { sku: string; units: number }[]
    >`select i.sku, (ceil((r.target-coalesce(b."onHand"-b.reserved,0))::numeric/r.pack)*r.pack)::int units from store_rules r join menu_items i on i.id=r.item left join stock_balances b on b."menuItemId"=r.item and b."locationKey"=r.location where r.property_id=${p} and r.location=${d.destination} and i."stockTracked" and coalesce(b."onHand"-b.reserved,0)<=r.minimum and r.target>coalesce(b."onHand"-b.reserved,0)`;
    check(needs.length, 'No items below the reorder point');
    check(
      !c.list.some(
        (x) =>
          x.kind === 'Shipment' && x.destination === d.destination && !terminal.includes(x.state),
      ),
      'Resolve existing requisitions first',
    );
    v.lines = needs.map((x) => x.sku + ',' + x.units).join('\n');
    d.kind = 'Shipment';
    await register(tx, p, c, d);
    return;
  }
  if (k === 'Linen') {
    d.kind = 'Shipment';
    await register(tx, p, c, d);
    return;
  }
  if (k === 'VendorReturn') {
    const [bill] = await tx.$queryRaw<
      { source: string; supplier: string; invoice: string; rows: Line[]; prices: Line[] }[]
    >`select d.source,f.supplier,f.invoice,f.rows,(d.data->>'lineItems')::jsonb prices from store_finance f join store_documents d on f.document=d.id where f.property_id=${p} and f.expense=${v.bill}`;
    check(bill, 'Choose a posted invoice');
    d.source = bill.source;
    v.supplier = bill.supplier;
    v.invoice = bill.invoice;
    const lines = parseLines(c, v.lines, k);
    let total = 0;
    for (const l of lines) {
      const line = bill.rows.find((i) => i.item === l.item),
        cost = bill.prices.find((i) => i.item === l.item)?.cost;
      check(line && cost && l.qty <= line.qty, 'Wrong invoice quantity or product');
      total += l.qty * cost;
      l.cost = cost;
    }
    check(total <= 2147483647, 'Return too large');
    v.total = (total / 100).toFixed(2);
    v.lineItems = JSON.stringify(lines);
    v.lines = readable(lines, c);
  }
  if (k === 'GuestCharge') {
    const stay = await tx.roomStay.findFirstOrThrow({
      where: {
        id: v.stay,
        room: { propertyId: p },
        canCharge: true,
        source: 'local_ledger',
        checkedOutAt: null,
      },
      include: { room: true },
    });
    v.room = stay.room.number;
    v.folio = stay.folioGroupId || stay.id;
    const first = await tx.roomStay.findFirstOrThrow({
      where: { id: v.folio, room: { propertyId: p } },
    });
    v.statementRevision = String(
      first.stayCharges ? stayStatement.parse(first.stayCharges).revision : 0,
    );
  }
  if (['CostSheet', 'RouteStock', 'Minibar', 'GuestCharge'].includes(k)) {
    const lines = parseLines(c, v.lines, k === 'CostSheet' ? 'Offer' : k);
    for (const l of lines) {
      const product = c.products.find((o) => o.id === l.item)!;
      if (k === 'CostSheet') check(l.qty === 1, 'Use SKU,1,unit cost for each product');
      else check(product.stockTracked, 'Open stock first for ' + l.sku);
      l.revision = product.revision;
    }
    v.lineItems = JSON.stringify(lines);
    v.lines = readable(lines, c);
    if (k === 'Minibar' || k === 'GuestCharge') await minibarMapping(tx, p, d);
  }
}
async function postControl(tx: Tx, p: string, c: Context, d: Doc, user: string, b: Command) {
  const v = d.data,
    k = d.kind,
    loc = d.source!,
    x = b.values,
    a = b.action;
  if (a === 'Reject' || a === 'Cancel') {
    if (['CaseFile', 'CountZone'].includes(k))
      await tx.$executeRaw`update store_cases25 set closed=now() where document=${d.id}`;
    d.state = a === 'Reject' ? 'Rejected' : 'Cancelled';
    v.decision = x.reason;
    return;
  }
  d.state = 'Closed';
  v.approver = user;
  if (supplyActions.includes(k)) return supply(tx, p, c, d, user);
  if ((k === 'Minibar' || k === 'GuestCharge') && a === 'Approve') {
    await minibarMapping(tx, p, d);
    v.stockKey = 'stock-doc:' + b.request;
  }
  if (Object.hasOwn(workflows27, k)) await controls27(tx, p, c, d, b);
  if (a === 'RequestRecount') {
    const bal = await shiftBalance(tx, p, d);
    check(!v.firstReport, 'A second recount requires a separate investigation');
    v.firstReport = v.report;
    v.recountReason = x.reason;
    v.originalCounters = v.counters;
    v.startRevision = String(bal.rev);
    v.binOptions = JSON.stringify(names26(v.bins, /,/, 2, 60));
    delete v.report;
    delete v.gap;
    delete v.counters;
    delete v.approver;
    await tx.$executeRaw`update store_bins26 set staff=null,quantity=null,submitted=null where property_id=${p} and document=${d.id}`;
    d.state = 'Counting bins';
    return;
  }
  if (a === 'ContinueBottle') {
    check(
      !c.list.some(
        (r) =>
          r.kind === 'BottleRound' &&
          r.source === loc &&
          r.item === d.item &&
          r.data.tag === v.tag &&
          r.created > d.created &&
          r.state !== 'Cancelled',
      ),
      'Use the latest signed register',
    );
    const next = randomUUID();
    await openDoc(tx, p, c, {
      ...d,
      id: next,
      ref: '',
      author: user,
      revision: 1,
      data: {
        item: d.item!,
        source: loc,
        tag: v.tag,
        alternate: v.alternate,
        capacity: v.capacity,
        measure: v.measure,
        count: v.actual,
        note: 'From ' + d.ref + ' · ' + x.note,
        signature: x.signature,
      },
    });
    v.nextRound = next;
    return;
  }
  if (Object.hasOwn(workflows26, k)) await apply26(tx, p, c, d, b);
  if (Object.hasOwn(workflows25, k)) await apply25(tx, p, c, d, b);
  if (Object.hasOwn(workflows24, k)) await post24(tx, p, c, d, b, user);
  if (Object.hasOwn(workflows23, k)) await post23(tx, p, c, d, b, user);
  if (Object.hasOwn(workflows22, k)) await postExtra(tx, p, c, d, b, user);
  if (k === 'GuestCharge') {
    await tx.$queryRaw`select id from room_stays where id in (${v.stay},${v.folio}) order by id for update`;
    const stay = await tx.roomStay.findFirst({
      where: {
        id: v.stay,
        checkedOutAt: null,
        canCharge: true,
        source: 'local_ledger',
        room: { propertyId: p, number: v.room },
      },
    });
    check(
      stay && (stay.folioGroupId || stay.id) === v.folio,
      'The guest stay changed or room charges are disabled',
    );
    const first = await tx.roomStay.findFirstOrThrow({
      where: { id: v.folio, room: { propertyId: p } },
    });
    const old = first.stayCharges
      ? stayStatement.parse(first.stayCharges)
      : { revision: 0, other: 0, accommodation: 0, paid: 0, currency: c.property.baseCurrency };
    check(
      old.revision === +v.statementRevision && old.currency === c.property.baseCurrency,
      'Room bill changed. Reject and review again',
    );
    check(
      !(
        await tx.$queryRaw<
          unknown[]
        >`select id from store_documents where property_id=${p} and kind='GuestCharge' and state='Closed' and lower(data->>'credit')=lower(${v.credit})`
      ).length,
      'Already charged this reference',
    );
    check(old.other + money(v.total) <= 2147483647, 'Charge exceeds limit');
    const after = stayStatement.parse({
      ...old,
      other: old.other + money(v.total),
      revision: old.revision + 1,
    });
    await tx.roomStay.update({ where: { id: first.id }, data: { stayCharges: after } });
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: user,
        actorType: 'staff',
        targetType: 'room_stay',
        targetId: first.id,
        action: 'store.minibar.charge',
        after: { document: d.id, amount: money(v.total), revision: after.revision },
      },
    });
    v.receipt = v.credit + ' · ' + stay.folioRef;
  }
  if (k === 'Isolate') {
    check(
      await tx.$executeRaw`delete from store_isolated where document=${d.id} and property_id=${p}`,
      'Hold no longer active',
    );
    if (a === 'Dispose') {
      await tx.$queryRaw`select set_config('hotelqr.dispose_lot',${v.batch},true)`;
      await movement(
        tx,
        p,
        user,
        d.item!,
        loc,
        -units(v.units),
        'waste',
        'isolate:' + d.id,
        d.ref + ' · ' + x.reason,
      );
      await tx.$queryRaw`select set_config('hotelqr.dispose_lot','',true)`;
    }
    v.resolution = a + ' · ' + x.reason;
    return;
  }
  if (k === 'RoomTask') v.resolution = x.note;
  if (
    [
      'ApprovalRule',
      'Capacity',
      'CarePlan',
      'AutoDep',
      'Controls',
      'Supply',
      'Cycle',
      'BuyPlan',
      'Zone',
      'Depreciate',
    ].includes(k)
  ) {
    const kind =
      k === 'Zone'
        ? k + ':' + d.item
        : ['Depreciate', 'CarePlan', 'AutoDep'].includes(k)
          ? k + ':' + v.asset
          : k;
    const date = v.cadence && v.cadence !== 'Off' ? c.today : null;
    if (k === 'Depreciate' || k === 'CarePlan' || k === 'AutoDep') {
      const [asset] = await tx.$queryRaw<
        { id: string }[]
      >`select id from store_documents where property_id=${p} and source=${loc} and kind='Asset' and id=${v.asset} and state='Closed'`;
      check(asset, 'Use the location where the equipment is registered');
      v.start = c.today;
    }
    await tx.$executeRaw`insert into store_settings21(property_id,location,kind,data,document,next_run) values(${p},${loc},${kind},${JSON.stringify(v)}::jsonb,${d.id},${date}::date) on conflict(property_id,location,kind) do update set data=excluded.data,document=excluded.document,next_run=excluded.next_run,result=null`;
  }
  if (k === 'CashCount') {
    const [sum] = await tx.$queryRaw<
      { amount: string }[]
    >`select coalesce(sum((data->>'total')::numeric*100*case when data->>'flow'='Fund' then 1 else -1 end),0)::text amount from store_documents where property_id=${p} and source=${loc} and kind='Petty' and state='Closed'`;
    v.variance = String(+v.actual - Number(sum.amount));
  }
  if (a === 'Lift') {
    await tx.$executeRaw`delete from store_holds where property_id=${p} and document=${d.id}`;
    v.resolution = x.reason;
    return;
  }
  if (a === 'ConfirmUse') {
    v.receipt = x.credit;
    v.confirmation = x.note;
    return;
  }
  if (k === 'Handover') {
    v.acceptedBy = x.signature;
    v.acceptance = x.note;
    v.atAcceptance = JSON.stringify(await stockSnapshot(tx, p, loc));
  }
  if (k === 'Seal') {
    check(v.day === c.today, 'Request a new closing snapshot today');
    const balances = await stockSnapshot(tx, p, loc);
    check(
      balances.every((l) => !l.reserved) && JSON.stringify(balances) === v.snapshot,
      'Stock changed or reserved. Reject and restart close',
    );
    const [active] = await tx.$queryRaw<
      { n: number }[]
    >`select count(*)::int n from store_sessions where property_id=${p} and location=${loc} and closed_at is null`;
    check(!active.n, 'Complete or cancel the count first');
    check(
      await tx.$executeRaw`insert into store_periods values(${p},${loc},${c.today}::date,${d.id},${v.snapshot}::jsonb) on conflict do nothing`,
      'Already closed',
    );
  }
  if (k === 'Asset') {
    check(
      !(
        await tx.$queryRaw<
          unknown[]
        >`select id from store_documents where property_id=${p} and kind='Asset' and state='Closed' and lower(data->>'tag')=lower(${v.tag})`
      ).length,
      'Duplicate equipment tag',
    );
  }
  if (k === 'ServiceAsset') {
    const [asset] = await tx.$queryRaw<
      { source: string; tag: string }[]
    >`select source,data->>'tag' tag from store_documents where property_id=${p} and id=${v.asset} and kind='Asset' and state='Closed'`;
    check(asset, 'Unknown equipment');
    v.tag = asset.tag;
  }
  if (k === 'Petty') {
    const [history] = await tx.$queryRaw<
      { value: string; duplicate: boolean }[]
    >`select coalesce(sum((data->>'total')::numeric * case when data->>'flow'='Fund' then 1 else -1 end),0)::text value,bool_or(lower(data->>'credit')=lower(${v.credit})) duplicate from store_documents where property_id=${p} and state='Closed' and kind='Petty' and source=${loc}`;
    check(!history.duplicate, 'Duplicate petty cash reference');
    const remaining =
      Math.round(+history.value * 100) + (v.flow === 'Fund' ? 1 : -1) * money(v.total);
    check(remaining >= 0, 'Insufficient petty cash');
    v.remaining = (remaining / 100).toFixed(2);
  }
  if (k === 'VendorReturn') {
    const [bill] = await tx.$queryRaw<
      { rows: Line[] }[]
    >`select rows from store_finance where property_id=${p} and expense=${v.bill} for update`;
    check(bill, 'Unknown invoice');
    const past = await tx.$queryRaw<
      { data: Values }[]
    >`select data from store_documents where property_id=${p} and kind='VendorReturn' and state='Closed' and data->>'bill'=${v.bill}`;
    check(
      !past.some((r) => r.data.credit.toUpperCase() === v.credit.toUpperCase()),
      'Credit already applied',
    );
    for (const l of lineList(d)) {
      const used = past
        .flatMap((r) => JSON.parse(r.data.lineItems) as Line[])
        .filter((i) => i.item === l.item)
        .reduce((n, i) => n + i.qty, 0);
      check(
        used + l.qty <= (bill.rows.find((i) => i.item === l.item)?.qty || 0),
        'Exceeds invoice units',
      );
    }
    check(
      await tx.$executeRaw`update store_finance set credited=credited+${money(v.total)} where property_id=${p} and expense=${v.bill} and amount-paid-credited>=${money(v.total)}`,
      'Exceeds outstanding invoice',
    );
  }
  for (const l of lineList(d)) {
    if (k === 'CostSheet') {
      const saved = await tx.menuItem.updateMany({
        where: { id: l.item, propertyId: p, revision: l.revision },
        data: { costPriceMinor: l.cost, revision: { increment: 1 } },
      });
      if (!saved.count) stale();
    } else if (k === 'RouteStock') {
      check(
        l.qty === 1 &&
          c.products.some((i) => i.id === l.item && i.stockTracked && i.revision === l.revision),
        'Use SKU,1 and check product version',
      );
      check(
        await tx.stockBalance.findFirst({
          where: { propertyId: p, menuItemId: l.item, locationKey: loc },
        }),
        'Open stock here first',
      );
      const updated = await tx.outletMenuItem.updateMany({
        where: { menuItemId: l.item, outletId: loc, stockMode: 'shared' },
        data: { stockMode: 'outlet', supplyLocation: null, revision: { increment: 1 } },
      });
      check(updated.count === 1, 'Select an assigned outlet using shared stock');
    } else if (k === 'VendorReturn' || k === 'Minibar' || k === 'GuestCharge') {
      check(
        c.products.some((i) => i.id === l.item && i.stockTracked && i.stockUnit === l.unit),
        'Check item and stock unit',
      );
      await movement(
        tx,
        p,
        user,
        l.item,
        loc,
        -l.qty,
        k === 'VendorReturn' ? 'return' : 'department_issue',
        'stock-doc:' + b.request + l.item,
        d.ref + ' · ' + v.note,
      );
      if (k === 'Minibar') d.state = 'Awaiting bill';
    }
  }
}

const bulk = ['Intake', 'Order', 'Shipment'];
const extra: Record<string, string[]> = {
  Intake: ['source', 'lines', 'note'],
  Order: ['source', 'supplier', 'budget', 'lines', 'note'],
  Shipment: ['source', 'destination', 'lines', 'note'],
  Stocktake: ['source', 'due', 'lock', 'note'],
  Delegate: ['member', 'source', 'duty', 'limit'],
  Subscribe: ['frequency'],
  Bin: ['item', 'source', 'bin', 'note'],
  Pour: ['item', 'source', 'size', 'bottles', 'loose', 'note'],
  Incident: ['source', 'item', 'note'],
  Payment: ['bill', 'total', 'note'],
  Pack: ['item', 'size', 'sku', 'name'],
  Offer: ['supplier', 'lines', 'due', 'note'],
};

export async function counterOnly(tx: Tx, p: string, user: string) {
  const [r] = await tx.$queryRaw<
    { blind: boolean }[]
  >`select bool_and(duty='Counter') blind from store_delegations where property_id=${p} and staff=${user}`;
  return !!r?.blind;
}
const financial26 = [
  'CashAllocation',
  'GuestAdvance',
  'CompanyBill',
  'CompanyReceipt',
  'SpreadCost',
];

const workflows27: Record<string, [string, string[]]> = {
  Conversion: ['Register a nested package', ['item', 'name', 'tag', 'pack', 'note']],
  Certificate: ['Certify stock balances', ['source', 'stage28', 'signature', 'note']],
  StatementCase: ['Investigate unmatched payment', ['source', 'credit', 'total', 'note']],
  OpeningLedger: [
    'Verify opening journal',
    ['source', 'credit', 'lines', 'total', 'signature', 'note'],
  ],
  Classify: ['Classify products', ['category', 'lines', 'note']],
  SupplyRoute: ['Route sales to supplying location', ['source', 'destination', 'lines', 'note']],
  VendorImport: ['Register suppliers in bulk', ['lines', 'note']],
  Loan: [
    'Borrow stock between locations',
    ['source', 'destination', 'item', 'qty', 'due', 'signature', 'note'],
  ],
  PurposeIssue: [
    'Issue complimentary items or staff meals',
    ['source', 'item', 'qty', 'purpose', 'tag', 'signature', 'note'],
  ],
  ServingPlan: [
    'Set bottle and pour standard',
    ['source', 'item', 'capacity', 'measure', 'percent', 'note'],
  ],
  Urgent: [
    'Request emergency stock release',
    ['source', 'destination', 'item', 'qty', 'reason', 'signature'],
  ],
  Escalation: ['Set escalation deadline', ['source', 'threshold', 'note']],
};
Object.assign(actions, {
  ResolveBank: ['signature', 'note'],
  Countersign: ['signature', 'note'],
  ReturnLoan: ['qty', 'signature', 'note'],
  ConfirmLoan: ['signature', 'note'],
  RecallLoan: ['reason'],
  RequestRecount: ['reason'],
  ContinueBottle: ['signature', 'note'],
});
Object.assign(commandNames, {
  ResolveBank: 'Record investigation result',
  Countersign: 'Countersign balances',
  ReturnLoan: 'Return borrowed stock',
  ConfirmLoan: 'Confirm returned units',
  RecallLoan: 'Dispute return',
  RequestRecount: 'Request fresh blind count',
  ContinueBottle: 'Open next bottle shift',
});
function access27(c: Context, d: Doc, who: string) {
  if (d.kind === 'Loan' && ['On loan', 'Awaiting return'].includes(d.state)) {
    if (!c.admin) return [];
    if (d.state === 'On loan') return ['ReturnLoan'];
    return who !== d.data.returnedBy ? ['ConfirmLoan', 'RecallLoan'] : [];
  }
  if (
    d.kind === 'BottleRound' &&
    d.state === 'Closed' &&
    Number(d.data.actual) > 0 &&
    !d.data.nextRound &&
    c.admin
  )
    return ['ContinueBottle'];
  if (
    d.kind === 'BinRound' &&
    d.state === 'Review usage' &&
    !d.data.firstReport &&
    c.admin &&
    who !== d.author &&
    !JSON.parse(d.data.counters || '[]').includes(who)
  )
    return ['ReviewUsage', 'RequestRecount', 'Reject'];
}
async function controls27(tx: Tx, p: string, c: Context, d: Doc, cmd?: Command) {
  const { kind: k, data: v } = d,
    loc = d.source!,
    dest = d.destination!,
    who = c.staffId;
  const post = !!cmd;
  if (k === 'Conversion') {
    const product = c.products.find((i) => i.id === d.item);
    check(product?.stockUnit, 'Select a product with a stock unit');
    const code = v.name.toLowerCase(),
      parent = v.tag.toLowerCase();
    check(
      /^[a-z][a-z0-9_-]{0,25}$/.test(code) &&
        !['base', 'g', 'kg', 'cl', 'l', 'ml', product.stockUnit.toLowerCase(), parent].includes(
          code,
        ),
      'Use a unique pack name, for example carton',
    );
    const defs = await conversionMap(tx, p, product.id, product.stockUnit);
    check(!defs.has(code), 'Package already defined');
    const factor = parent === 'base' ? 1 : defs.get(parent);
    check(factor, 'Enter base or an approved parent pack');
    v.multiplier = String(units(String(factor * units(v.pack)), false, 1000000));
    check(!post || v.baseUnit === product.stockUnit, 'Unit changed. Resubmit the conversion');
    v.baseUnit = product.stockUnit;
    v.conversion = '1 ' + code + ' = ' + v.multiplier + ' ' + v.baseUnit;
  }
  if (k === 'Certificate') {
    const snapshot = await stockSnapshot(tx, p, loc);
    check(
      snapshot.every((b) => !b.reserved),
      'Complete reserved orders first',
    );
    const [pending] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_sessions where property_id=${p} and location=${loc} and closed_at is null`;
    check(!pending, 'Finish the active stock count first');
    const [unpriced] = await tx.$queryRaw<
      unknown[]
    >`select 1 from stock_balances b join menu_items m on m.id=b."menuItemId" where b."propertyId"=${p} and b."locationKey"=${loc} and m."stockTracked" and (coalesce(m."costPriceMinor",0)<=0 or trim(m."stockUnit")='') limit 1`;
    check(!unpriced, 'Complete product costs and stock units first');
    const previous = await tx.$queryRaw<
      { id: string }[]
    >`select document id from store_runs28 where property_id=${p} and location=${loc} order by signed_at desc limit 1`;
    const proof = JSON.stringify({ day: c.today, previous: previous[0]?.id, snapshot });
    if (!post) {
      v.snapshot = proof;
      v.quantities = snapshot.map((b) => b.sku + ' × ' + b.qty).join('\n');
      v.day = c.today;
    } else {
      v.witness = cmd!.values.signature;
      v.review = cmd!.values.note;
      check(proof === v.snapshot, 'Stock or review changed. Reject and resubmit');
      await tx.$executeRaw`insert into store_runs28(document,property_id,location,snapshot) values(${d.id},${p},${loc},${proof}::jsonb)`;
    }
  }
  if (k === 'OpeningLedger') {
    await checkOpeningWindow(tx, p);
    const rows = v.lines
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const [debit, credit, amount, ...extra] = line.split(/[,;\t]/).map((t) => t.trim());
        check(
          !extra.length &&
            debit !== credit &&
            [debit, credit].every((a) => c.options.debit.some((i) => i.id === a)),
          'Use different registered accounts for each entry',
        );
        return { debit, credit, amount: money(amount || '') };
      });
    check(
      rows.length <= 200 && rows.reduce((s, r) => s + r.amount, 0) === money(v.total),
      'Opening control total must equal the sum of entries',
    );
    const [duplicate] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_postings where property_id=${p} and location=${loc} and event like 'opening28/%' limit 1`;
    check(!duplicate, 'Opening journal already posted here');
    if (post)
      for (const [index, r] of rows.entries())
        await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'opening28/' + loc + '/' + index},${d.ref + ' · ' + v.credit},${r.debit},${r.credit},${r.amount})`;
  }
  if (k === 'StatementCase') {
    check(money(v.total) > 0, 'Enter the unmatched amount');
    if (post) {
      v.resolution = cmd!.values.note;
      v.resolver = cmd!.values.signature;
    }
  }

  if (k === 'VendorImport') {
    const names = new Set<string>(),
      addresses = new Set<string>();
    const parsed = v.lines.split(/\r?\n/).map((line) => {
      const [name, email, contactName, ...extra] = line.split(/[,;\t]/).map((t) => t.trim());
      check(
        !extra.length &&
          name &&
          name.length <= 120 &&
          !names.has(name.toLowerCase()) &&
          email &&
          z.string().email().safeParse(email).success &&
          !addresses.has(email.toLowerCase()) &&
          (contactName || '').length <= 120,
        'Use distinct supplier name, email and optional contact person per row',
      );
      names.add(name.toLowerCase());
      addresses.add(email.toLowerCase());
      return { name, email: email.toLowerCase(), contactName: contactName || null, propertyId: p };
    });
    check(parsed.length <= 100, 'Limit imports to 100 suppliers');
    const existing = await tx.supplier.findMany({
      where: { propertyId: p },
      select: { name: true, email: true },
    });
    check(
      existing.every(
        (e) => !names.has(e.name.toLowerCase()) && !addresses.has(e.email?.toLowerCase() || ''),
      ),
      'Supplier name or email already registered',
    );
    if (post) await tx.supplier.createMany({ data: parsed });
    v.summary = parsed.length + ' new suppliers';
  }
  if (k === 'Classify' || k === 'SupplyRoute') {
    const skus = names26(v.lines, /\r?\n/, 1, 500);
    const selected = skus.map((sku) => {
      const i = c.products.find((i) => i.sku === sku);
      check(i, 'Unknown SKU ' + sku);
      return i;
    });
    if (k === 'Classify') {
      for (const i of selected)
        if (post)
          await tx.$executeRaw`insert into store_policy27(property_id,item,category,document) values(${p},${i.id},${v.category},${d.id}) on conflict(property_id,item) do update set category=excluded.category,document=excluded.document`;
      v.summary =
        selected.length + ' classifications only. Existing tracking and prices stay unchanged.';
      return;
    }
    check(
      await tx.outlet.count({ where: { propertyId: p, id: loc, status: 'active' } }),
      'Choose the selling outlet first',
    );
    const routes = await tx.outletMenuItem.findMany({
      where: { outletId: loc, menuItemId: { in: selected.map((i) => i.id) } },
      orderBy: { id: 'asc' },
    });
    check(routes.length === selected.length, 'Select only products listed in the selling outlet');
    const details = [];
    for (const r of routes) {
      const i = selected.find((i) => i.id === r.menuItemId)!;
      const [profile] = await tx.$queryRaw<
        { payload: { consume: boolean; ingredients: { item: string; unit: string }[] } }[]
      >`select payload from store_recipe_for25(${p},${i.id})`;
      const items = profile?.payload.consume
        ? profile.payload.ingredients.map((part) => part.item)
        : [];
      if (i.stockTracked) items.push(i.id);
      check(
        items.length && !(profile?.payload.consume && i.stockTracked),
        'Use a tracked product or a recipe with ingredient consumption, not both: ' + i.sku,
      );
      const balances = await tx.stockBalance.findMany({
        where: { propertyId: p, menuItemId: { in: items } },
      });
      check(
        items.every((item) =>
          balances.some((b) => b.menuItemId === item && b.locationKey === dest),
        ),
        'Open all required balances at this source first: ' + i.sku,
      );
      check(
        balances.every((b) => !b.reserved),
        'Finish reserved orders before changing the source: ' + i.sku,
      );
      details.push([r.id, r.revision, i.revision, ...items]);
      if (post) {
        const update = await tx.outletMenuItem.updateMany({
          where: { id: r.id, revision: r.revision },
          data: {
            supplyLocation:
              i.stockTracked && dest === (r.stockMode === 'outlet' ? r.outletId : 'shared')
                ? null
                : dest,
            revision: { increment: 1 },
          },
        });
        if (!update.count) stale();
      }
    }
    const stamp = JSON.stringify(details);
    if (post && v.routeStamp !== stamp) stale();
    v.routeStamp = stamp;
    v.summary =
      routes.length +
      ' products · sales stay with the selling outlet. Future deductions use the destination.';
  }
  if (k === 'ServingPlan') {
    check(
      units(v.measure) <= units(v.capacity) &&
        units(v.percent) <= 100 &&
        c.products.find((i) => i.id === d.item)?.stockUnit.toLowerCase() === 'ml',
      'Use an ml ingredient, a valid serving size and a percentage from 1 to 100',
    );
    v.standard =
      Math.floor(+v.capacity / +v.measure) +
      ' full servings · ' +
      (+v.capacity % +v.measure) +
      ' ml remaining';
  }
  if (k === 'Escalation') check(units(v.threshold) <= 720, 'Use 1 to 720 hours');
  if (k === 'PurposeIssue') {
    check(
      [
        'Staff meal',
        'Complimentary',
        'Management use',
        'Housekeeping',
        'Staff consumption',
        'Maintenance',
        'Minibar',
      ].includes(v.purpose),
      'Check issue purpose',
    );
    const bal = await shiftBalance(tx, p, d);
    check(bal.n >= units(v.qty), 'Check stock before issuing');
    if (post)
      await movement(
        tx,
        p,
        who,
        d.item!,
        loc,
        -units(v.qty),
        'department_issue',
        'issue/' + d.id,
        v.purpose + ' · ' + v.tag + ' · ' + v.note,
      );
  }
  if (k === 'Loan' || k === 'Urgent') {
    const x = cmd?.values;
    check(loc !== dest, 'Use different locations');
    check(c.products.find((i) => i.id === d.item)?.stockTracked, 'Use a tracked product');
    if (!post || cmd?.action === 'Approve') {
      check(k !== 'Loan' || v.due >= c.today, 'Check return date');
      const bal = await shiftBalance(tx, p, d);
      check(bal.n >= units(v.qty), 'Insufficient stock at lender');
      if (!post) return;
      await movement(
        tx,
        p,
        who,
        d.item!,
        loc,
        -units(v.qty),
        'transfer',
        'release/' + d.id,
        v.note || v.reason,
        dest,
      );
      if (k === 'Loan') {
        v.remaining = v.qty;
        d.state = 'On loan';
      }
      return;
    }
    if (x && cmd.action === 'ReturnLoan') {
      check(units(x.qty) <= +v.remaining, 'Return no more than the outstanding units');
      v.pending = x.qty;
      v.returnedBy = who;
      v.returnNote = x.note;
      d.state = 'Awaiting return';
    } else {
      if (cmd?.action === 'ConfirmLoan') {
        await movement(
          tx,
          p,
          who,
          d.item!,
          dest,
          -units(v.pending),
          'transfer',
          'repay/' + d.id + '/' + d.revision,
          cmd.values.note,
          loc,
        );
        v.remaining = String(+v.remaining - +v.pending);
      } else v.dispute = cmd!.values.reason;
      delete v.pending;
      delete v.returnedBy;
      if (+v.remaining) d.state = 'On loan';
    }
  }
}

const workflows26: Record<string, [string, string[]]> = {
  BinRound: ['Count one SKU across bins', ['source', 'item', 'bins', 'due', 'note']],
  UsageShift: ['Open ingredient control shift', ['source', 'item', 'count', 'note']],
  BottleRound: [
    'Open bottle register',
    ['source', 'item', 'alternate', 'tag', 'capacity', 'measure', 'count', 'note'],
  ],
  EventPlan: [
    'Plan event or occupancy demand',
    ['source', 'item', 'covers', 'servings', 'buffer', 'due', 'note'],
  ],
  MenuTarget: ['Set maximum ingredient cost', ['item', 'percent', 'note']],
  LinkCorrection: ['Link reviewed case to correction', ['source', 'caseRef', 'correction', 'note']],
  AcknowledgeRisk: ['Acknowledge exception', ['source', 'tag', 'due', 'note']],
  InviteBids: [
    'Request competitive bids',
    ['source', 'vendors', 'lines', 'due', 'signature', 'note'],
  ],
  CashAllocation: [
    'Split or combine till deposits',
    ['source', 'allocation', 'credit', 'total', 'note'],
  ],
  GuestAdvance: [
    'Record guest advance',
    ['source', 'rootStay', 'tenderChoice', 'total', 'credit', 'note'],
  ],
  CompanyBill: [
    'Transfer guest debt to company',
    ['source', 'rootStay', 'company', 'total', 'due', 'credit', 'note'],
  ],
  CompanyReceipt: [
    'Record company collection',
    ['source', 'company', 'invoiceRef', 'tenderChoice', 'total', 'credit', 'note'],
  ],
  SpreadCost: [
    'Allocate shared operating expense',
    ['source', 'destination', 'expenseRef', 'total', 'note'],
  ],
};
Object.assign(fields, {
  bins: 'Bin names, separated by commas',
  binChoice: 'Uncounted bin',
  percent: 'Maximum food cost (%)',
  vendors: 'Supplier names, one per line',
  rootStay: 'Local folio',
  company: 'Company account code',
  invoiceRef: 'Original company transfer reference',
  expenseRef: 'Original expense ID',
  caseRef: 'Reviewed case number (ST-…)',
  correction: 'Posted correction number (ST-…)',
  topUps: 'Added (ml)',
  spill: 'Recorded waste (ml)',
  otherUse: 'Approved non-sale use (ml)',
});
Object.assign(actions, {
  ResolveRisk: ['note'],
  SubmitBin: ['binChoice', 'count', 'signature'],
  FinishBottle: ['topUps', 'actual', 'spill', 'otherUse', 'signature', 'note'],
  FinishUsage: ['actual', 'signature', 'note'],
  ReviewUsage: ['reason', 'signature'],
});
Object.assign(commandNames, {
  ResolveRisk: 'Resolve exception',
  SubmitBin: 'Sign bin count',
  FinishBottle: 'Close bottle register',
  FinishUsage: 'Sign ingredient count',
  ReviewUsage: 'Review and sign',
});
function field26(action: string, key: string, input: ReturnType<typeof field>) {
  const custom: Record<string, string> = {
    'Conversion.name': 'Pack name (e.g. carton)',
    'Conversion.tag': 'Parent pack name or base',
    'Conversion.pack': 'Parent units in this pack',
    'OpeningLedger.lines': 'Debit account, credit account, amount · one pair per line',
    'OpeningLedger.total': 'Control total (one side only)',
    'StatementCase.credit': 'Bank transaction reference',
    'Recipe.recipe':
      'SKU=quantity · SKU=2 carton · @SKU=1 batch (write @SKU=1) · SKU=90~10 for 10% loss',
    'Classify.lines': 'Product codes · one SKU per line',
    'SupplyRoute.lines': 'Products sold here · one SKU per line',
    'SupplyRoute.source': 'Selling outlet',
    'SupplyRoute.destination': 'Supplying location for future sales',
    'VendorImport.lines': 'Supplier name, email, contact person · one per line',
    'Loan.source': 'Lending store',
    'Loan.destination': 'Borrowing store',
    'PurposeIssue.tag': 'Employee, room or authorisation reference',
    'ServingPlan.measure': 'Serving volume (ml)',
    'ServingPlan.capacity': 'Bottle volume (ml)',
    'Escalation.threshold': 'Escalate after (hours)',
    'CashAllocation.allocation': 'Closed till ID, amount (one per line)',
    'InviteBids.lines': 'SKU, quantity (one per line)',
    'BottleRound.item': 'Stock ingredient (ml)',
    'BottleRound.alternate': 'Sold serving SKU',
    'BottleRound.capacity': 'Bottle size (ml)',
    'BottleRound.count': 'Opening measurement (ml)',
    'BottleRound.measure': 'Serving (ml)',
    'BottleRound.tag': 'Bottle or dispenser ID',
    'FinishBottle.actual': 'Remaining (ml)',
    'UsageShift.count': 'Physical opening quantity',
    'FinishUsage.actual': 'Physical closing quantity',
    'EventPlan.covers': 'Guests or occupied rooms',
    'EventPlan.servings': 'Servings per 100 guests or rooms',
    'AcknowledgeRisk.tag': 'Alert or ticket reference',
    'AcknowledgeRisk.due': 'Follow up by',
  };
  if (custom[action + '.' + key]) input.label = custom[action + '.' + key];
  return input;
}
function access26(c: Context, d: Doc, who: string) {
  const independent = c.admin && who !== d.author;
  if (d.kind === 'AcknowledgeRisk' && d.state === 'Open') return c.admin ? ['ResolveRisk'] : [];
  if (d.kind === 'BinRound' && d.state === 'Counting bins') {
    const canCount =
      canAt(c, d.source, 'Counter', 'Custodian', 'Storekeeper', 'Store manager') &&
      who !== d.author &&
      !JSON.parse(d.data.originalCounters || '[]').includes(who);
    return [...(canCount ? ['SubmitBin'] : []), ...(c.admin ? ['Cancel'] : [])];
  }
  if (['UsageShift', 'BottleRound'].includes(d.kind) && d.state === 'Measuring') {
    return who === d.author
      ? [d.kind === 'BottleRound' ? 'FinishBottle' : 'FinishUsage']
      : c.admin
        ? ['Cancel']
        : [];
  }
  if (d.state === 'Review usage' && ['UsageShift', 'BottleRound', 'BinRound'].includes(d.kind)) {
    return independent &&
      !JSON.parse(d.data.originalCounters || '[]').includes(who) &&
      !JSON.parse(d.data.counters || '[]').includes(who)
      ? ['ReviewUsage', 'Reject']
      : [];
  }
}
function names26(s: string, separator: RegExp, min: number, max: number) {
  const values = s.split(separator).map((x) => x.trim());
  check(
    values.length >= min &&
      values.length <= max &&
      values.every((x) => x && x.length <= 100) &&
      new Set(values.map((x) => x.toLowerCase())).size === values.length,
    'Check the number of entries and remove duplicates',
  );
  return values;
}
async function request26(tx: Tx, p: string, c: Context, d: Doc) {
  const { kind: k, data: v } = d,
    loc = d.source!,
    item = d.item!;
  if (
    ['BinRound', 'BottleRound', 'UsageShift', 'AcknowledgeRisk'].includes(k) &&
    !canAt(c, loc, 'Storekeeper', 'Store manager', 'Custodian')
  )
    throw new ForbiddenException();
  if (k === 'BinRound' || k === 'UsageShift' || k === 'BottleRound') {
    check(
      !c.list.some(
        (x) => x.kind === k && x.item === item && x.source === loc && !terminal.includes(x.state),
      ),
      'Finish the open session for this item first',
    );
    if (k === 'BinRound') {
      const bins = names26(v.bins, /,/, 2, 60);
      const bal = await shiftBalance(tx, p, d);
      v.startRevision = String(bal.rev);
      v.binOptions = JSON.stringify(bins);
      for (const bin of bins)
        await tx.$executeRaw`insert into store_bins26(property_id,document,bin) values(${p},${d.id},${bin})`;
      d.state = 'Counting bins';
    } else {
      check(
        loc !== 'shared' &&
          (await tx.outlet.count({ where: { id: loc, propertyId: p, status: 'active' } })),
        'Select a selling outlet',
      );
      if (k === 'BottleRound') {
        const [standard] = await tx.$queryRaw<
          { data: Values }[]
        >`select data from store_documents where property_id=${p} and source=${loc} and item=${item} and kind='ServingPlan' and state='Closed' order by updated desc limit 1`;
        if (standard)
          check(
            +v.capacity === +standard.data.capacity && +v.measure === +standard.data.measure,
            'Use approved bottle and pour sizes: ' + standard.data.standard,
          );
        check(
          c.products.find((i) => i.id === item)?.stockUnit?.toLowerCase() === 'ml' &&
            v.alternate !== item &&
            c.products
              .find((i) => i.id === v.alternate)
              ?.outletMenuItems.some((m) => m.outletId === loc),
          'Select an ml ingredient and a serving sold here',
        );
        check(
          units(v.measure) <= units(v.capacity) && +v.count <= +v.capacity,
          'Check serving and opening quantity',
        );
      } else
        check(
          (await shiftBalance(tx, p, d)).n === +v.count,
          'Reconcile opening stock before starting',
        );
      d.state = 'Measuring';
    }
  }
  if (k === 'MenuTarget') check(units(v.percent) <= 100, 'Use a percentage from 1 to 100');
  if (k === 'AcknowledgeRisk') {
    d.state = 'Open';
  }
  if (k === 'LinkCorrection') {
    const [pair] = await tx.$queryRaw<
      { valid: boolean }[]
    >`select true as valid from store_documents a join store_documents b on a.property_id=b.property_id and a.source=b.source where a.property_id=${p} and a.source=${loc} and a.kind in ('CaseFile','CountZone','BinRound') and a.state='Closed' and b.kind in ('Adjustment','Count','Loss','Stocktake') and b.state='Closed' and b.created>=a.created and 'ST-'||a.number=${v.caseRef} and 'ST-'||b.number=${v.correction} and (a.item is null or a.item=b.item)`;
    check(pair, 'Choose a reviewed case and a subsequent correction at the same location');
  }
  if (k === 'EventPlan') {
    const qty = Math.ceil(
      ((units(v.covers) * units(v.servings)) / 100) * (1 + units(v.buffer, true, 500) / 100),
    );
    check(qty <= 100000000, 'Plan exceeds supported quantity');
    const [recipe] = await tx.$queryRaw<
      { parts: { item: string; quantity: number; unit: string }[] }[]
    >`select payload->'ingredients' parts from store_recipe_for25(${p},${item})`;
    check(recipe?.parts?.length, 'Save a recipe for this product first');
    const stock = await tx.stockBalance.findMany({ where: { propertyId: p, locationKey: loc } });
    v.requirements = recipe.parts
      .map((part) => {
        const i = c.products.find((x) => x.id === part.item);
        check(i, 'Review recipe before planning');
        const need = Math.ceil(qty * part.quantity);
        const bal = stock.find((x) => x.menuItemId === i.id);
        return (
          i.sku +
          ' · ' +
          need +
          ' ' +
          i.stockUnit +
          ' · Short ' +
          Math.max(0, need - (bal ? bal.onHand - bal.reserved : 0))
        );
      })
      .join('\n');
    v.portions = String(qty);
    d.state = 'Closed';
  }
  if (k === 'InviteBids') {
    const names = names26(v.vendors, /\r?\n/, 2, 10);
    const suppliers = await tx.supplier.findMany({
      where: { propertyId: p, status: 'active', name: { in: names } },
    });
    check(
      suppliers.length === names.length &&
        new Set(suppliers.map((s) => s.name)).size === names.length &&
        new Set(suppliers.map((s) => s.email?.toLowerCase())).size === names.length &&
        suppliers.every((s) => z.string().email().safeParse(s.email).success),
      'Use exact active supplier names with distinct registered emails',
    );
    const channel = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
    check(
      channel?.enabled && channel.testedRevision === channel.revision && v.due >= c.today,
      'Verify the hotel email channel and deadline',
    );
    const recipients = JSON.stringify(
      Object.fromEntries(suppliers.map((x) => [x.id, x.email]).sort()),
    );
    const lines = parseLines(c, v.lines, 'Shipment');
    check(lines.length <= 20, 'Use up to 20 lines');
    const basket = JSON.stringify(
      lines.map((x) => ({
        item: x.item,
        sku: x.sku,
        qty: x.qty,
        name: c.options.item.find((o) => o.id === x.item)!.name,
      })),
    );
    if (v.recipients)
      check(
        recipients === v.recipients && basket === v.basket,
        'Supplier or product details changed',
      );
    v.recipients = recipients;
    v.basket = basket;
    v.goods = lines.map((x) => x.sku + ' × ' + x.qty).join(', ');
    v.qty = '1';
  }
  if (financial26.includes(k)) await finance26(tx, p, c, d, false);
}

async function finance26(tx: Tx, p: string, c: Context, d: Doc, post: boolean) {
  const v = d.data,
    k = d.kind,
    loc = d.source!,
    n = money(v.total);
  const ref = k === 'SpreadCost' ? d.id : v.credit.trim().toLowerCase();
  const entry = async (where: string, debit: string, credit: string, suffix = '') => {
    if (post)
      await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${where},${'finance26/' + d.id + suffix},${ref},${debit},${credit},${n})`;
  };
  if (k === 'CashAllocation') {
    const [used] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_bank25 where property_id=${p} and reference=${ref} union all select 1 from store_allocations26 where property_id=${p} and reference=${ref} union all select 1 from store_settlements24 where property_id=${p} and reference=${ref} union all select 1 from store_reconciled23 where property_id=${p} and reference=${ref}`;
    check(!used, 'Bank deposit reference is already in use');
    const lines = v.allocation.split(/\r?\n/);
    check(lines.length > 0 && lines.length <= 100, 'Allocate up to 100 closed tills');
    const seen = new Set<string>();
    let sum = 0;
    for (const line of lines) {
      const [shift, raw, ...extra] = line.split(/[,;\t]/).map((s) => s.trim());
      check(!extra.length && !seen.has(shift), 'Use each till once');
      seen.add(shift);
      const value = money(raw);
      const [available] = await tx.$queryRaw<
        { remaining: string }[]
      >`select (t."countedMinor"-t."openingMinor"-coalesce((select sum(amount) from store_allocations26 where shift_id=t.id),0))::text remaining from till_shifts t join business_days b on b.id=t."businessDayId" where t.id=${shift} and t."closedAt" is not null and b."outletId"=${loc} and b."propertyId"=${p} and b.currency=${c.property.baseCurrency} and not exists(select from store_bank25 where shift_id=t.id) for update of t`;
      check(
        available && +available.remaining >= value,
        'Check outstanding cash and outlet for this closed till',
      );
      sum += value;
      if (post)
        await tx.$executeRaw`insert into store_allocations26 values(${p},${d.id},${ref},${shift},${value})`;
    }
    check(sum === n, 'Allocations must total the bank deposit');
    await entry(loc, 'Bank', 'Cash');
    return;
  }
  if (k === 'SpreadCost') {
    check(loc !== d.destination, 'Choose a different department');
    const [prior] = await tx.$queryRaw<
      { available: string }[]
    >`select (amount-coalesce((select sum((data->>'total')::numeric*100) from store_documents where property_id=${p} and kind='SpreadCost' and state='Closed' and data->>'expenseRef'=${v.expenseRef}),0))::text available from store_effective24 where property_id=${p} and location=${loc} and debit='Operating expenses' and event=${'expense/' + v.expenseRef}`;
    check(prior && +prior.available >= n, 'Choose a posted expense with enough unallocated cost');
    await entry(loc, 'Department clearing', 'Operating expenses', '/from');
    await entry(d.destination!, 'Operating expenses', 'Department clearing', '/to');
    return;
  }
  const [used] = await tx.$queryRaw<
    unknown[]
  >`select 1 from store_subledger26 where property_id=${p} and reference=${ref}`;
  check(!used, 'Reference already posted');
  const company = v.company?.trim().toUpperCase();
  const sub = async (account: string, customer: string, amount: number) => {
    if (post)
      await tx.$executeRaw`insert into store_subledger26(property_id,document,account,customer,location,amount,due,reference) values(${p},${d.id},${account},${customer},${loc},${amount},${v.due || null}::date,${ref})`;
  };
  if (k === 'GuestAdvance') {
    const stay = await tx.roomStay.findFirst({
      where: {
        id: v.rootStay,
        source: 'local_ledger',
        room: { propertyId: p },
        folioGroupId: null,
        checkedOutAt: null,
      },
    });
    check(stay, 'Use an active local stay');
    await sub('Guest advances', v.rootStay, n);
    await entry(loc, v.tenderChoice, 'Guest advances');
  } else if (k === 'CompanyBill') {
    const [guest] = await tx.$queryRaw<
      { remaining: string }[]
    >`select ((f.charges->>'accommodation')::bigint+(f.charges->>'other')::bigint-(f.charges->>'paid')::bigint-coalesce((select sum((data->>'total')::numeric*100) from store_documents where property_id=${p} and kind='CompanyBill' and state='Closed' and data->>'rootStay'=s.id),0))::text remaining from room_stays s join store_folios25 f on f.stay=s.id and f.property_id=${p} and f.charges=s."stayCharges" where s.id=${v.rootStay} and s.source='local_ledger'`;
    check(
      guest && +guest.remaining >= n && v.due >= c.today,
      'Reconcile the folio and check unpaid room charges and due date',
    );
    await sub('Company receivables', company, n);
    await entry(loc, 'Company receivables', 'Room receivables');
  } else {
    const invoice = v.invoiceRef.toLowerCase();
    const [original] = await tx.$queryRaw<
      { remaining: string }[]
    >`select (s.amount+coalesce((select sum(t.amount) from store_subledger26 t join store_documents d on d.id=t.document where t.property_id=${p} and t.amount<0 and t.customer=${company} and lower(d.data->>'invoiceRef')=${invoice}),0))::text remaining from store_subledger26 s where s.property_id=${p} and s.account='Company receivables' and s.reference=${invoice} and s.customer=${company} and s.location=${loc} and s.amount>0`;
    check(
      original && +original.remaining >= n,
      'Check the company, original invoice, department and unpaid amount',
    );
    await sub('Company receivables', company, -n);
    await entry(loc, v.tenderChoice, 'Company receivables');
  }
}
async function apply26(tx: Tx, p: string, c: Context, d: Doc, b: Command) {
  const k = d.kind,
    v = d.data,
    x = b.values,
    loc = d.source!,
    who = c.staffId;
  if (financial26.includes(k)) return finance26(tx, p, c, d, true);
  if (k === 'InviteBids') {
    await request26(tx, p, c, d);
    for (const id of Object.keys(JSON.parse(v.recipients)))
      await tx.$executeRaw`insert into store_portal25(id,property_id,document,supplier,channel,state,expires) values(${randomUUID()},${p},${d.id},${id},'quote','Queued',(${v.due}::date+1)::timestamp at time zone ${c.property.timeZone})`;
  }
  if (b.action === 'ReviewUsage') {
    v.review = x.reason;
    v.reviewedBy = x.signature;
    return;
  }
  if (b.action === 'ResolveRisk') {
    v.outcome = x.note;
    return;
  }
  if (!['SubmitBin', 'FinishUsage', 'FinishBottle'].includes(b.action)) return;
  delete v.approver;
  d.state = 'Review usage';
  if (k === 'BinRound') {
    const bal = await shiftBalance(tx, p, d);
    check(String(bal.rev) === v.startRevision, 'Stock moved. Cancel this round and recount.');
    check(
      await tx.$executeRaw`update store_bins26 set staff=${who},quantity=${+x.count},submitted=now() where property_id=${p} and document=${d.id} and bin=${x.binChoice} and quantity is null`,
      'Choose an uncounted bin',
    );
    const bins = await tx.$queryRaw<
      { bin: string; quantity: number | null; staff: string }[]
    >`select bin,quantity,staff from store_bins26 where document=${d.id} order by bin`;
    v.binOptions = JSON.stringify(bins.filter((r) => r.quantity === null).map((r) => r.bin));
    v.counters = JSON.stringify(bins.map((r) => r.staff).filter(Boolean));
    if (bins.some((r) => r.quantity === null)) {
      d.state = 'Counting bins';
      return;
    }
    const total = bins.reduce((n, r) => n + r.quantity!, 0);
    v.report =
      bins.map((r) => r.bin + ' · ' + r.quantity).join('\n') +
      '\nTotal ' +
      total +
      ' · Ledger ' +
      bal.n;
    v.gap = String(total - bal.n);
    return;
  }
  const bottle = k === 'BottleRound';
  const [usage] = await tx.$queryRaw<
    { servings: string; expected: string; legacy: string }[]
  >`select coalesce(sum(i.quantity) filter(where m."menuItemId"=${v.alternate || ''}),0)::text servings,
 coalesce(sum(i.quantity*coalesce((select sum((part->>'quantity')::numeric) from jsonb_array_elements(r.parts) part where part->>'item'=${d.item}),0)),0)::text expected,
 count(*) filter(where r.line_id is null)::text legacy
 from active_orders o join order_items i on o.id=i."orderId" join outlet_menu_items m on m.id=i."outletMenuItemId" left join store_recipe25 r on r.line_id=i.id
 where o."propertyId"=${p} and o."outletId"=${loc} and o."placedAt">=${d.created} and o."placedAt"<=now() and o.status in ('completed','delivered','closed','completed_with_comp') and not o."isSynthetic" and i.status not in ('voided','cancelled')`;
  const [moves] = await tx.$queryRaw<
    { net: string; wasted: string; changes: string }[]
  >`select coalesce(sum(m.quantity) filter(where m.kind not in ('fulfill','waste','count','adjustment')),0)::text net,coalesce(-sum(m.quantity) filter(where m.kind='waste'),0)::text wasted,count(*) filter(where m.kind in ('count','adjustment'))::text changes from stock_movements m join stock_balances b on b.id=m."balanceId" where b."propertyId"=${p} and b."locationKey"=${loc} and b."menuItemId"=${d.item} and m."createdAt">=${d.created}`;
  const adds = bottle ? units(x.topUps, true) : +moves.net;
  const waste = bottle ? units(x.spill, true) : +moves.wasted;
  const served = bottle ? +usage.servings * +v.measure : +usage.expected;
  const expected = +v.count + adds - waste - served - (bottle ? units(x.otherUse, true) : 0);
  const gap = +x.actual - expected;
  if (bottle) check(+x.actual <= +v.capacity, 'Remaining volume exceeds bottle capacity');
  Object.assign(v, x, {
    gap: String(gap),
    report:
      'Opening ' +
      v.count +
      ' · Net additions ' +
      adds +
      ' · Sold usage ' +
      served +
      ' · Waste ' +
      waste +
      ' · Expected ' +
      expected +
      ' · Actual ' +
      x.actual +
      (bottle
        ? ' · Serving difference ' + (gap / +v.measure).toFixed(2)
        : ' · Corrections to review ' + moves.changes) +
      ' · Sales without snapshots ' +
      usage.legacy,
  });
}

const workflows25: Record<string, [string, string[]]> = {
  CaseFile: ['Assign investigation', ['source', 'categoryChoice', 'tag', 'member', 'due', 'note']],
  CountZone: ['Assign shelf count', ['source', 'bin', 'member', 'lines', 'due', 'note']],
  DepositTill: ['Verify cash deposit', ['source', 'shiftChoice', 'credit', 'total', 'note']],
  PostStay: ['Reconcile guest folio', ['source', 'stayChoice', 'tenderChoice', 'credit', 'note']],
  TempSwap: [
    'Temporary ingredient replacement',
    ['item', 'originalChoice', 'alternate', 'due', 'allergy', 'note'],
  ],
  Tender: [
    'Invite two suppliers to quote',
    ['source', 'supplier', 'vendor', 'item', 'qty', 'due', 'signature', 'note'],
  ],
  Briefing: ['Daily email briefing', ['briefChoice', 'note']],
  Route25: ['Configure financial approvals', ['source', 'reviewMode', 'threshold', 'note']],
  Closing25: ['Review trading day', ['source', 'dayChoice', 'signature', 'note']],
};
Object.assign(fields, {
  categoryChoice: 'Investigation type',
  dayChoice: 'Trading day (YYYY-MM-DD)',
  shiftChoice: 'Closed till and counted amount',
  stayChoice: 'Guest folio',
  tenderChoice: 'How the deposit or payment was received',
  originalChoice: 'Original ingredient',
  briefChoice: 'Send daily briefing to my staff email',
  resolutionChoice: 'Outcome',
});
Object.assign(actions, {
  Explain25: ['note', 'signature'],
  Accept25: ['resolutionChoice', 'note', 'signature'],
  Convert25: ['budget', 'note'],
  Count25: ['lines', 'signature', 'note'],
});
Object.assign(commandNames, {
  Explain25: 'Submit investigation evidence',
  Accept25: 'Sign off investigation',
  Convert25: 'Create order from award',
  Count25: 'Submit physical shelf count',
});
function access25(c: Context, d: Doc, who: string) {
  if (d.kind === 'Award' && d.state === 'Closed' && c.admin && !d.data.purchase)
    return ['Convert25'];
  if (
    ['Assigned', 'Awaiting decision'].includes(d.state) &&
    ['CountZone', 'CaseFile'].includes(d.kind)
  ) {
    if (d.state === 'Assigned')
      return who === d.data.member
        ? [d.kind === 'CaseFile' ? 'Explain25' : 'Count25']
        : c.admin && who === d.author
          ? ['Cancel']
          : [];
    return c.admin && who !== d.data.member ? ['Accept25'] : [];
  }
  if (
    d.state === 'Requested' &&
    [...financial26, 'DepositTill', 'PostStay', 'Closing25', 'BankBatch', 'Payment'].includes(
      d.kind,
    )
  ) {
    if (who === d.author) return ['Cancel'];
    if (!(c.admin || c.accounts)) return [];
    const route = c.settings.find((x) => x.location === d.source && x.kind === 'Route25');
    if (d.data.endorser === who) return [];
    if (
      route?.data.reviewMode === 'Two independent reviews' &&
      !d.data.endorser &&
      (d.kind === 'Closing25' ||
        Math.abs(Number(d.data.total || d.data.net || 0)) >= Number(route.data.threshold))
    )
      return ['Endorse', 'Reject'];
    return [d.kind === 'Payment' ? 'Remit' : 'Approve', 'Reject'];
  }
  return undefined;
}

async function prepare25(tx: Tx, p: string, c: Context, d: Doc) {
  const { data: v, kind: k } = d;
  const loc = d.source!;
  if (k === 'CaseFile' || k === 'CountZone') {
    const u = await tx.roleAssignment.findFirst({
      where: {
        propertyId: p,
        userId: v.member,
        outletId: null,
        role: { in: ['property_admin', 'group_admin', 'accountant'] },
      },
    });
    const [delegated] = await tx.$queryRaw<unknown[]>`select from role_assignments r
      join users u on u.id=r."userId" and u.status='active'
      left join store_delegations a on a.property_id=r."propertyId" and a.staff=u.id and a.location=${loc}
      left join sku_options o on o.property_id=r."propertyId"
      left join staff_effective_grants g on g.assignment_id=r.id and g.role=r.role and g.user_id=u.id
        and g.property_id=r."propertyId" and g.outlet_id is null and r."outletId" is null
      where r."propertyId"=${p} and u.id=${v.member} and (r."outletId" is null or r."outletId"=${loc})
      and ((r.role='stock_keeper' and (a.duty is null or a.duty in ('Storekeeper','Store manager','Custodian'))
        and not exists(select from store_delegations z where z.property_id=${p} and z.staff=u.id and z.duty='Counter'))
        or (a.duty in ('Storekeeper','Store manager','Custodian')
          and (o.settings->'grants'->>a.staff='inventory' or 'stock.manage'=any(g.tasks)))) limit 1`;
    check(
      (u || delegated) && v.member !== d.author,
      'Choose another administrator, accountant or delegated inventory operator at this location',
    );
    if (k === 'CountZone') {
      const lines = parseLines(c, v.lines, 'Enter');
      check(lines.length > 0, 'Add products for this shelf');
      v.lines = lines.map((x) => x.sku + ',0').join('\n');
      const [overlap] = await tx.$queryRaw<
        unknown[]
      >`select 1 from store_documents d cross join lateral unnest(string_to_array(d.data->>'lines',chr(10))) l where property_id=${p} and source=${loc} and kind='CountZone' and state in ('Assigned','Awaiting decision') and split_part(l,',',1)=any(${lines.map((l) => l.sku)}::text[]) limit 1`;
      check(!overlap, 'An assigned shelf already contains this SKU');
    }
    check(v.due >= c.today, 'Select today or later');
    d.state = 'Assigned';
    await tx.$executeRaw`insert into store_cases25(document,property_id,owner_id,due) values(${d.id},${p},${v.member},${v.due}::date)`;
  }
  if (k === 'DepositTill') {
    const shift = await tx.tillShift.findFirst({
      where: {
        id: v.shiftChoice,
        closedAt: { not: null },
        businessDay: { propertyId: p, outletId: loc, currency: c.property.baseCurrency },
      },
    });
    check(
      shift &&
        shift.countedMinor != null &&
        shift.countedMinor - shift.openingMinor === money(v.total),
      'Deposit must equal the closed till count less its opening float',
    );
    const [used] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_bank25 where property_id=${p} and (reference=lower(${v.credit}) or shift_id=${v.shiftChoice}) union all select 1 from store_allocations26 where property_id=${p} and (reference=lower(${v.credit}) or shift_id=${v.shiftChoice}) union all select 1 from store_settlements24 where property_id=${p} and reference=lower(${v.credit}) union all select 1 from store_reconciled23 where property_id=${p} and reference=lower(${v.credit})`;
    check(!used, 'Deposit or till already reconciled');
  }
  if (k === 'PostStay') {
    const [stay] = await tx.$queryRaw<
      { charges: unknown; prior: unknown; no: string }[]
    >`select s."stayCharges" charges,r.number::text no,h.charges prior from room_stays s join rooms r on r.id=s."roomId" left join store_folios25 h on h.stay=s.id where r."propertyId"=${p} and s.id=${v.stayChoice} and s."folioGroupId" is null and s.source='local_ledger' for update of s`;
    check(stay?.charges, 'Confirm the local folio first');
    const amounts = stayStatement.parse(stay.charges),
      prior = stay.prior ? stayStatement.parse(stay.prior) : null;
    check(
      amounts.currency === c.property.baseCurrency && (!prior || prior.revision < amounts.revision),
      'Review currency or existing folio posting',
    );
    const delta = {
      rooms: amounts.accommodation - (prior?.accommodation || 0),
      extras: amounts.other - (prior?.other || 0),
      paid: amounts.paid - (prior?.paid || 0),
    };
    check(delta.rooms || delta.extras || delta.paid, 'No new charge or payment');
    const [control] = await tx.$queryRaw<
      { advance: string; billed: string }[]
    >`select coalesce((select sum(amount) from store_subledger26 where property_id=${p} and account='Guest advances' and customer=${v.stayChoice}),0)::text advance, coalesce((select sum((data->>'total')::numeric*100) from store_documents where property_id=${p} and kind='CompanyBill' and state='Closed' and data->>'rootStay'=${v.stayChoice}),0)::text billed`;
    check(
      !+control.billed || amounts.accommodation + amounts.other - amounts.paid >= +control.billed,
      'Resolve company transfer before reducing the guest balance',
    );
    if (delta.paid < 0) {
      const [used] = await tx.$queryRaw<
        { applied: string }[]
      >`select coalesce(-sum(amount),0)::text applied from store_subledger26 where property_id=${p} and account='Guest advances' and customer=${v.stayChoice} and amount<0`;
      check(
        amounts.paid >= +used.applied,
        'Resolve applied guest advances before reversing this payment',
      );
    }
    const apply = Math.min(Math.max(delta.paid, 0), +control.advance);
    check(!v.advanceApplied || +v.advanceApplied === apply, 'Guest advance changed. Request again');
    v.advanceApplied = String(apply);
    v.paymentSources =
      'Advance ' +
      (apply / 100).toFixed(2) +
      ' · ' +
      v.tenderChoice +
      ' ' +
      ((delta.paid - apply) / 100).toFixed(2);
    const fingerprint = JSON.stringify({ amounts, prior });
    if (v.fingerprint)
      check(v.fingerprint === fingerprint, 'Folio changed. Submit a new comparison');
    v.fingerprint = fingerprint;
    v.room = stay.no;
    v.delta = JSON.stringify(delta);
    v.statement =
      'Room ' +
      stay.no +
      ' · ' +
      c.property.baseCurrency +
      ' · Change in accommodation ' +
      (delta.rooms / 100).toFixed(2) +
      ' · Extras ' +
      (delta.extras / 100).toFixed(2) +
      ' · Paid ' +
      (delta.paid / 100).toFixed(2);

    v.total = String(
      Math.max(Math.abs(delta.paid), Math.abs(delta.rooms) + Math.abs(delta.extras)) / 100,
    );
  }
  if (k === 'TempSwap') {
    const [profile] = await tx.$queryRaw<
      { id: string; parts: { item: string; quantity: number; unit: string }[] }[]
    >`select id,payload->'ingredients' parts from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${d.item} order by created desc,id desc limit 1`;
    const old = profile?.parts?.find((i) => i.item === v.originalChoice),
      alt = c.products.find((i) => i.id === v.alternate);
    check(
      old &&
        alt?.stockTracked &&
        old.unit === alt.stockUnit &&
        alt.id !== d.item &&
        !profile.parts.some((i) => i.item === alt.id) &&
        v.allergy === 'Confirmed' &&
        v.due >= c.today,
      'Choose an existing ingredient and a different tracked replacement in the same units',
    );
    if (v.profile25) check(v.profile25 === profile.id, 'Recipe changed');
    const [active] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_swaps25 where property_id=${p} and profile=${profile.id} and until_day>=${c.today}::date`;
    check(!active, 'A temporary substitution is already active');
    v.profile25 = profile.id;
    v.parts = JSON.stringify(profile.parts.map((x) => (x === old ? { ...x, item: alt.id } : x)));
  }
  if (k === 'Tender') {
    check(v.vendor, 'Select a second supplier');
    check(
      v.vendor !== v.supplier && v.due >= c.today,
      'Choose two different suppliers and a valid deadline',
    );
    const suppliers = await tx.supplier.findMany({
      where: { propertyId: p, id: { in: [v.supplier, v.vendor] }, status: 'active' },
    });
    check(
      suppliers.length === 2 &&
        suppliers.every((r) => z.string().email().safeParse(r.email).success),
      'Both suppliers need a registered email',
    );
    const channel = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
    check(
      channel?.enabled && channel.testedRevision === channel.revision,
      'Verify your hotel email channel first',
    );
    const recipients = JSON.stringify(
      Object.fromEntries(suppliers.map((x) => [x.id, x.email]).sort()),
    );
    if (v.recipients) check(v.recipients === recipients, 'Supplier details changed');
    v.recipients = recipients;
    v.goods = c.options.item.find((x) => x.id === d.item)!.name;
  }
  if (k === 'Briefing') {
    if (v.briefChoice === 'Daily') {
      const channel = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
      check(
        channel?.enabled && channel.revision === channel.testedRevision,
        'Verify your hotel email channel before subscribing',
      );
    }
    d.state = 'Closed';
  }
  if (k === 'Route25' && v.reviewMode === 'Two independent reviews') {
    const [people] = await tx.$queryRaw<
      { n: number }[]
    >`select count(distinct u.id)::int n from users u join role_assignments r on r."userId"=u.id where u.status='active' and r."propertyId"=${p} and r."outletId" is null and r.role in ('group_admin','property_admin','accountant')`;
    check(
      people.n >= 3,
      'Assign at least three independent financial staff before enabling two reviews',
    );
  }

  if (k === 'Closing25') {
    check(
      z.string().date().safeParse(v.dayChoice).success && v.dayChoice <= c.today,
      'Enter a completed trading date',
    );
    const [day] = await tx.$queryRaw<
      { n: number; open: number; variance: string }[]
    >`select count(*)::int n,count(*) filter(where t."closedAt" is null or b.status<>'closed')::int open,coalesce(sum(t."countedMinor"-t."expectedMinor"),0)::text variance from till_shifts t join business_days b on b.id=t."businessDayId" where b."propertyId"=${p} and b."outletId"=${loc} and b."businessDate"=${v.dayChoice}::date`;
    check(day.n && !day.open, 'Close the outlet tills and trading day first');
    const [duplicate] = await tx.$queryRaw<
      unknown[]
    >`select from store_documents where property_id=${p} and source=${loc} and kind='Closing25' and state='Closed' and data->>'dayChoice'=${v.dayChoice}`;
    check(!duplicate, 'Already reviewed');
    const totals = await daily25(tx, p, c, loc, v.dayChoice);
    const [movement] = await tx.$queryRaw<
      { entries: number; losses: number; uncleared: number }[]
    >`select count(*)::int entries,count(*) filter(where j.qty<0)::int losses,(select count(*) from till_shifts t join business_days b on b.id=t."businessDayId" where b."propertyId"=${p} and b."outletId"=${loc} and b."businessDate"=${v.dayChoice}::date and t."countedMinor">t."openingMinor" and not exists(select from store_bank25 where shift_id=t.id))::int uncleared from store_journal j where j.property_id=${p} and j.location=${loc} and (j.created at time zone ${c.property.timeZone})::date=${v.dayChoice}::date`;
    const summary = JSON.stringify({
      tills: day.n,
      varianceMinor: day.variance,
      ...totals,
      ...movement,
    });
    const cash = (n: string) => c.property.baseCurrency + ' ' + (Number(n) / 100).toFixed(2);
    v.statement =
      'Sales ' +
      cash(totals.sales) +
      ' · Cash movement ' +
      cash(totals.cash) +
      ' · Bank ' +
      cash(totals.bank) +
      ' · Clearing ' +
      cash(totals.clearing) +
      ' · Till difference ' +
      cash(day.variance) +
      ' · ' +
      movement.uncleared +
      ' tills without deposits · ' +
      movement.entries +
      ' stock movements (' +
      movement.losses +
      ' out) · ' +
      totals.uncosted +
      ' uncosted entries';

    if (v.summary25)
      check(v.summary25 === summary, 'Trading figures changed. Request a new review');
    v.summary25 = summary;
  }
}
async function daily25(tx: Tx, p: string, c: Context, loc: string, day: string) {
  const [value] = await tx.$queryRaw<
    {
      events: number;
      sales: string;
      cash: string;
      bank: string;
      clearing: string;
      uncosted: number;
    }[]
  >`select count(*)::int events,coalesce(sum(amount) filter(where credit='Sales'),0)::text sales,coalesce(sum(case when debit='Cash' then amount when credit='Cash' then -amount end),0)::text cash,coalesce(sum(case when debit='Bank' then amount when credit='Bank' then -amount end),0)::text bank,coalesce(sum(case when debit='Settlement clearing' then amount when credit='Settlement clearing' then -amount end),0)::text clearing,count(*) filter(where amount is null)::int uncosted from store_effective24 where property_id=${p} and location=${loc} and (created at time zone ${c.property.timeZone})::date=${day}::date`;
  return value;
}
async function apply25(tx: Tx, p: string, c: Context, d: Doc, b: Command) {
  const { kind: k, data: v } = d,
    loc = d.source!,
    x = b.values;
  if (['CountZone', 'CaseFile'].includes(k)) {
    if (b.action === 'Accept25') {
      v.resolution = x.resolutionChoice;
      v.review = x.note;
      v.reviewedBy = x.signature;
      await tx.$executeRaw`update store_cases25 set closed=now() where document=${d.id}`;
    } else {
      if (k === 'CountZone') {
        const assigned = parseLines(c, v.lines, 'Enter'),
          counts = parseLines(c, x.lines, 'Enter');
        check(
          counts.length === assigned.length &&
            assigned.every((l) => counts.some((r) => r.item === l.item)),
          'Count every assigned SKU once',
        );
        const results = [];
        for (const line of counts) {
          const bal = await shiftBalance(tx, p, { ...d, item: line.item });
          results.push(line.sku + ' · counted ' + line.qty + ' · difference ' + (line.qty - bal.n));
        }
        v.varianceReport = results.join('\n');
        v.counted = x.lines;
      }
      delete v.approver;
      v.explanation = x.note;
      v.respondent = x.signature;
      d.state = 'Awaiting decision';
    }
    return;
  }
  await prepare25(tx, p, c, d);
  if (k === 'DepositTill') {
    await tx.$executeRaw`insert into store_bank25 values(${p},lower(${v.credit}),${d.id},${v.shiftChoice})`;
    await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'till/' + v.shiftChoice},${v.credit},'Bank','Cash',${money(v.total)})`;
  }
  if (k === 'PostStay') {
    const amounts = stayStatement.parse(JSON.parse(v.fingerprint).amounts),
      delta = JSON.parse(v.delta) as Record<string, number>;
    if (+v.advanceApplied) {
      await tx.$executeRaw`insert into store_subledger26(property_id,document,account,customer,location,amount,reference) values(${p},${d.id},'Guest advances',${v.stayChoice},${loc},${-Number(v.advanceApplied)},${'apply/' + d.id})`;
      await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'advance/' + d.id},${v.credit},'Guest advances','Room receivables',${+v.advanceApplied})`;
      delta.paid -= +v.advanceApplied;
    }
    for (const [event, debit, credit] of [
      ['rooms', 'Room receivables', 'Accommodation'],
      ['extras', 'Room receivables', 'Stay extras'],
      ['paid', v.tenderChoice, 'Room receivables'],
    ]) {
      const n = delta[event];
      if (!n) continue;
      await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'stay/' + v.stayChoice + '/' + amounts.revision + '/' + event},${v.credit},${n > 0 ? debit : credit},${n > 0 ? credit : debit},${Math.abs(n)})`;
    }
    await tx.$executeRaw`insert into store_folios25 values(${p},${v.stayChoice},${amounts.revision},${JSON.stringify(amounts)}::jsonb,${d.id}) on conflict(stay) do update set revision=excluded.revision,charges=excluded.charges,document=excluded.document`;
  }
  if (k === 'Route25')
    await tx.$executeRaw`insert into store_settings21(property_id,location,kind,data,document) values(${p},${loc},'Route25',${JSON.stringify(v)}::jsonb,${d.id}) on conflict(property_id,location,kind) do update set data=excluded.data,document=excluded.document`;
  if (k === 'TempSwap')
    await tx.$executeRaw`insert into store_swaps25(document,property_id,profile,until_day,parts) values(${d.id},${p},${v.profile25},${v.due}::date,${v.parts}::jsonb)`;
  if (k === 'Tender')
    for (const supplier of [v.supplier, v.vendor])
      await tx.$executeRaw`insert into store_portal25(id,property_id,document,supplier,channel,state,expires) values(${randomUUID()},${p},${d.id},${supplier},'quote','Queued',(${v.due}::date+1)::timestamp at time zone ${c.property.timeZone})`;
}

const workflows24: Record<string, [string, string[]]> = {
  AutoDep: ['Schedule monthly depreciation', ['source', 'asset', 'cadence', 'note']],
  Roster: ['Start multi-item shift', ['source', 'lines', 'signature', 'note']],
  BankBatch: [
    'Reconcile a settlement batch',
    ['source', 'credit', 'allocation', 'fees', 'net', 'note'],
  ],
  Award: ['Award supplier quotation', ['source', 'supplier', 'item', 'qty', 'note']],
  Buffet: [
    'Record buffet service',
    ['source', 'item', 'covers', 'prepared', 'topup', 'returned', 'discarded', 'note'],
  ],
  Breakdown: [
    'Log equipment downtime',
    ['source', 'asset', 'technician', 'minutes', 'repair', 'due', 'note'],
  ],
  Emergency: ['Request urgent transfer', ['source', 'destination', 'lines', 'reason', 'signature']],
  Claim: ['Investigate till difference', ['source', 'tag', 'direction', 'total', 'note']],
  Replacement: ['Plan asset replacement', ['source', 'asset', 'vendor', 'cost', 'due', 'note']],
  RecipeChange: [
    'Review recipe revision',
    ['source', 'item', 'recipe', 'yield', 'mode', 'allergy', 'note'],
  ],
};
Object.assign(fields, {
  recipient: 'Confirm registered supplier email to queue delivery',
  allocation: 'Payment reference, signed amount (one per line)',
  fees: 'Bank fees',
  net: 'Net bank deposit (negative for payout)',
  prepared: 'Initial portions',
  topup: 'Additional portions',
  returned: 'Unused portions returned',
  discarded: 'Portions wasted',
  technician: 'Assigned technician',
  minutes: 'Downtime in minutes',
  repair: 'Repair cost',
  allergy: 'Allergens reviewed and guest information checked',
});
for (const key of ['prepared', 'topup', 'returned', 'discarded', 'minutes']) numeric.add(key);
Object.assign(actions, {
  EndRoster: ['lines', 'signature', 'note'],
  ReviewRoster: ['reason', 'signature'],
});
Object.assign(commandNames, {
  EndRoster: 'Sign closing counts',
  ReviewRoster: 'Review handover and sign',
});

function amount24(raw: string, signed = false) {
  check(
    (signed ? /^-?\d{1,8}(\.\d{1,2})?$/ : /^\d{1,8}(\.\d{1,2})?$/).test(raw),
    'Use amounts with at most two decimal places',
  );
  const amount = Math.round(+raw * 100);
  check(Math.abs(amount) <= 2147483647, 'Amount outside range');
  return amount;
}
async function bank24(tx: Tx, p: string, c: Context, d: Doc, post: boolean) {
  const v = d.data,
    credit = v.credit.trim().toLowerCase(),
    fees = amount24(v.fees),
    net = amount24(v.net, true);
  const sites = new Map<string, string>();
  let parts = v.allocation.split(/\r?\n/);
  // An approved hotel-wide deposit can span outlets only via a single,
  // immutable merged receipt. Never trust client-supplied allocation amounts.
  if (v.allocation.startsWith('MERGED/')) {
    check(c.admin || c.accounts, 'Hotel-wide accounting access required');
    const group = await tx.auditLog.findFirst({
      where: { propertyId: p, action: 'payment.merged', targetId: v.allocation.slice(7) },
    });
    const receipt = (
      group?.after as unknown as { receipt: import('../finance/merged-payment.js').Receipt } | null
    )?.receipt;
    check(
      receipt &&
        receipt.method !== 'cash_on_delivery' &&
        receipt.outletId === d.source &&
        receipt.currency === c.property.baseCurrency,
      'Check the merged payment and collection outlet',
    );
    parts = receipt!.lines.map((l) => {
      sites.set(l.allocation, l.outletId);
      return l.allocation + ',' + (l.amountMinor / 100).toFixed(2);
    });
  }
  check(parts.length > 0 && parts.length <= 200, 'Use up to 200 payment lines');
  const [taken] = await tx.$queryRaw<
    unknown[]
  >`select 1 from store_settlements24 where property_id=${p} and reference=${credit} union all select 1 from store_reconciled23 where property_id=${p} and reference=${credit} union all select 1 from store_allocations26 where property_id=${p} and reference=${credit} union all select 1 from store_bank25 where property_id=${p} and reference=${credit} limit 1`;
  check(!taken, 'Bank reference already used');
  const [pending] = await tx.$queryRaw<
    unknown[]
  >`select 1 from store_documents where property_id=${p} and kind='BankBatch' and id<>${d.id} and state in ('Requested','Pending') and lower(trim(data->>'credit'))=${credit} limit 1`;
  check(!pending, 'A settlement with this reference is waiting for review');
  const ids = new Set<string>();
  let gross = 0;
  for (const line of parts) {
    const [ref, raw, extra] = line.split(/[,;\t]/).map((s) => s.trim());
    check(ref && raw && extra === undefined, 'Use payment ID or reference, amount');
    const amount = amount24(raw, true);
    check(amount, 'Each payment line needs a nonzero amount');
    const rows = await tx.$queryRaw<
      { id: string; paid: number; refund: number; applied: string; reversed: string }[]
    >`
     select t.id,t."amountMinor" paid,coalesce(t."refundedAmountMinor",0) refund,
     (case when r.payment is null then 0 else t."amountMinor" end + coalesce((select sum(amount) from store_settlements24 where payment=t.id and amount>0),0))::text applied,
     coalesce((select -sum(amount) from store_settlements24 where payment=t.id and amount<0),0)::text reversed
     from payments t join active_orders o on o.id=t."orderId" left join store_reconciled23 r on r.payment=t.id
     where (t.id=${ref} or t."providerRef"=${ref}) and o."propertyId"=${p} and o."outletId"=${sites.get(ref) ?? d.source} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and t.currency=o.currency and t.currency=${c.property.baseCurrency} and t.status in ('captured','refunded') and not exists(select from settlement_lines x where x."paymentId"=t.id) for update of t`;
    check(rows.length === 1, 'Find one captured or refunded payment in this outlet for ' + ref);
    const t = rows[0];
    check(!ids.has(t.id), 'Duplicate payment in batch');
    ids.add(t.id);
    check(
      amount > 0
        ? +t.applied + amount <= t.paid
        : +t.reversed - amount <= Math.min(t.refund, +t.applied),
      'Amount exceeds remaining capture or settled refund for ' + ref,
    );
    if (sites.size) {
      check(
        !t.refund && !+t.applied && t.paid === amount,
        'A merged payment was adjusted or settled. Review the individual allocations.',
      );
      const site = sites.get(ref)!;
      if (post && site !== d.source) {
        // Clear the receipt in its own outlet. The matching due-to and
        // due-from cancel at property level, leaving one net bank deposit.
        for (const [location, debit, creditAccount] of [
          [site, 'Department clearing', 'Settlement clearing'],
          [d.source, 'Settlement clearing', 'Department clearing'],
        ]) {
          await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount)
          values(${p},${location},${'batch/' + d.id + '/' + location + '/' + t.id},${v.credit},${debit},${creditAccount},${amount})`;
        }
      }
    }
    gross += amount;
    if (post)
      await tx.$executeRaw`insert into store_settlements24 values(${p},${d.id},${credit},${t.id},${amount})`;
  }
  check(net === gross - fees, 'Net deposit must equal signed payments less fees');
  v.gross = (gross / 100).toFixed(2);
  if (post) {
    for (const [key, account, n] of [
      ['cash', 'Bank', net],
      ['fee', 'Bank fees', fees],
    ] as const) {
      if (n)
        await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${d.source},${'batch/' + d.id + '/' + key},${v.credit},${n > 0 ? account : 'Settlement clearing'},${n > 0 ? 'Settlement clearing' : account},${Math.abs(n)})`;
    }
  }
}
async function request24(tx: Tx, p: string, c: Context, d: Doc) {
  const v = d.data,
    k = d.kind,
    loc = d.source!;
  if (k === 'AutoDep') {
    check(['Monthly', 'Off'].includes(v.cadence), 'Choose Monthly or Off');
    if (v.cadence !== 'Off')
      check(
        c.settings.some((r) => r.location === loc && r.kind === 'Depreciate:' + v.asset),
        'Approve asset cost and useful life first',
      );
  }
  if (k === 'BankBatch') await bank24(tx, p, c, d, false);
  if (k === 'Roster') {
    check(
      canAt(c, loc, 'Storekeeper', 'Store manager', 'Custodian'),
      'Choose a location assigned to you',
    );
    const lines = parseLines(c, v.lines, 'Enter');
    const existing = await tx.$queryRaw<
      { item: string | null; data: Values }[]
    >`select item,data from store_documents where property_id=${p} and source=${loc} and kind in ('Custody','Roster') and state='On shift'`;
    for (const l of lines) {
      check(
        !existing.some(
          (x) => x.item === l.item || lineListFrom(x.data).some((y) => y.item === l.item),
        ),
        'Another shift covers ' + l.sku,
      );
      const bal = await shiftBalance(tx, p, { ...d, item: l.item });
      check(
        l.qty === bal.n,
        'Opening count differs for ' + l.sku + '. Request an independent recount.',
      );
    }
    v.lineItems = JSON.stringify(lines);
    d.state = 'On shift';
  }
  if (k === 'Emergency') {
    check(loc !== d.destination, 'Choose another destination');
    const rows = parseLines(c, v.lines, 'Shipment');
    v.lineItems = JSON.stringify(rows);
    check(
      rows.every((l) => c.products.find((x) => x.id === l.item)?.stockTracked),
      'Choose tracked products',
    );
  }
  if (k === 'Buffet') {
    const available = +v.prepared + +v.topup,
      used = available - +v.returned;
    check(
      used >= +v.discarded && available <= 1000000000,
      'Returned and wasted portions exceed service',
    );
    const i = c.products.find((x) => x.id === d.item);
    check(
      i?.stockTracked && i.costPriceMinor != null && i.costPriceMinor > 0,
      'Choose a tracked, costed finished product',
    );
    v.served = String(used - +v.discarded);
    v.perGuest =
      c.property.baseCurrency + ' ' + ((used * i.costPriceMinor) / (100 * +v.covers)).toFixed(2);
    v.baseCost = String(i.costPriceMinor);
  }
  if (k === 'Breakdown' || k === 'Replacement') {
    const [asset] = await tx.$queryRaw<
      unknown[]
    >`select id from store_documents where property_id=${p} and source=${loc} and id=${v.asset} and kind='Asset' and state='Closed'`;
    check(asset, 'Choose an asset at this location');
    if (k === 'Breakdown') amount24(v.repair);
  }
  if (k === 'Award') {
    const offers = await tx.$queryRaw<
      { id: string; name: string; cost: string; ref: string }[]
    >`select distinct on(s.id) s.id,s.name,d.data->>'cost' cost,'ST-'||d.number ref from store_documents d join suppliers s on s.id=d.data->>'supplier' where d.property_id=${p} and d.kind='Quote' and s.status='active' and s."propertyId"=d.property_id and d.item=${d.item} and d.state='Closed' and d.data->>'due'>=${c.today} order by s.id,d.created desc,d.number desc`;
    const pick = offers.find((o) => o.id === v.supplier);
    check(pick && offers.length >= 2, 'Record current quotes from at least two suppliers');
    offers.sort((a, b) => +a.cost - +b.cost);
    v.comparison = offers.map((o) => o.name + ' ' + o.cost + ' ' + o.ref).join(' · ');
    v.chosen = pick.ref;
    v.unitPrice = pick.cost;
    v.lines = [c.products.find((i) => i.id === d.item)?.sku, v.qty, pick.cost].join(',');
  }
  if (k === 'RecipeChange') {
    units(v.yield);
    check(v.allergy === 'Confirmed', 'Confirm the allergen review first');
    const parts = await expandedRecipe(tx, p, c, v.recipe, d.item!);
    check(parts.length > 0, 'Enter ingredients');
    v.parts = JSON.stringify(parts);
    const [prev] = await tx.$queryRaw<
      { id: string }[]
    >`select id from store_documents where property_id=${p} and kind='Recipe' and item=${d.item} and state='Closed' order by created desc limit 1`;
    v.version = prev?.id || 'new';
  }
}
function lineListFrom(v: Values): Line[] {
  return JSON.parse(v.lineItems || '[]') as Line[];
}
async function post24(tx: Tx, p: string, c: Context, d: Doc, b: Command, user: string) {
  const v = d.data,
    k = d.kind,
    loc = d.source!;
  if (k === 'BankBatch') await bank24(tx, p, c, d, true);
  if (k === 'Roster') {
    if (b.action === 'EndRoster') {
      const closed = parseLines(c, b.values.lines, 'Enter'),
        opened = lineList(d);
      check(closed.length === opened.length, 'Count every opening SKU exactly once');
      const variance: string[] = [];
      const gaps = [];
      for (const l of opened) {
        const counted = closed.find((x) => x.item === l.item);
        check(counted, 'Missing ' + l.sku);
        const bal = await shiftBalance(tx, p, { ...d, item: l.item });
        gaps.push({ item: l.item, sku: l.sku, delta: counted.qty - bal.n });
        variance.push(
          l.sku +
            ' · opening ' +
            l.qty +
            ' · ledger ' +
            bal.n +
            ' · counted ' +
            counted.qty +
            ' · difference ' +
            (counted.qty - bal.n),
        );
      }
      v.lossRows = JSON.stringify(gaps);
      v.varianceReport = variance.join('\n');
      v.closedBy = b.values.signature;
      v.handover = b.values.note;
      d.state = 'Review roster';
      delete v.approver;
    } else {
      v.resolution = b.values.reason;
      v.reviewedBy = b.values.signature;
    }
  }
  if (k === 'Award' || k === 'RecipeChange' || k === 'Buffet') {
    const checked = { ...d, data: { ...v } };
    await request24(tx, p, c, checked);
    for (const key of ['chosen', 'comparison', 'parts', 'version', 'baseCost'])
      check(checked.data[key] === v[key], 'Underlying data changed. Submit for review again.');
  }
  if (k === 'Buffet') {
    for (const [label, n] of [
      ['department_issue', +v.served],
      ['waste', +v.discarded],
    ] as const)
      if (n)
        await movement(
          tx,
          p,
          user,
          d.item!,
          loc,
          -n,
          label,
          'buffet:' + b.request + ':' + label,
          d.ref + ' · ' + v.note,
        );
  }
  if (k === 'RecipeChange') {
    const recipe = {
      ...d,
      id: randomUUID(),
      ref: '',
      kind: 'Recipe',
      author: user,
      data: { recipe: v.recipe, mode: v.mode, yield: v.yield, note: 'Reviewed ' + d.ref },
    };
    await openDoc(tx, p, c, recipe);
    await refreshDependents(tx, p, c, recipe);
    v.applied = recipe.id;
  }
  if (k === 'Emergency') {
    const child: Doc = {
      ...d,
      id: randomUUID(),
      ref: '',
      kind: 'Shipment',
      state: 'Requested',
      data: {
        source: loc,
        destination: d.destination!,
        lines: v.lines,
        note: 'Urgent ' + d.ref + ' ' + v.reason,
      },
    };
    await openDoc(tx, p, c, child);
    const [ref] = await tx.$queryRaw<
      { ref: string }[]
    >`select 'ST-'||number as ref from store_documents where id=${child.id}`;
    v.transfer = ref.ref;
  }
}

const workflows23: Record<string, [string, string[]]> = {
  Custody: ['Open a counted shift', ['source', 'item', 'count', 'note']],
  Keg: [
    'Reconcile keg dispensing',
    ['source', 'item', 'tag', 'capacity', 'meter', 'actual', 'note'],
  ],
  LinenLife: [
    'Record linen wash or retirement',
    ['source', 'item', 'tag', 'cycles', 'retired', 'note'],
  ],
  Spare: ['Issue repair parts', ['source', 'asset', 'item', 'qty', 'note']],
  Refill: ['Restock room to standard', ['source', 'room', 'item', 'count', 'note']],
  Depreciation: ['Post one scheduled depreciation month', ['source', 'asset', 'month', 'note']],
  MatchBank: ['Match bank credit to payment', ['source', 'paymentRef', 'credit', 'total', 'note']],
  Equipment: [
    'Register scanner, scale or printer',
    ['source', 'deviceKind', 'tag', 'name', 'note'],
  ],
  ForecastPlan: [
    'Plan production from expected covers',
    ['source', 'item', 'covers', 'servings', 'buffer', 'note'],
  ],
  Substitute: [
    'Approve ingredient substitution',
    ['source', 'item', 'alternate', 'qty', 'measure', 'due', 'note'],
  ],
  TenderReview: [
    'Score a supplier delivery',
    ['source', 'supplier', 'tag', 'quality', 'accuracy', 'note'],
  ],
  ClearRoom: ['Confirm room release after inspection', ['source', 'room', 'note']],
};
Object.assign(fields, {
  meter: 'Dispensed volume in ml',
  cycles: 'Additional wash cycles',
  retired: 'Units retired from stock',
  month: 'Depreciation month (YYYY-MM)',
  paymentRef: 'Payment ID or provider reference',
  deviceKind: 'Equipment type',
  covers: 'Expected guests',
  servings: 'Portions per 100 guests',
  alternate: 'Replacement ingredient',
  measure: 'Equivalent replacement units',
  quality: 'Quality score (1–5)',
  accuracy: 'Delivery accuracy (1–5)',
});
for (const key of [
  'meter',
  'cycles',
  'retired',
  'covers',
  'servings',
  'measure',
  'quality',
  'accuracy',
])
  numeric.add(key);
Object.assign(actions, { CloseShift: ['count', 'note'], ResolveShift: ['reason'] });
Object.assign(commandNames, {
  CloseShift: 'Count at handover',
  ResolveShift: 'Record investigation outcome',
});
async function shiftBalance(tx: Tx, p: string, d: Doc) {
  const [bal] = await tx.$queryRaw<
    { n: number; rev: number }[]
  >`select "onHand" n,revision rev from stock_balances where "propertyId"=${p} and "menuItemId"=${d.item} and "locationKey"=${d.source} for update`;
  check(bal, 'Open a stock balance first');
  return bal;
}
async function request23(tx: Tx, p: string, c: Context, d: Doc) {
  const v = d.data,
    k = d.kind;
  if (k === 'Custody') {
    check(
      canAt(c, d.source, 'Storekeeper', 'Custodian', 'Store manager'),
      'Choose an assigned location',
    );
    const [existing] = await tx.$queryRaw<
      { id: string }[]
    >`select id from store_documents where property_id=${p} and kind='Custody' and item=${d.item} and source=${d.source} and state='On shift'`;
    const [roster] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_documents d cross join lateral jsonb_array_elements((d.data->>'lineItems')::jsonb) x where property_id=${p} and source=${d.source} and kind='Roster' and state='On shift' and x->>'item'=${d.item} limit 1`;
    check(!existing && !roster, 'Another shift is already responsible for these units');
    const bal = await shiftBalance(tx, p, d);
    check(
      +v.count === bal.n,
      'Opening count differs. Complete an independent recount before taking custody.',
    );
    v.opened = String(bal.n);
    d.state = 'On shift';
  }
  if (['LinenLife', 'Spare', 'Refill', 'Keg'].includes(k))
    check(c.products.find((i) => i.id === d.item)?.stockTracked, 'Select a tracked product');
  if (k === 'Keg') {
    check(
      +v.meter <= +v.capacity && +v.actual <= +v.capacity,
      'Check measured volume against keg capacity',
    );
    v.discrepancyMl = String(+v.actual + +v.meter - +v.capacity);
  }
  if (k === 'TenderReview') check(+v.quality <= 5 && +v.accuracy <= 5, 'Use scores from 1 to 5');
  if (k === 'ForecastPlan') {
    check(
      +v.buffer <= 100 && +v.covers <= 100000 && +v.servings <= 10000,
      'Check covers, servings and buffer percent',
    );
    v.planned = String(Math.ceil((+v.covers * +v.servings * (100 + +v.buffer)) / 10000));
  }
  if (k === 'Substitute') {
    const a = c.products.find((i) => i.id === d.item),
      b = c.products.find((i) => i.id === v.alternate);
    check(
      a &&
        b &&
        a.id !== b.id &&
        a.costPriceMinor != null &&
        a.costPriceMinor > 0 &&
        b.costPriceMinor != null &&
        b.costPriceMinor > 0,
      'Select two costed ingredients',
    );
    const diff = +v.measure * b.costPriceMinor - +v.qty * a.costPriceMinor;
    check(Number.isSafeInteger(diff), 'Check substitution quantities');
    v.costChange = c.property.baseCurrency + ' ' + (diff / 100).toFixed(2);
  }
  if (k === 'Depreciation')
    check(
      /^\d{4}-(0[1-9]|1[0-2])$/.test(v.month) && v.month < c.today.slice(0, 7),
      'Choose a completed month',
    );
  if (k === 'Refill' || k === 'ClearRoom') {
    const room = await tx.room.findFirst({ where: { propertyId: p, number: v.room } });
    check(room, 'Choose a hotel room');
    if (k === 'Refill') {
      const [par] = await tx.$queryRaw<
        { target: string }[]
      >`select data->>'target' target from store_documents where property_id=${p} and kind='Par' and state='Closed' and item=${d.item} and source=${d.source} and data->>'room'=${v.room} order by updated desc limit 1`;
      check(par && +par.target > +v.count, 'Check approved room standard and physical count');
      v.qty = String(+par.target - +v.count);
    }
  }
}
async function post23(tx: Tx, p: string, c: Context, d: Doc, b: Command, user: string) {
  const v = d.data,
    k = d.kind,
    loc = d.source!;
  if (k === 'Custody') {
    if (b.action === 'CloseShift') {
      const bal = await shiftBalance(tx, p, d);
      v.closed = b.values.count;
      v.expected = String(bal.n);
      v.netMovement = String(bal.n - Number(v.opened));
      v.difference = String(+v.closed - bal.n);
      v.handover = b.values.note;
      d.state = +v.difference ? 'Investigate shift' : 'Review shift';
      delete v.approver;
    } else v.resolution = b.values.reason;
  }
  if (k === 'Spare') {
    const [found] = await tx.$queryRaw<
      { id: string }[]
    >`select id from store_documents where property_id=${p} and kind='Asset' and id=${v.asset} and state='Closed' and source=${loc}`;
    check(found, 'Select equipment at this location');
  }
  if (k === 'ClearRoom') {
    const [ready] = await tx.$queryRaw<
      { result: string }[]
    >`select data->>'result' result from store_documents where property_id=${p} and kind='InspectionRoom' and state='Closed' and data->>'room'=${v.room} and updated>=${d.created}::timestamptz-interval '24 hours' and updated>=now()-interval '24 hours' order by updated desc limit 1`;
    const pending = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_documents where property_id=${p} and kind in ('RoomTask','InspectionRoom') and data->>'room'=${v.room} and state not in ('Rejected','Cancelled','Closed') limit 1`;
    check(
      ready?.result === 'Passed' && !pending.length,
      'Resolve pending room tasks and obtain a passing inspection within 24 hours',
    );
  }
  if (k === 'Refill') {
    const qty = v.qty;
    await request23(tx, p, c, d);
    check(v.qty === qty, 'Room standard changed. Review again');
  }
  if (k === 'Spare' || k === 'Refill' || (k === 'LinenLife' && +v.retired)) {
    await movement(
      tx,
      p,
      user,
      d.item!,
      loc,
      -Number(k === 'LinenLife' ? v.retired : v.qty),
      k === 'LinenLife' ? 'waste' : 'department_issue',
      'stock-doc:' + b.request,
      d.ref + ' · ' + v.note,
    );
  }
  if (k === 'MatchBank') {
    const pay = await tx.$queryRaw<
      { id: string }[]
    >`select t.id from payments t join active_orders o on o.id=t."orderId" where o."propertyId"=${p} and o."outletId"=${loc} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and t.status='captured' and t.currency=${c.property.baseCurrency} and o.currency=t.currency and coalesce(t."refundedAmountMinor",0)=0 and (t.id=${v.paymentRef} or t."providerRef"=${v.paymentRef}) and t."amountMinor"=${money(v.total)} and not exists(select from settlement_lines x where x."paymentId"=t.id) for update of t`;
    check(pay.length === 1, 'Match one captured payment by location, amount and reference');
    const [split] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_settlements24 where property_id=${p} and (payment=${pay[0].id} or reference=${v.credit.toLowerCase()}) union all select 1 from store_allocations26 where property_id=${p} and reference=${v.credit.toLowerCase()} union all select 1 from store_bank25 where property_id=${p} and reference=${v.credit.toLowerCase()} limit 1`;
    check(!split, 'Payment or reference already allocated to a settlement batch');
    check(
      await tx.$executeRaw`insert into store_reconciled23 values(${p},${v.credit.toLowerCase()},${pay[0].id},${d.id}) on conflict do nothing`,
      'Bank credit or payment already reconciled',
    );
    await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'bank/' + d.id},${v.credit},'Bank','Settlement clearing',${money(v.total)})`;
  }
  if (k === 'Depreciation') {
    const [schedule] = await tx.$queryRaw<
      { data: Values; started: string }[]
    >`select data,to_char(updated at time zone ${c.property.timeZone},'YYYY-MM') started from store_documents where property_id=${p} and source=${loc} and kind='Depreciate' and data->>'asset'=${v.asset} and state='Closed' order by updated desc limit 1`;
    check(schedule && v.month >= schedule.started, 'No effective depreciation schedule');
    const start = new Date(schedule.started + '-01T00:00:00Z'),
      month = new Date(v.month + '-01T00:00:00Z');
    const index =
        12 * (month.getUTCFullYear() - start.getUTCFullYear()) +
        month.getUTCMonth() -
        start.getUTCMonth(),
      life = +schedule.data.months,
      cost = money(schedule.data.cost);
    check(index < life, 'Beyond useful life');
    const amount = Math.round((cost * (index + 1)) / life) - Math.round((cost * index) / life);
    const [posted] = await tx.$queryRaw<
      { sum: string }[]
    >`select coalesce(sum(amount),0)::text sum from store_postings where property_id=${p} and starts_with(event,${'dep/' + v.asset + '/'})`;
    check(+posted.sum + amount <= cost, 'Depreciation would exceed asset cost');
    check(
      await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount,created) values(${p},${loc},${'dep/' + v.asset + '/' + v.month},${d.ref},'Depreciation','Accumulated depreciation',${amount},((${v.month + '-01'}::date+interval '1 month') at time zone ${c.property.timeZone})-interval '1 millisecond') on conflict do nothing`,
      'Month already posted',
    );
    v.postedCost = (amount / 100).toFixed(2);
  }
}

const workflows22: Record<string, [string, string[]]> = {
  ApprovalRule: ['Set purchase review stages', ['source', 'reviewMode', 'limit', 'note']],
  Capacity: ['Map storage capacity', ['source', 'zone', 'capacity', 'note']],
  Contract: [
    'Record supplier contract price',
    ['source', 'supplier', 'item', 'vendorCode', 'cost', 'due', 'note'],
  ],
  VendorBalance: ['Reconcile supplier statement', ['supplier', 'actual', 'credit', 'note']],
  Inspection: ['Record cold storage inspection', ['source', 'temperature', 'result', 'note']],
  Account: ['Create ledger account', ['name', 'classification', 'note']],
  Entry: [
    'Post opening or adjusting entry',
    ['source', 'debit', 'creditAccount', 'total', 'credit', 'note'],
  ],
  ClosePeriod: ['Close inventory accounts through date', ['cutoff', 'note']],
  ReopenPeriod: ['Reopen latest closed period', ['cutoff', 'note']],
  Bottle: [
    'Measure beverage by weight',
    ['source', 'item', 'tag', 'gross', 'tare', 'density', 'note'],
  ],
  Serving: [
    'Calculate fully loaded portion cost',
    ['source', 'item', 'cost', 'qty', 'lossRate', 'overhead', 'total', 'note'],
  ],
  Returnables: [
    'Reconcile bottles, crates or kegs',
    ['source', 'supplier', 'item', 'qty', 'actual', 'note'],
  ],
  Found: ['Log found property', ['source', 'room', 'name', 'tag', 'note']],
  LaundryBatch: ['Dispatch laundry for tracking', ['source', 'tag', 'item', 'qty', 'due', 'note']],
  InspectionRoom: ['Record room inspection', ['source', 'room', 'result', 'note']],
  CarePlan: ['Schedule equipment servicing', ['source', 'asset', 'cadence', 'note']],
  Gift: ['Approve complimentary stock issue', ['source', 'lines', 'note']],
  SwitchShared: ['Return outlet sales to shared stock', ['source', 'item', 'note']],
};
for (const [key, [label, keys]] of Object.entries({
  ...workflows22,
  ...workflows23,
  ...workflows24,
  ...workflows25,
  ...workflows26,
  ...workflows27,
})) {
  controls[key] = keys;
  commandNames[key] = label;
}
Object.assign(fields, {
  stage28: 'Review type',
  reviewMode: 'Purchase approval route',
  capacity: 'Capacity in base units',
  vendorCode: 'Supplier product code',
  temperature: 'Temperature in °C',
  result: 'Inspection result',
  classification: 'Account class',
  debit: 'Debit account',
  creditAccount: 'Credit account',
  cutoff: 'Period end (YYYY-MM-DD)',
  gross: 'Gross weight (g)',
  tare: 'Empty weight (g)',
  density: 'Density in mg/ml (water = 1000)',
  lossRate: 'Preparation loss in basis points (100 = 1%)',
  overhead: 'Labour and overhead per batch in minor units',
  damaged: 'Damaged units',
  receivedClean: 'Clean units returned',
  claimant: 'Collection receipt reference',
  expectedDate: 'Expected delivery (YYYY-MM-DD)',
});
for (const k of [
  'gross',
  'tare',
  'density',
  'capacity',
  'lossRate',
  'overhead',
  'damaged',
  'receivedClean',
])
  numeric.add(k);
Object.assign(actions, {
  Endorse: ['note'],
  EmailOrder: ['recipient', 'signature'],
  Acknowledge: ['expectedDate', 'note'],
  Collect: ['claimant', 'note'],
  InspectLaundry: ['receivedClean', 'damaged', 'note'],
  ResolveLaundry: ['reason'],
});
Object.assign(commandNames, {
  Endorse: 'Endorse for final approval',
  EmailOrder: 'Email approved order to supplier',
  Acknowledge: 'Record supplier acknowledgement',
  Collect: 'Confirm collection',
  InspectLaundry: 'Inspect laundry return',
  ResolveLaundry: 'Resolve damage or shortage',
});
function secondReview(c: Context, d: Doc) {
  const rule = c.settings.find((s) => s.location === d.source && s.kind === 'ApprovalRule');
  return (
    rule?.data.reviewMode === 'Two independent reviews' &&
    (d.kind === 'Purchase' ? money(d.data.cost) * +d.data.qty : +d.data.amount) >=
      +rule.data.limit * 100
  );
}
async function extraRequest(tx: Tx, p: string, c: Context, d: Doc) {
  const v = d.data,
    k = d.kind;
  if (['ClosePeriod', 'ReopenPeriod'].includes(k))
    check(
      z.string().date().safeParse(v.cutoff).success && v.cutoff < c.today,
      'Close completed local days only',
    );
  if (k === 'Entry') check(v.debit !== v.creditAccount, 'Choose different accounts');
  if (k === 'Serving') {
    check(+v.lossRate < 10000, 'Loss must be less than 100%');
    const per = Math.ceil(
      ((money(v.cost) * 10000) / (10000 - Number(v.lossRate)) + Number(v.overhead)) / units(v.qty),
    );
    check(Number.isSafeInteger(per), 'Check cost and yield');
    v.portionCost = (per / 100).toFixed(2);
    v.margin = ((1 - per / money(v.total)) * 100).toFixed(2) + '%';
  }
  if (k === 'Bottle') {
    check(+v.gross >= +v.tare, 'Gross weight must include the empty bottle');
    v.volumeMl = String(Math.round(((+v.gross - Number(v.tare)) * 1000) / Number(v.density)));
  }
  if (k === 'Inspection')
    check(
      /^-?\d{1,3}(\.\d{1,2})?$/.test(v.temperature) &&
        +v.temperature >= -100 &&
        +v.temperature <= 150,
      'Check temperature',
    );
  if (k === 'Returnables') v.difference = String(+v.actual - Number(v.qty));
  if (k === 'Found' || k === 'LaundryBatch') {
    const [existing] = await tx.$queryRaw<
      { id: string }[]
    >`select id from store_documents where property_id=${p} and kind=${k} and lower(data->>'tag')=lower(${v.tag}) and state not in ('Closed','Rejected','Cancelled')`;
    check(!existing, 'Reference already in use');
    d.state = k === 'Found' ? 'In custody' : 'At laundry';
  }
  if (k === 'SwitchShared') {
    const listing = await tx.outletMenuItem.findFirst({
      where: { outletId: d.source!, menuItemId: d.item!, stockMode: 'outlet' },
    });
    check(listing, 'Choose a product using outlet stock');
    v.listing = listing.id;
    v.listingRevision = String(listing.revision);
  }
  if (k === 'Gift') {
    const lines = parseLines(c, v.lines, 'Shipment');
    check(
      lines.every((l) => c.products.some((i) => i.id === l.item && i.stockTracked)),
      'Select tracked products',
    );
    v.lineItems = JSON.stringify(lines);
    v.lines = readable(lines, c);
  }
}
async function postExtra(tx: Tx, p: string, c: Context, d: Doc, b: Command, user: string) {
  const v = d.data,
    k = d.kind,
    x = b.values,
    loc = d.source!;
  if (k === 'Gift') {
    for (const l of lineList(d))
      await movement(
        tx,
        p,
        user,
        l.item,
        loc,
        -l.qty,
        'complimentary',
        d.id + ':gift:' + l.item,
        d.ref + ' · ' + v.note,
      );
  }
  if (k === 'SwitchShared') {
    const balances = await tx.stockBalance.findMany({
      where: { propertyId: p, menuItemId: d.item!, locationKey: { in: ['shared', loc] } },
    });
    check(
      balances.some((a) => a.locationKey === 'shared') && balances.every((a) => !a.reserved),
      'Open shared stock and resolve all reservations first',
    );
    const changed = await tx.outletMenuItem.updateMany({
      where: {
        id: v.listing,
        outletId: loc,
        menuItemId: d.item!,
        stockMode: 'outlet',
        revision: +v.listingRevision,
      },
      data: { stockMode: 'shared', supplyLocation: null, revision: { increment: 1 } },
    });
    if (!changed.count) stale();
  }
  if (k === 'InspectionRoom' || k === 'Inspection') {
    if (v.result === 'Failed') v.followUp = 'Inspection failed · review required';
  }
  if (k === 'Found') {
    v.claimant = x.claimant;
    v.collection = x.note;
  }
  if (k === 'LaundryBatch') {
    if (b.action === 'InspectLaundry') {
      const missing = +v.qty - Number(x.receivedClean) - Number(x.damaged);
      check(missing >= 0, 'Returned quantities exceed dispatch');
      Object.assign(v, {
        missing: String(missing),
        inspector: user,
        inspection: x.note,
        receivedClean: x.receivedClean,
        damaged: x.damaged,
      });
      if (missing || +x.damaged) d.state = 'Laundry discrepancy';
    } else v.resolution = x.reason;
  }
  if (k === 'Account') {
    check(/^[\p{L}\d][\p{L}\d &./()-]{1,63}$/u.test(v.name), 'Use a valid account name');
    check(
      await tx.$executeRaw`insert into store_accounts22(property_id,account,category,document) values(${p},${v.name},${v.classification},${d.id}) on conflict do nothing`,
      'Account already exists',
    );
  }
  if (k === 'Entry') {
    const list = c.options.debit;
    check(
      [v.debit, v.creditAccount].every((a) => list.some((i) => i.id === a)),
      'Review account selection',
    );
    check(
      await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${loc},${'manual/' + v.credit.toLowerCase()},${d.ref + ' · ' + v.credit},${v.debit},${v.creditAccount},${money(v.total)}) on conflict do nothing`,
      'Reference already posted',
    );
  }
  if (k === 'VendorBalance') {
    const [record] = await tx.$queryRaw<
      { balance: string }[]
    >`select coalesce(sum(amount-paid-credited),0)::text as balance from store_finance where property_id=${p} and supplier=${v.supplier} and expense is not null`;
    v.balance = record.balance;
    v.difference = String(+v.actual - Number(record.balance));
  }
  if (k === 'ClosePeriod' || k === 'ReopenPeriod') {
    if (k === 'ClosePeriod') {
      const [pending] = await tx.$queryRaw<
        unknown[]
      >`select 1 from store_documents where property_id=${p} and kind in ('OpeningLedger','StatementCase') and state='Requested' and (created at time zone ${c.property.timeZone})::date<=${v.cutoff}::date limit 1`;
      check(!pending, 'Resolve opening journals and unmatched payment cases for this period first');
    }
    await periodGuard(tx, p, k, v.cutoff, c.property.timeZone);
    const [last] = await tx.$queryRaw<
      { day: string }[]
    >`select through_day::text as day from store_periods22 where property_id=${p} and opened_by is null order by through_day desc limit 1`;
    if (k === 'ReopenPeriod') {
      check(last?.day === v.cutoff, 'Reopen the latest period first');
      await tx.$executeRaw`update store_periods22 set opened_by=${d.id} where property_id=${p} and through_day=${v.cutoff}::date and opened_by is null`;
    } else {
      check(
        v.cutoff < c.today && (!last || v.cutoff > last.day),
        'Choose a completed date after the last close',
      );
      const entries = await tx.$queryRaw<
        { debit: string; credit: string; total: string | null; missing: number }[]
      >`select debit,credit,sum(amount)::text total,count(*) filter(where amount is null)::int missing from store_postings where property_id=${p} and (created at time zone ${c.property.timeZone})::date<=${v.cutoff}::date group by 1,2`;
      check(
        entries.length && entries.every((e) => !e.missing),
        'Post all costs before closing a non-empty period',
      );
      const [unknown] = await tx.$queryRaw<
        unknown[]
      >`select 1 from store_effective24 where property_id=${p} and created<(${v.cutoff}::date+1)::timestamp at time zone ${c.property.timeZone} and amount is null limit 1`;
      check(!unknown, 'Resolve missing journal costs first');
      await tx.$executeRaw`insert into store_closed24(document,property_id,location,created,event,reference,debit,credit,amount) select ${d.id},property_id,location,created,event,reference,debit,credit,amount from store_effective24 where property_id=${p} and created<(${v.cutoff}::date+1)::timestamp at time zone ${c.property.timeZone}`;
      await tx.$executeRaw`insert into store_periods22 values(${p},${v.cutoff}::date,${d.id},${JSON.stringify(entries)}::jsonb,null,now())`;
    }
  }
}

Object.assign(requestForms, extra, controls);
Object.assign(actions, {
  Pick: ['lines', 'signature', 'note'],
  CheckIn: ['lines', 'signature', 'note'],
  Unload: ['lines', 'note'],
  Bill: ['lines', 'invoice', 'total', 'due', 'expense'],
  Enter: ['lines'],
  Finish: ['signature', 'note'],
  Release: ['reason'],
  ReviewCount: ['lines'],
  Investigate: ['note'],
  Complete: ['signature', 'note'],
  Remit: ['note'],
  Reopen: ['reason'],
  Shortage: ['reason'],
  ReturnShort: ['note'],
});
Object.assign(fields, {
  lines: 'SKU, quantity · one line per product',
  lock: 'Movement control',
  member: 'Staff member',
  duty: 'Responsibility',
  limit: 'Approval ceiling in hotel currency (0 blocks spending)',
  frequency: 'Report delivery',
  bin: 'Aisle / rack / shelf',
  size: 'Base units per container',
  bottles: 'Unopened containers',
  signature: 'Sign with your full staff name',
  bill: 'Approved outstanding invoice',
});
numeric.add('size');
numeric.add('bottles');
numeric.add('limit');
Object.assign(commandNames, {
  Intake: 'Opening stock import',
  Order: 'Multi-item purchase order',
  Shipment: 'Multi-item requisition',
  Stocktake: 'Start stocktake / daily close',
  Delegate: 'Store responsibilities',
  Pour: 'Measure open bottles',
  Subscribe: 'Schedule my stock digest',
  Bin: 'Assign storage bin',
  Pack: 'Add package barcode',
  Offer: 'Supplier quotation',
  Incident: 'Report discrepancy',
  Payment: 'Record supplier payment',
  Pick: 'Dispatch selected quantities',
  CheckIn: 'Confirm physical delivery',
  Unload: 'Receive supplier delivery',
  Bill: 'Match supplier invoice',
  Enter: 'Save counts',
  Finish: 'Submit signed count',
  ReviewCount: 'Independent recount',
  Complete: 'Approve and close',
  Shortage: 'Write off undelivered units',
  ReturnShort: 'Return missing stock',
  Release: 'Unfreeze stock',
  Remit: 'Confirm recorded payment',
});
function lineList(d: Doc): Line[] {
  return JSON.parse(d.data.lineItems || '[]') as Line[];
}
function readable(lines: Line[], c: Context, blind = false) {
  return lines
    .map((l) =>
      [
        l.sku,
        c.products.find((i) => i.id === l.item)?.baseNameI18n &&
          (c.products.find((i) => i.id === l.item)!.baseNameI18n as Values).en,
        blind ? '' : l.qty + ' ' + (l.unit || 'units'),
        l.cost != null && !blind ? '@ ' + (l.cost / 100).toFixed(2) : '',
        l.sent != null ? 'Dispatched ' + l.sent : '',
        l.received != null ? 'Received ' + l.received : '',
        l.billed != null ? 'Invoiced ' + l.billed : '',
        l.lot || '',
        l.expires || '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
    .join('\n');
}
function parseLines(c: Context, raw: string, mode: string) {
  const seen = new Set<string>();
  const result = raw
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [sku, q, cost, lot, expires, ...other] = line.split(/[,;\t]/).map((s) => s.trim());
      const product = c.products.find((i) => i.sku.toLowerCase() === sku.toLowerCase());
      check(product && !seen.has(product.id), 'Unknown or repeated SKU ' + sku);
      seen.add(product.id);
      const count = ['Enter', 'ReviewCount', 'CheckIn'].includes(mode);
      const priced = ['Order', 'Intake', 'Offer', 'Unload'].includes(mode);
      check(
        !other.length &&
          (priced || !cost) &&
          ((!lot && !expires) || ['Intake', 'Unload'].includes(mode)),
        'Check columns for ' + sku,
      );
      if (['Intake', 'Unload'].includes(mode))
        check(
          lot &&
            lot.length <= 100 &&
            (!expires || (z.string().date().safeParse(expires).success && expires >= c.today)),
          'Provide a batch and a valid expiry date for ' + sku,
        );
      return {
        item: product.id,
        sku: product.sku,
        unit: product.stockUnit,
        qty: units(q, count),
        cost: priced ? money(cost) : undefined,
        lot,
        expires,
      } as Line;
    });
  check(result.length > 0 && result.length <= 500, 'Use 1 to 500 products');
  return result;
}
type Assignment = { location: string; duty: string; ceiling: number };
const canAt = (c: Context, loc: string | null, ...jobs: string[]) =>
  c.admin || c.duties.some((a) => a.location === loc && jobs.includes(a.duty));
function permissions(c: Context, d: Doc, who: string): string[] | undefined {
  const owner = d.author === who,
    source = canAt(c, d.source, 'Custodian', 'Store manager'),
    manager = canAt(c, d.source, 'Store manager'),
    finance = c.admin || c.accounts;
  const count = source || canAt(c, d.source, 'Counter');
  if (d.state === 'Closed' || terminal.includes(d.state)) return [];
  if (d.kind === 'Stocktake') {
    const cancel = manager ? ['Cancel', 'Release'] : [];
    if (d.state === 'Counting') return [...(count ? ['Enter', 'Finish'] : []), ...cancel];
    if (d.state === 'Recount')
      return [
        ...(count && !JSON.parse(d.data.counters || '[]').includes(who) ? ['ReviewCount'] : []),
        ...cancel,
      ];
    if (d.state === 'Review')
      return manager && !JSON.parse(d.data.counters || '[]').includes(who)
        ? ['Complete', 'Reopen', 'Cancel']
        : manager
          ? ['Reopen', 'Cancel']
          : [];
  }
  if (d.kind === 'Incident') return !owner && manager ? ['Investigate'] : [];
  if (d.kind === 'Payment') return owner ? ['Cancel'] : finance ? ['Remit', 'Reject'] : [];
  if (d.state === 'Requested' && bulk.includes(d.kind)) {
    const ok =
      c.admin ||
      (manager &&
        (d.kind !== 'Order' ||
          c.duties.some(
            (a) =>
              a.location === d.source &&
              a.duty === 'Store manager' &&
              a.ceiling >= Number(d.data.amount),
          )));
    return owner ? ['Cancel'] : ok ? ['Approve', 'Reject'] : [];
  }
  if (d.kind === 'Order') {
    if (d.state === 'Matched') return finance && who !== d.data.invoicedBy ? ['Post'] : [];
    return [
      ...(source && d.state !== 'Received' ? ['Unload'] : []),
      ...(finance && lineList(d).some((l) => (l.received || 0) > (l.billed || 0)) ? ['Bill'] : []),
      ...(manager && d.state === 'Ordered' ? ['Cancel'] : []),
    ];
  }
  if (d.kind === 'Shipment') {
    if (d.state === 'Approved')
      return [
        ...(source ? ['Pick'] : []),
        ...(manager && !lineList(d).some((l) => l.sent) ? ['Cancel'] : []),
      ];
    if (d.state === 'In transit')
      return c.stock && (!c.scope || c.scope.has(d.destination!)) && d.data.dispatcher !== who
        ? ['CheckIn']
        : [];
    if (d.state === 'Discrepancy')
      return manager && d.data.receiver !== who ? ['ReturnShort', 'Shortage'] : [];
  }
  return undefined;
}
async function receiveLine(
  tx: Tx,
  p: string,
  d: Doc,
  l: Line,
  user: string,
  key: string,
  kind: string,
) {
  await tx.$queryRaw`select set_config('hotelqr.unit_price',${String(l.cost)},true)`;
  const id = await movement(
    tx,
    p,
    user,
    l.item,
    d.source!,
    l.qty,
    kind,
    key,
    d.ref + ' · ' + l.lot,
  );
  await tx.$queryRaw`select set_config('hotelqr.unit_price','',true)`;
  await tx.$executeRaw`update store_costs set price=${l.cost} where movement=(select id from stock_movements where "propertyId"=${p} and "eventKey"=${key})`;
  await tx.$executeRaw`insert into sku_lots(property_id,balance_id,receipt,lot,expires,remaining,unit_cost) values(${p},${id},${d.id},${l.lot},${l.expires || null}::date,${l.qty},${l.cost})`;
}
type CountMap = Record<string, { n: number; staff: string }>;
type Session = { snapshot: Line[]; counts: CountMap; frozen_until: Date | null };
async function snapshot(tx: Tx, p: string, c: Context, loc: string) {
  const rows = await tx.stockBalance.findMany({
    where: { propertyId: p, locationKey: loc, menuItem: { stockTracked: true } },
  });
  const items = new Map(c.products.map((i) => [i.id, i]));
  return rows
    .map((b) => {
      const i = items.get(b.menuItemId);
      check(i, 'Count requires full access to the location');
      return {
        item: i.id,
        sku: i.sku,
        unit: i.stockUnit,
        qty: b.onHand,
        revision: b.revision,
        cost: i.costPriceMinor ?? undefined,
      };
    })
    .sort((a, b) => a.item.localeCompare(b.item));
}
async function register(tx: Tx, p: string, c: Context, d: Doc) {
  const { data: v, kind, source: loc, author } = d;
  if (kind === 'Delegate') {
    const member = await tx.user.findFirst({ where: { id: v.member, status: 'active' } });
    check(member && +v.limit <= 21474836, 'Invalid staff or limit');
    if (v.duty !== 'Remove')
      check(
        await tx.roleAssignment.count({
          where: { userId: v.member, propertyId: p, OR: [{ outletId: null }, { outletId: loc }] },
        }),
        'Staff member has no assignment at this location',
      );
    if (v.duty === 'Remove')
      await tx.$executeRaw`delete from store_delegations where property_id=${p} and staff=${v.member} and location=${loc}`;
    else
      await tx.$executeRaw`insert into store_delegations values(${p},${v.member},${loc},${v.duty},${+v.limit * 100}) on conflict(property_id,staff,location) do update set duty=excluded.duty,ceiling=excluded.ceiling`;
  } else if (kind === 'Subscribe') {
    await tx.$executeRaw`insert into store_subscriptions(property_id,staff,frequency,next_run) values(${p},${author},${v.frequency},now()) on conflict(property_id,staff) do update set frequency=excluded.frequency,next_run=now(),last_report=null`;
  } else if (kind === 'Pack') {
    const norm = retailCode(v.sku);
    check(
      norm &&
        !c.products.some(
          (i) => retailCode(i.sku) === norm || i.sku.toUpperCase() === v.sku.toUpperCase(),
        ),
      'Invalid or reserved package barcode',
    );
    check(
      /^[0-9A-Z-]{4,64}$/.test(norm) && +v.size <= 99,
      'Use an alphanumeric package code and a valid pack size',
    );
    const details = { item: d.item, code: v.sku, units: +v.size, label: v.name, stockOnly: true };
    const [opt] = await tx.$queryRaw<
      { approval: boolean }[]
    >`select settings->>'approval'='true' approval from sku_options where property_id=${p} for update`;
    const status = opt?.approval ? 'pending' : 'active';
    v.barcodeStatus = status;
    check(v.name.length >= 2 && v.name.length <= 64, 'Check package name');
    check(
      !(await tx.$queryRaw<
        { id: string }[]
      >`select id from sku_links where property_id=${p} and normalized=${norm} and state<>'retired'`.then(
        (r) => r.length,
      )),
      'Barcode already assigned',
    );
    await tx.$executeRaw`INSERT INTO sku_links(id,property_id,item_id,code,normalized,state,details,actor) VALUES(${d.id},${p},${d.item},${v.sku},${norm},${status},${JSON.stringify(details)}::jsonb,${author})`;
  } else if (kind === 'Bin') {
    check(v.bin.length <= 80, 'Check bin label');
  } else if (kind === 'Stocktake') {
    check(v.due === c.today, 'Start on the day of the count');
    check(canAt(c, loc, 'Store manager'), 'Select a managed location');
    check(
      !(await tx.$queryRaw<
        { id: string }[]
      >`select document id from store_sessions where property_id=${p} and location=${loc} and closed_at is null`.then(
        (r) => r.length,
      )),
      'Close or cancel the existing count first',
    );
    if (v.lock !== 'Keep trading') {
      const [pending] = await tx.$queryRaw<
        unknown[]
      >`select 1 from stock_balances where "propertyId"=${p} and "locationKey"=${loc} and reserved>0 for update`;
      check(!pending, 'Complete reservations before pausing stock');
    }
    const lines = await snapshot(tx, p, c, loc!);
    check(lines.length, 'Open stock at this location first');
    await tx.$executeRaw`insert into store_sessions(document,property_id,location,business_day,snapshot,frozen_until) values(${d.id},${p},${loc},${v.due}::date,${JSON.stringify(lines)}::jsonb,case when ${v.lock}<>'Keep trading' then now()+make_interval(mins=>${Number(v.lock.split(' ')[1]) || 0}::int) end)`;
    v.progress = '0 / ' + lines.length;
    v.products = readable(lines, c, true);
    d.state = 'Counting';
  } else if (kind === 'Incident') {
    d.state = 'Open';
  } else if (kind === 'Payment') {
    const [bill] = await tx.$queryRaw<
      { source: string }[]
    >`select d.source from store_finance f join store_documents d on d.id=f.document where f.property_id=${p} and f.expense=${v.bill}`;
    if (bill) d.source = bill.source;
    d.state = 'Requested';
    money(v.total);
  } else if (kind === 'Pour') {
    check(
      c.products.some((i) => i.id === d.item && i.stockTracked),
      'Enable tracking before counting bottles',
    );
    const quantity = units(v.size) * units(v.bottles, true) + units(v.loose, true);
    check(+v.loose < +v.size && quantity <= 1000000000, 'Check remaining volume');
    const bal = await balance(tx, p, d.item!, loc!);
    v.count = String(quantity);
    v.expected = String(bal.onHand);
    v.variance = String(quantity - bal.onHand);
    v.counter = author;
    v.startRevision = String(bal.revision);
    d.kind = 'Count';
    const policy = locationControls(c, loc!);
    d.state =
      Math.abs(+v.variance) > (+policy.pourLimit || Number(c.policy?.threshold || 0)) ||
      highValue(c, loc!, d.item!, +v.variance)
        ? 'Recount'
        : 'Review';
  } else {
    const lines = parseLines(c, v.lines, kind);
    if (kind === 'Order' || kind === 'Offer') {
      const amount = lines.reduce((sum, l) => sum + l.qty * l.cost!, 0);
      check(amount <= 2147483647, 'Order exceeds limit');
      v.amount = String(amount);
      v.total = (amount / 100).toFixed(2);
      if (kind === 'Order') {
        check(canAt(c, loc, 'Procurement', 'Store manager'), 'Select your procurement location');
        await budgetCheck(tx, p, c, { ...v, cost: v.total, qty: '1' }, loc!, '');
      }
    }
    if (kind === 'Shipment') check(loc !== d.destination, 'Choose a different destination');
    if (kind === 'Intake') {
      await checkOpeningWindow(tx, p);
      for (const l of lines) {
        const existing = await tx.stockBalance.findFirst({
          where: { propertyId: p, menuItemId: l.item, locationKey: loc! },
        });
        if (existing)
          check(
            !existing.onHand &&
              !existing.reserved &&
              !(await tx.stockMovement.count({ where: { balanceId: existing.id } })),
            'Already opened ' + l.sku,
          );
      }
    }
    if (kind !== 'Offer') d.state = 'Requested';
    if (kind === 'Order' || kind === 'Shipment')
      check(
        lines.every((l) => c.products.find((i) => i.id === l.item)?.stockTracked),
        'Enable tracking on all lines',
      );
    v.lineItems = JSON.stringify(lines);
    v.lines = readable(lines, c);
  }
}
async function advanceBulk(tx: Tx, p: string, c: Context, d: Doc, user: string, b: Command) {
  const x = b.values,
    a = b.action,
    v = d.data,
    loc = d.source!,
    key = 'stock-doc:' + b.request + ':';
  if (d.kind === 'Stocktake') {
    const [session] = await tx.$queryRaw<
      Session[]
    >`select * from store_sessions where document=${d.id} for update`;
    const { counts, snapshot: base } = session;
    if (a === 'Cancel' || a === 'Complete' || a === 'Release') {
      await tx.$executeRaw`update store_sessions set frozen_until=null,closed_at=case when ${a}='Release' then null else now() end where document=${d.id}`;
      if (a !== 'Complete') {
        if (a === 'Cancel') d.state = 'Cancelled';
        v.decision = x.reason;
        return;
      }
      await tx.$queryRaw`select id from stock_balances where "propertyId"=${p} and "locationKey"=${loc} order by id for update`;
      const current = await snapshot(tx, p, c, loc);
      if (
        current.length !== base.length ||
        current.some((l, i) => l.item !== base[i].item || l.revision !== base[i].revision)
      )
        stale();
      for (const l of base) {
        const delta = counts[l.item].n - l.qty;
        if (delta)
          await movement(
            tx,
            p,
            user,
            l.item,
            loc,
            delta,
            'count',
            key + l.item,
            d.ref + ' · ' + x.note,
          );
      }
      v.approval = x.signature;
      v.resolution = x.note;
      d.state = 'Closed';
      return;
    }
    if (a === 'Reopen') {
      const next = await snapshot(tx, p, c, loc);
      check(next.length, 'No stock left to count');
      await tx.$executeRaw`update store_sessions set snapshot=${JSON.stringify(next)}::jsonb,counts='{}', frozen_until=null where document=${d.id}`;
      v.products = readable(next, c, true);
      v.progress = '0 / ' + next.length;
      for (const k of ['varianceReport', 'counters', 'countedBy', 'investigation']) delete v[k];
      d.state = 'Counting';
      return;
    }
    check(v.due <= c.today, 'Wait for the count date');
    if (a === 'Enter' || a === 'ReviewCount') {
      const changes = parseLines(c, x.lines, a);
      if (a === 'ReviewCount') {
        const needed: string[] = JSON.parse(v.recheck || '[]');
        check(
          needed.length
            ? needed.every((id) => changes.some((l) => l.item === id))
            : changes.length === base.length,
          'Recount each flagged item independently',
        );
      }
      for (const l of changes) {
        check(
          base.some((i) => i.item === l.item),
          'Product outside count',
        );
        check(
          !counts[l.item] || counts[l.item].staff === user || a === 'ReviewCount',
          'Already counted by a colleague',
        );
        counts[l.item] = { n: l.qty, staff: user };
      }
      await tx.$executeRaw`update store_sessions set counts=${JSON.stringify(counts)}::jsonb where document=${d.id}`;
      v.progress = Object.keys(counts).length + ' / ' + base.length;
      if (a === 'Enter') return;
    }
    check(
      base.every((l) => counts[l.item]),
      'Count every product first',
    );
    if (a === 'Finish') {
      v.counters = JSON.stringify([
        ...new Set([...Object.values(counts).map((i) => i.staff), user]),
      ]);
      v.countedBy = x.signature;
      v.investigation = x.note;
      const outside = (l: Line) =>
        Math.abs(counts[l.item].n - l.qty) > +(c.policy?.threshold || 0) ||
        highValue(c, loc, l.item, counts[l.item].n - l.qty);
      if (base.some(outside)) {
        const review = base.filter(outside);
        v.recheck = JSON.stringify(review.map((l) => l.item));
        v.recountItems = review.map((l) => l.sku).join(', ');
        d.state = 'Recount';
        return;
      }
    } else v.counters = JSON.stringify([...(JSON.parse(v.counters) as string[]), user]);
    v.varianceReport = base
      .map(
        (l) =>
          l.sku +
          ' · Expected ' +
          l.qty +
          ' · Counted ' +
          counts[l.item].n +
          ' · Difference ' +
          (counts[l.item].n - l.qty),
      )
      .join('\n');
    d.state = 'Review';
    return;
  }
  if (a === 'Reject' || a === 'Cancel') {
    v.decision = x.reason;
    d.state = a === 'Reject' ? 'Rejected' : 'Cancelled';
    return;
  }
  if (a === 'Investigate') {
    v.resolution = x.note;
    d.state = 'Closed';
    return;
  }
  if (a === 'Remit') {
    const n =
      await tx.$executeRaw`update store_finance f set paid=paid+${money(v.total)} where property_id=${p} and expense=${v.bill} and amount-paid-credited>=${money(v.total)} and exists(select from expenses e where e.id=f.expense and e.status='approved')`;
    check(n === 1, 'Invoice is no longer payable or amount exceeds balance');
    d.state = 'Closed';
    return;
  }
  const lines = lineList(d),
    selected = (mode: string) =>
      parseLines(c, x.lines, mode).map((l) => {
        const line = lines.find((i) => i.item === l.item);
        check(line && line.unit === l.unit, 'Check product and unit against request');
        return { l, line };
      });
  if (a === 'Approve') {
    v.approver = user;
    if (d.kind === 'Intake') {
      await checkOpeningWindow(tx, p);
      for (const l of lines) {
        check(!l.expires || l.expires >= c.today, 'Expired intake batch ' + l.sku);
        const bal = await balance(tx, p, l.item, loc);
        check(
          !bal.onHand &&
            !bal.reserved &&
            !(await tx.stockMovement.count({ where: { balanceId: bal.id } })),
          'Already opened ' + l.sku,
        );
        const [active] = await tx.$queryRaw<
          { consumes: boolean }[]
        >`select payload->>'consume'='true' as consumes from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${l.item} order by created desc limit 1`;
        check(
          !active?.consumes && c.products.some((i) => i.id === l.item && i.stockUnit === l.unit),
          'Check recipe and unit for ' + l.sku,
        );
        await receiveLine(tx, p, d, l, user, key + l.item, 'opening');
        await tx.menuItem.updateMany({
          where: { id: l.item, propertyId: p },
          data: { stockTracked: true, revision: { increment: 1 } },
        });
        await tx.menuItem.updateMany({
          where: {
            id: l.item,
            propertyId: p,
            OR: [{ costPriceMinor: null }, { costPriceMinor: 0 }],
          },
          data: { costPriceMinor: l.cost },
        });
      }
      d.state = 'Closed';
    } else if (d.kind === 'Order') {
      check(
        c.options.budget.some((o) => o.id === v.budget) &&
          c.options.supplier.some((o) => o.id === v.supplier),
        'Check supplier and budget',
      );
      await budgetCheck(tx, p, c, { ...v, cost: v.total, qty: '1' }, loc, d.id);
      d.state = 'Ordered';
    } else d.state = 'Approved';
    return;
  }
  if (d.kind === 'Shipment') {
    const way = 'transit:' + d.id,
      pending: Line[] = JSON.parse(v.way || '[]');
    if (a === 'Pick') {
      for (const { line, l } of selected(a)) {
        line.sent = (line.sent || 0) + l.qty;
        check(line.sent <= line.qty, 'Dispatch exceeds request');
        await movement(
          tx,
          p,
          user,
          l.item,
          loc,
          -l.qty,
          'transfer',
          key + l.item,
          d.ref + ' · ' + x.note,
          way,
        );
        pending.push(l);
      }
      v.dispatchedBy = x.signature;
      v.dispatcher = user;
      d.state = 'In transit';
    } else if (a === 'CheckIn') {
      for (const { line, l } of selected(a)) {
        const trip = pending.find((i) => i.item === l.item);
        check(trip && trip.qty >= l.qty, 'Quantity exceeds dispatch');
        if (l.qty)
          await movement(
            tx,
            p,
            user,
            l.item,
            way,
            -l.qty,
            'transfer',
            key + l.item,
            d.ref + ' · ' + x.note,
            d.destination!,
          );
        line.received = (line.received || 0) + l.qty;
        trip.qty -= l.qty;
      }
      v.signedBy = x.signature;
      v.receiver = user;
    } else {
      for (const l of pending) {
        await movement(
          tx,
          p,
          user,
          l.item,
          way,
          -l.qty,
          a === 'ReturnShort' ? 'transfer' : 'waste',
          key + l.item,
          d.ref + ' · ' + (x.reason || x.note),
          a === 'ReturnShort' ? loc : undefined,
        );
        const line = lines.find((i) => i.item === l.item)!;
        line.sent = line.sent! - l.qty;
        l.qty = 0;
      }
    }
    const remaining = pending.filter((l) => l.qty);
    v.way = JSON.stringify(remaining);
    v.outstanding = readable(remaining, c);
    if (a !== 'Pick')
      d.state = remaining.length
        ? 'Discrepancy'
        : lines.every((l) => l.received === l.qty)
          ? 'Closed'
          : 'Approved';
  } else if (d.kind === 'Order') {
    if (a === 'Unload') {
      check(
        c.products.length &&
          lines.every((l) =>
            c.products.some((i) => i.id === l.item && i.stockTracked && i.stockUnit === l.unit),
          ),
        'Check current units and tracking',
      );
      const receipt = selected(a);
      for (const { line, l } of receipt) {
        line.received = (line.received || 0) + l.qty;
        check(line.received <= line.qty && l.cost === line.cost, 'Check quantities and PO price');
        await receiveLine(tx, p, d, l, user, key + l.item, 'receive');
      }
      v.receipts =
        (v.receipts || '') +
        '\nGRN-' +
        d.ref +
        '-' +
        d.revision +
        ' · ' +
        c.today +
        '\n' +
        readable(
          receipt.map((r) => r.l),
          c,
        );
    } else if (a === 'Bill') {
      const bill = selected(a);
      let total = 0;
      for (const { line, l } of bill) {
        line.billed = (line.billed || 0) + l.qty;
        check(line.billed <= (line.received || 0), 'Cannot invoice unreceived units');
        total += l.qty * line.cost!;
      }
      const diff = money(x.total) - total;
      const tolerance = Number(locationControls(c, loc).tolerance || 0);
      check(
        Math.abs(diff) * 10000 <= tolerance * total,
        'Invoice total must match the received lines within approved tolerance',
      );
      v.invoiceVariance = String(diff);
      total = money(x.total);
      const [duplicate] = await tx.$queryRaw<
        { id: string }[]
      >`select id from store_documents where property_id=${p} and kind='Purchase' and data->>'supplier'=${v.supplier} and upper(data->>'invoice')=upper(${x.invoice})`;
      check(
        !duplicate &&
          !(await tx.expense.count({
            where: {
              propertyId: p,
              supplierId: v.supplier,
              reference: { equals: x.invoice, mode: 'insensitive' },
            },
          })),
        'Duplicate invoice',
      );
      const saved =
        await tx.$executeRaw`insert into store_finance(document,property_id,supplier,invoice,due,amount,rows) values(${d.id},${p},${v.supplier},${x.invoice},${x.due}::date,${total},${JSON.stringify(bill.map((i) => i.l))}::jsonb) on conflict do nothing`;
      check(saved, 'Invoice already matched');
      Object.assign(v, {
        invoice: x.invoice,
        invoiceTotal: x.total,
        due: x.due,
        expense: x.expense,
        invoicedBy: user,
      });
      d.state = 'Matched';
    } else if (a === 'Post') {
      const budget = await budgetCheck(
        tx,
        p,
        c,
        {
          ...v,
          cost: ((+v.amount - +(v.posted || 0) + Number(v.invoiceVariance || 0)) / 100).toFixed(2),
          qty: '1',
        },
        loc,
        d.id,
      );
      check(
        c.options.budget.some((i) => i.id === v.budget) &&
          c.options.expense.some((i) => i.id === v.expense) &&
          !(await tx.expense.count({
            where: {
              propertyId: p,
              supplierId: v.supplier,
              reference: { equals: v.invoice, mode: 'insensitive' },
            },
          })),
        'Check category, budget and duplicate invoice',
      );
      const amountMinor = money(v.invoiceTotal);
      check(
        Math.abs(+v.invoiceVariance || 0) * 10000 <=
          Number(locationControls(c, loc).tolerance || 0) *
            (amountMinor - Number(v.invoiceVariance || 0)),
        'Review invoice tolerance before posting',
      );
      const expense = await tx.expense.create({
        data: {
          propertyId: p,
          supplierId: v.supplier,
          categoryId: v.expense,
          incurredOn: new Date(c.today),
          amountMinor,
          currency: c.property.baseCurrency,
          paymentMethod: 'bank',
          status: 'draft',
          outletId: budget.outletId,
          remarks: d.ref + ' · Due ' + v.due + ' · ' + x.note,
          reference: v.invoice,
          createdBy: user,
        },
      });
      await tx.$executeRaw`update store_finance set expense=${expense.id} where document=${d.id} and invoice=${v.invoice}`;
      v.posted = String(+(v.posted || 0) + amountMinor - Number(v.invoiceVariance || 0));
      v.invoices =
        (v.invoices || '') + '\n' + v.invoice + ' · ' + v.invoiceTotal + ' · Due ' + v.due;
    }
    if (a !== 'Bill')
      d.state = lines.every((l) => l.billed === l.qty)
        ? 'Closed'
        : lines.every((l) => l.received === l.qty)
          ? 'Received'
          : 'Part received';
  }
  v.lineItems = JSON.stringify(lines);
  v.lines = readable(lines, c);
}

function locationControls(c: Context, loc: string): Values {
  return c.settings.find((s) => s.location === loc && s.kind === 'Controls')?.data ?? {};
}
function highValue(c: Context, loc: string, item: string, delta: number) {
  const limit = Number(locationControls(c, loc).valueLimit || 0);
  const cost = c.products.find((i) => i.id === item)?.costPriceMinor;
  return limit > 0 && delta !== 0 && (cost == null || Math.abs(delta) * cost >= limit * 100);
}
function allowed(c: Context, d: Doc, who: string, write = false) {
  if ((c.executive || c.delegatedApproval || (!write && c.configured)) && c.admin) {
    if (d.kind === 'Adjustment' && d.state === 'Approved') return ['PostAdjustment'];
    if (d.kind === 'Stocktake' && d.state === 'Review') return ['Complete', 'Reopen', 'Cancel'];
    if (
      [
        'Count',
        'Loss',
        'Transfer',
        'Purchase',
        'Adjustment',
        'Order',
        'Shipment',
        'Issue',
        'Receipt',
      ].includes(d.kind) &&
      d.state === 'Requested'
    )
      return ['Approve', 'Reject', ...(d.author === who ? ['Cancel'] : [])];
    if (['Count', 'Loss', 'Transfer'].includes(d.kind) && d.state === 'Review')
      return ['Approve', 'Reject'];
    if (['Order', 'Purchase'].includes(d.kind) && d.state === 'Matched') return ['Post'];
  }
  if (d.kind === 'Adjustment') {
    if (d.state === 'Requested')
      return d.author === who
        ? ['Cancel']
        : c.correction('review', d.source)
          ? ['Approve', 'Reject']
          : [];
    if (
      d.state === 'Approved' &&
      who !== d.author &&
      who !== d.data.approver &&
      c.correction('post', d.source)
    )
      return ['PostAdjustment'];
    return [];
  }
  if (!c.stock && !c.accounts) return [];
  return (
    access27(c, d, who) ??
    access26(c, d, who) ??
    access25(c, d, who) ??
    controlAccess(c, d, who) ??
    permissions(c, d, who) ??
    permission(
      c.admin ||
        (['Loss', 'Count', 'Transfer'].includes(d.kind) && canAt(c, d.source, 'Store manager')),
      c.stock,
      c.accounts,
      d,
      who,
      c.scope,
    )
  );
}
function visible(c: Context, d: Doc) {
  if (
    c.blindOnly ||
    (!c.admin &&
      !c.accounts &&
      ['BinRound', 'UsageShift', 'BottleRound', 'AcknowledgeRisk'].includes(d.kind))
  ) {
    return (
      c.stock &&
      (!c.scope || c.scope.has(d.source!)) &&
      (d.kind === 'BinRound'
        ? d.state === 'Counting bins' &&
          canAt(c, d.source, 'Counter', 'Storekeeper', 'Store manager', 'Custodian') &&
          c.products.some((i) => i.id === d.item)
        : c.blindOnly
          ? d.kind === 'Stocktake' &&
            ['Counting', 'Recount'].includes(d.state) &&
            canAt(c, d.source, 'Counter')
          : d.author === c.staffId)
    );
  }
  return (
    c.admin ||
    c.accounts ||
    (supplyActions.includes(d.kind) &&
      !!d.source &&
      (!c.scope || c.scope.has(d.source)) &&
      (c.roomRight('review', d.source) ||
        (d.author === c.staffId &&
          c.roomRight(d.kind === 'VoidMinibar' ? 'void' : 'issue', d.source)))) ||
    (c.stock &&
      ['CountZone', 'CaseFile'].includes(d.kind) &&
      d.data.member === c.staffId &&
      canAt(c, d.source, 'Storekeeper', 'Store manager', 'Custodian') &&
      (!c.scope || c.scope.has(d.source!)) &&
      (d.kind === 'CaseFile' ||
        d.data.lines
          .split('\n')
          .every((l) => c.products.some((i) => i.sku === l.split(',')[0])))) ||
    (c.stock &&
      ['Shipment', 'Stocktake', 'Incident', 'Bin', 'Handover'].includes(d.kind) &&
      (!c.scope || c.scope.has(d.source!) || c.scope.has(d.destination!)) &&
      lineList(d).every((l) => c.products.some((i) => i.id === l.item))) ||
    (d.kind === 'Roster' &&
      canAt(c, d.source, 'Storekeeper', 'Store manager', 'Custodian') &&
      lineList(d).every((l) => c.products.some((i) => i.id === l.item))) ||
    (d.kind === 'Custody' &&
      canAt(c, d.source, 'Storekeeper', 'Store manager', 'Custodian') &&
      c.products.some((i) => i.id === d.item)) ||
    (['Intake', 'Opening'].includes(d.kind) &&
      canAt(c, d.source, 'Storekeeper') &&
      (d.item
        ? c.products.some((i) => i.id === d.item)
        : lineList(d).every((l) => c.products.some((i) => i.id === l.item)))) ||
    (d.kind === 'Order' &&
      canAt(c, d.source, 'Custodian', 'Procurement', 'Store manager') &&
      lineList(d).every((l) => c.products.some((i) => i.id === l.item))) ||
    (['Transfer', 'Count', 'Loss', 'Adjustment'].includes(d.kind) &&
      (!c.scope ||
        (!!d.source && c.scope.has(d.source)) ||
        (!!d.destination && c.scope.has(d.destination))) &&
      c.products.some((i) => i.id === d.item))
  );
}
function validateFields(keys: string[], v: Values, c: Context) {
  for (const key of Object.keys(v)) check(keys.includes(key), 'Unexpected field');
  for (const key of keys) {
    const value = v[key];
    if (!value && optional.has(key)) continue;
    check(
      value &&
        value.length <=
          (key === 'lines' || key === 'allocation' || key === 'vendors' || key === 'bins'
            ? 50000
            : key === 'recipe'
              ? 3000
              : 160),
      'Check ' + fields[key],
    );
    if (c.options[key])
      check(
        c.options[key].some((o) => o.id === value),
        'Choose a valid ' + fields[key],
      );
    if (numeric.has(key))
      units(
        value,
        [
          'topup',
          'discarded',
          'returned',
          'meter',
          'retired',
          'damaged',
          'receivedClean',
          'lossRate',
          'overhead',
          'valueLimit',
          'pourLimit',
          'buffer',
          'lead',
          'tolerance',
          'bottles',
          'limit',
          'count',
          'actual',
          'minimum',
          'threshold',
          'loose',
          'packs',
        ].includes(key),
      );
    if (key === 'cost' || key === 'total') money(value);
    if (key === 'due' || key === 'expires' || key === 'expectedDate')
      check(
        z.string().date().safeParse(value).success && value >= c.today,
        'Use a date from today onwards',
      );
  }
}
async function balance(tx: Tx, p: string, item: string, location: string) {
  return tx.stockBalance.upsert({
    where: { menuItemId_locationKey: { menuItemId: item, locationKey: location } },
    create: { menuItemId: item, propertyId: p, locationKey: location },
    update: {},
  });
}
export async function movement(
  tx: Tx,
  p: string,
  actor: string,
  item: string,
  source: string,
  qty: number,
  kind: string,
  key: string,
  note: string,
  destination?: string,
) {
  check(Number.isSafeInteger(qty) && Math.abs(qty) <= 1000000000, 'Check quantity');
  await guardLocation(tx, p, source, item);
  const [pause] = await tx.$queryRaw<
    { document: string }[]
  >`select document from store_sessions where property_id=${p} and location=${source} and closed_at is null and frozen_until>now()`;
  if (pause) throw new ConflictException('Stocktake in progress. Release the pause first.');
  const b = await balance(tx, p, item, source);
  const next = b.onHand + qty;
  check(
    next >= b.reserved && next <= 1000000000,
    'Insufficient available stock or quantity limit reached.',
  );
  if (qty < 0 && ['production_use', 'transfer', 'department_issue'].includes(kind)) {
    const [expired] = await tx.$queryRaw<
      { n: number }[]
    >`select coalesce(sum(remaining),0)::int n from sku_lots l join properties pr on pr.id=l.property_id where l.balance_id=${b.id} and l.expires<(now() at time zone pr."timeZone")::date`;
    check(!expired.n, 'Expired batches must be recorded as a loss or returned before issue.');
  }
  const update = await tx.stockBalance.updateMany({
    where: { id: b.id, revision: b.revision },
    data: { onHand: next, revision: { increment: 1 } },
  });
  if (update.count !== 1) stale();
  await tx.stockMovement.create({
    data: {
      propertyId: p,
      balanceId: b.id,
      kind,
      quantity: qty,
      reason: note,
      actorId: actor,
      eventKey: key,
    },
  });
  if (destination)
    await movement(tx, p, actor, item, destination, -qty, 'transfer_in', key + ':in', note);
  return b.id;
}
async function budgetCheck(
  tx: Tx,
  p: string,
  c: Context,
  v: Values,
  source: string,
  exclude: string,
) {
  const b = await tx.budget.findFirst({
    where: { id: v.budget, propertyId: p, currency: c.property.baseCurrency },
  });
  check(
    b &&
      (!b.outletId || b.outletId === source) &&
      (!b.categoryId || !v.expense || v.expense === b.categoryId),
    'Check budget dates, department and category',
  );
  const amt = money(v.cost) * units(v.qty);
  check(amt <= 2147483647, 'Purchase exceeds supported limit');
  const [committed] = await tx.$queryRaw<
    { sum: string }[]
  >`select coalesce(sum(case when kind='Order' then (data->>'amount')::numeric-coalesce((data->>'posted')::numeric,0) else (data->>'qty')::numeric*(data->>'cost')::numeric*100 end),0)::text as sum from store_documents where property_id=${p} and id<>${exclude} and kind in ('Purchase','Order') and data->>'budget'=${b.id} and state in ('Ordered','Part received','Received','Matched')`;
  const used = await tx.expense.aggregate({
    where: {
      propertyId: p,
      currency: b.currency,
      outletId: b.outletId ?? undefined,
      categoryId: b.categoryId ?? undefined,
      incurredOn: { gte: b.periodStart, lte: b.periodEnd },
      status: { notIn: ['rejected', 'cancelled'] },
    },
    _sum: { amountMinor: true },
  });
  check(
    amt + Number(committed.sum) + (used._sum.amountMinor ?? 0) <= b.amountMinor,
    'Purchase would exceed remaining budget.',
  );
  return b;
}
export function ingredients(
  raw: string,
  products: { id: string; sku: string; stockTracked: boolean; stockUnit: string }[],
  parent: string,
) {
  const seen = new Set<string>();
  const result = raw
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const parts = line.split('=').map((s) => s.trim());
      const i = products.find((i) => i.sku === parts[0]);
      check(
        parts.length === 2 && i?.stockTracked && i.id !== parent && !seen.has(i.id),
        'Use distinct tracked ingredients, one SKU = quantity per line.',
      );
      seen.add(i.id);
      const m = /^(\d+(?:\.\d{1,3})?)\s*(kg|cl|l|g|ml)$/i.exec(parts[1]);
      if (m) {
        const unit = m[2].toLowerCase();
        check(
          i.stockUnit.toLowerCase() === (['g', 'kg'].includes(unit) ? 'g' : 'ml'),
          'Check ingredient dimensions',
        );
        const n =
          (Math.round(+m[1] * 1000) * ({ kg: 1000, l: 1000, cl: 10, g: 1, ml: 1 }[unit] || 1)) /
          1000;
        parts[1] = String(n);
      }
      return { item: i.id, quantity: units(parts[1], false, 1000000), unit: i.stockUnit };
    });
  check(result.length <= 100, 'Limit recipes to 100 ingredients.');
  return result;
}
async function openDoc(tx: Tx, p: string, c: Context, d: Doc) {
  const { data: v, kind, item, source, author } = d;
  if (Object.hasOwn(controls, kind)) await requestControl(tx, p, c, d);
  else if (Object.hasOwn(extra, kind)) await register(tx, p, c, d);
  else if (kind === 'Location') {
    check(
      !c.locations.some((l) => l.name.toLowerCase() === v.name.toLowerCase()),
      'Location already exists',
    );
    await tx.$executeRaw`insert into store_locations(id,property_id,name,kind) values(${d.id},${p},${v.name},${v.type})`;
  } else if (kind === 'Supplier') {
    const s = await tx.supplier.create({
      data: { propertyId: p, name: v.name, contactName: v.contact || null },
    });
    v.supplier = s.id;
  } else if (kind === 'Material') {
    check(
      v.sku.length <= 80 && v.unit.length <= 40 && !v.sku.startsWith('PERF-'),
      'Check SKU or stock unit.',
    );
    const i = await tx.menuItem.create({
      data: {
        propertyId: p,
        sku: v.sku,
        baseNameI18n: { en: v.name },
        baseDescI18n: {},
        stockUnit: v.unit,
        isActive: false,
        stockTracked: true,
        allergenTags: [],
        dietaryTags: [],
        costPriceMinor: money(v.cost),
        sourceData: { catalogue_group: 'ungrouped', storeMaterial: true },
      },
    });
    d.item = i.id;
  } else if (kind === 'Rule') {
    check(
      +v.target > +v.minimum && +v.days <= 365 && +v.pack <= 10000,
      'Target must exceed minimum. Use up to 365 days and 10,000 units per pack.',
    );
    await tx.$executeRaw`insert into store_rules(property_id,item,location,minimum,target,days,pack,category,supplier) values(${p},${item},${source},${+v.minimum},${+v.target},${+v.days},${+v.pack},${v.category},${v.vendor || null}) on conflict(property_id,item,location) do update set minimum=excluded.minimum,target=excluded.target,days=excluded.days,pack=excluded.pack,category=excluded.category,supplier=excluded.supplier`;
  } else if (kind === 'Recipe') {
    const parts = await expandedRecipe(tx, p, c, v.recipe, item!);
    const [previous] = await tx.$queryRaw<
      { payload: Prisma.JsonObject }[]
    >`select payload from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${item} order by created desc limit 1`;
    const consume = v.mode === 'On sale';
    const yieldQty = units(v.yield);
    v.components = JSON.stringify(parts);
    if (consume) {
      check(
        !c.products.find((i) => i.id === item)?.stockTracked,
        'Disable parent tracking for made-to-order recipes to avoid double consumption.',
      );
      check(
        parts.every((x) => x.quantity % yieldQty === 0),
        'Use smaller base units so each serving consumes whole units.',
      );
    }
    const rawCosts = parts.map((x) => c.products.find((r) => r.id === x.item)?.costPriceMinor);
    if (rawCosts.every((n) => n != null)) {
      const cost = parts.reduce((sum, x, i) => sum + x.quantity * rawCosts[i]!, 0);
      check(
        Number.isSafeInteger(cost) && cost / yieldQty <= 2147483647,
        'Recipe cost exceeds limit.',
      );
      v.unitCost = (cost / yieldQty / 100).toFixed(2);
    }
    const profile = {
      minimum: 0,
      shelf: '',
      family: '',
      ...previous?.payload,
      kind: 'profile',
      item,
      consume,
      ingredients: parts.map((x) => ({ ...x, quantity: x.quantity / yieldQty })),
    };
    await tx.$executeRaw`insert into sku_operations(id,property_id,actor,kind,state,payload) values(${d.id},${p},${author},'profile','completed',${JSON.stringify(profile)}::jsonb)`;
  } else if (kind === 'Policy') {
    check(+v.notice <= 720, 'Choose up to 720 hours');
  } else if (kind !== 'Quote') {
    const product = c.products.find((i) => i.id === item);
    check(product, 'Select a product');
    if (kind === 'Opening') {
      await checkOpeningWindow(tx, p);
      const [active] = await tx.$queryRaw<
        { consumes: boolean }[]
      >`select payload->>'consume'='true' as consumes from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${item} order by created desc limit 1`;
      check(
        !active?.consumes,
        'Choose production or estimate mode before tracking finished goods.',
      );
      const b = await tx.stockBalance.findUnique({
        where: { menuItemId_locationKey: { menuItemId: item!, locationKey: source! } },
      });
      check(
        !b ||
          (!b.onHand &&
            !b.reserved &&
            !(await tx.stockMovement.count({ where: { balanceId: b.id } }))),
        'Existing stock history. Use an adjustment or delivery.',
      );
      if (!product.stockTracked)
        check(
          source === 'shared',
          'Open shared stock before tracking a saleable item at another location.',
        );
    } else check(product.stockTracked, 'Record opening stock or enable tracking first.');
    if (kind === 'Production') {
      const [recipe] = await tx.$queryRaw<
        Doc[]
      >`select data from store_documents where property_id=${p} and kind='Recipe' and item=${item} order by created desc limit 1`;
      check(recipe?.data.mode === 'During production', 'Save a production recipe first.');
      v.recipe = recipe.data.recipe;
      v.yield = recipe.data.yield;
      v.parts = recipe.data.components || JSON.stringify(ingredients(v.recipe, c.products, item!));
    }
    if (kind === 'Deposit')
      check(money(v.cost) * units(v.qty) <= 2147483647, 'Deposit exceeds limit.');
    if (kind === 'Purchase') await budgetCheck(tx, p, c, v, source!, '');
    if (kind === 'Transfer') check(source !== d.destination, 'Choose another destination.');
    if (kind === 'Adjustment') {
      if (!c.correction('request', source)) throw new ForbiddenException();
      check(v.note.trim().length >= 8, 'Include a reason and recount reference.');
    }
    if (kind === 'Count' || kind === 'Adjustment') {
      const b = await balance(tx, p, item!, source!);
      v.startRevision = String(b.revision);
    }
    d.state = kind === 'Count' ? 'Counting' : 'Requested';
  }
  await tx.$executeRaw`insert into store_documents(id,property_id,kind,state,item,source,destination,author,data) values(${d.id},${p},${d.kind},${d.state},${d.item},${d.source},${d.destination},${author},${JSON.stringify(v)}::jsonb)`;
}

async function progress(tx: Tx, p: string, c: Context, d: Doc, user: string, b: Command) {
  const { data: v, kind, ref } = d,
    loc = d.source!,
    item = d.item!,
    dest = d.destination!,
    x = b.values,
    key = 'stock-doc:' + b.request,
    way = 'transit:' + d.id;
  const move = (qty: number, k: string, where = loc, to?: string) =>
    movement(
      tx,
      p,
      user,
      item,
      where,
      qty,
      k,
      key,
      ref + ' · ' + (x.note || x.reason || v.note || kind),
      to,
    );
  async function receive(n: number, unitCost: number, lot: string, expires: string, tag: string) {
    await tx.$queryRaw`select set_config('hotelqr.unit_price',${String(unitCost)},true)`;
    const id = await move(n, tag);
    await tx.$queryRaw`select set_config('hotelqr.unit_price','',true)`;
    await tx.$executeRaw`update store_costs set price=${unitCost} where movement=(select id from stock_movements where "propertyId"=${p} and "eventKey"=${key})`;
    await tx.$executeRaw`insert into sku_lots(property_id,balance_id,receipt,lot,expires,remaining,unit_cost) values(${p},${id},${d.id},${lot},${expires || null}::date,${n},${unitCost})`;
  }
  if (b.action === 'Approve' && (kind === 'Order' || kind === 'Purchase'))
    await authorizeCost(tx, p, loc, kind === 'Order' ? +v.amount : money(v.cost) * +v.qty);
  if (kind === 'Adjustment' && ['Approve', 'PostAdjustment'].includes(b.action)) {
    const bal = await balance(tx, p, item, loc);
    if (v.startRevision === undefined && b.action === 'Approve')
      v.startRevision = String(bal.revision);
    if (bal.revision !== Number(v.startRevision)) stale();
    if (b.action === 'Approve') {
      v.approver = user;
      d.state = 'Approved';
    } else {
      check(x.note.trim().length >= 8, 'Record the independent check.');
      await move((v.direction === 'Increase' ? 1 : -1) * units(v.qty), 'adjustment');
      v.poster = user;
      v.postNote = x.note;
      d.state = 'Closed';
    }
  } else if (b.action === 'Convert25') {
    const original = v.lines,
      award = v.chosen;
    await request24(tx, p, c, d);
    check(
      v.lines === original && v.chosen === award,
      'Award price changed. Request a new comparison',
    );
    const id = randomUUID();
    await openDoc(tx, p, c, {
      ...d,
      id,
      ref: '',
      kind: 'Order',
      item: null,
      state: 'Requested',
      author: user,
      data: {
        source: loc,
        supplier: v.supplier,
        budget: x.budget,
        lines: v.lines,
        note: 'Award ' + ref + ' ' + x.note,
      },
    });
    v.purchase = id;
  } else if (
    b.action === 'Endorse' &&
    [...financial26, 'DepositTill', 'PostStay', 'Closing25', 'BankBatch', 'Payment'].includes(kind)
  ) {
    v.endorser = user;
    v.endorsement = x.note;
  } else if (Object.hasOwn(controls, kind)) await postControl(tx, p, c, d, user, b);
  else if (['Order', 'Purchase'].includes(kind) && b.action === 'Endorse') {
    v.endorser = user;
    v.endorsement = x.note;
  } else if (kind === 'Order' && b.action === 'EmailOrder') {
    const target = await tx.supplier.findFirst({
      where: { id: v.supplier, propertyId: p, status: 'active' },
    });
    check(
      target?.email &&
        z.string().email().safeParse(x.recipient).success &&
        target.email === x.recipient,
      'Enter the exact active supplier email',
    );
    const channel = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
    check(
      channel?.enabled && channel.testedRevision === channel.revision,
      'Verify your hotel email channel in QR Admin first',
    );
    v.mailTarget = x.recipient;
    v.mailActor = user;
    v.deliveryStatus = 'Queued';
    v.deliveryAt = new Date().toISOString();
  } else if (kind === 'Order' && b.action === 'Acknowledge') {
    v.expectedDate = x.expectedDate;
    v.confirmation = x.note;
  } else if (kind === 'Order' && b.action === 'Amend') {
    delete v.endorser;
    delete v.endorsement;
    const lines = parseLines(c, x.lines, 'Order');
    check(
      lines.every((l) => c.products.some((i) => i.id === l.item && i.stockTracked)),
      'Check tracked products',
    );
    const amount = lines.reduce((n, l) => n + l.cost! * l.qty, 0);
    check(amount <= 2147483647, 'Order exceeds limit');
    Object.assign(v, {
      amount: String(amount),
      total: (amount / 100).toFixed(2),
      lineItems: JSON.stringify(lines),
      lines: readable(lines, c),
      amendment: x.note,
    });
    await budgetCheck(tx, p, c, { ...v, cost: v.total, qty: '1' }, loc, d.id);
  } else if (kind === 'Order' && b.action === 'ShortClose') {
    const lines = lineList(d)
      .filter((l) => l.received)
      .map((l) => ({ ...l, qty: l.received! }));
    check(lines.length, 'No receipts');
    v.original = v.lines;
    v.shortClose = x.reason;
    v.lineItems = JSON.stringify(lines);
    v.lines = readable(lines, c);
    v.amount = String(lines.reduce((n, l) => n + l.cost! * l.qty, 0));
    v.total = (+v.amount / 100).toFixed(2);
    d.state = lines.every((l) => l.qty === l.billed) ? 'Closed' : 'Received';
  } else if (Object.hasOwn(extra, kind)) await advanceBulk(tx, p, c, d, user, b);
  else if (b.action === 'Reject' || b.action === 'Cancel') {
    check(d.state !== 'Matched', 'Resolve matched invoices with Finance.');
    d.state = b.action === 'Reject' ? 'Rejected' : 'Cancelled';
    v.decision = x.reason;
  } else if (b.action === 'Approve') {
    v.approver = user;
    d.state = 'Closed';
    if (kind === 'Transfer' || kind === 'Production') d.state = 'Approved';
    if (kind === 'Purchase') {
      check(
        c.options.budget.some((r) => r.id === v.budget) &&
          c.options.supplier.some((r) => r.id === v.supplier),
        'Supplier or budget is no longer active.',
      );
      await budgetCheck(tx, p, c, v, loc, d.id);
      d.state = 'Ordered';
    }
    if (kind === 'Count') {
      const bal = await balance(tx, p, item, loc);
      if (bal.revision !== +v.startRevision) stale();
      await move(+v.variance, 'count');
    }
    if (kind === 'Opening') {
      await checkOpeningWindow(tx, p);
      const [active] = await tx.$queryRaw<
        { consumes: boolean }[]
      >`select payload->>'consume'='true' as consumes from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${item} order by created desc limit 1`;
      check(
        !active?.consumes,
        'Choose production or estimate mode before tracking finished goods.',
      );
      const bal = await balance(tx, p, item, loc);
      check(
        !bal.onHand &&
          !bal.reserved &&
          !(await tx.stockMovement.count({ where: { balanceId: bal.id } })),
        'Opening already recorded.',
      );
      await receive(+v.qty, money(v.cost), v.lot, v.expires, 'opening');
      await tx.menuItem.updateMany({
        where: { id: item, propertyId: p },
        data: { stockTracked: true, revision: { increment: 1 } },
      });
      await tx.menuItem.updateMany({
        where: { id: item, propertyId: p, OR: [{ costPriceMinor: null }, { costPriceMinor: 0 }] },
        data: { costPriceMinor: money(v.cost) },
      });
    }
    if (kind === 'Deposit') {
      await move(+v.qty, 'deposit_in');
      v.remaining = v.qty;
      v.outstanding = ((money(v.cost) * +v.qty) / 100).toFixed(2);
      d.state = 'Deposited';
    }
    if (kind === 'Issue') {
      await move(-units(v.qty), 'department_issue');
    }
    if (kind === 'Loss' || kind === 'Return') {
      await move(
        (v.direction === 'Increase' ? 1 : -1) * +v.qty,
        kind === 'Loss' ? 'waste' : kind.toLowerCase(),
      );
      if (kind === 'Return') d.state = 'Awaiting credit';
    }
  } else if (b.action === 'RefundDeposit') {
    const n = units(x.actual);
    check(n <= +v.remaining, 'Return exceeds outstanding containers.');
    await move(-n, 'deposit_out');
    v.remaining = String(+v.remaining - n);
    v.outstanding = ((money(v.cost) * +v.remaining) / 100).toFixed(2);
    v.credit = x.credit;
    if (!+v.remaining) d.state = 'Closed';
  } else if (b.action === 'Dispatch') {
    await move(-units(v.qty), 'transfer', loc, way);
    d.state = 'In transit';
    v.dispatcher = user;
  } else if (b.action === 'Receive') {
    check(+x.actual <= +v.qty, 'Cannot receive more than dispatched.');
    if (+x.actual) await move(-Number(x.actual), 'transfer', way, dest);
    v.actual = x.actual;
    v.receiver = user;
    v.short = String(+v.qty - +v.actual);
    d.state = +v.short ? 'Discrepancy' : 'Closed';
  } else if (['Resolve', 'Accept', 'WriteOff'].includes(b.action)) {
    const lost = b.action === 'WriteOff';
    await move(
      -units(v.short),
      lost ? 'waste' : 'transfer',
      way,
      lost ? undefined : b.action === 'Accept' ? dest : loc,
    );
    v.resolution = b.action + ' · ' + (x.note || x.reason);
    d.state = 'Closed';
  } else if (b.action === 'Counted' || b.action === 'Recount') {
    const bal = await balance(tx, p, item, loc);
    if (bal.revision !== +v.startRevision) stale();
    const variance = +x.count - bal.onHand;
    v.expected = String(bal.onHand);
    v.variance = String(variance);
    if (b.action === 'Counted') {
      v.counter = user;
      v.firstCount = x.count;
    } else v.recounter = user;
    v.count = x.count;
    d.state =
      b.action === 'Counted' &&
      (Math.abs(variance) > Number(c.policy?.threshold ?? 0) || highValue(c, loc, item, variance))
        ? 'Recount'
        : 'Review';
  } else if (b.action === 'Deliver') {
    check(money(x.cost) === money(v.cost), 'Unit cost does not match the approved PO.');
    const received = Number(v.received || 0) + units(x.qty);
    check(received <= +v.qty, 'Delivery exceeds outstanding units.');
    await receive(+x.qty, money(x.cost), x.lot, x.expires, 'receive');
    v.received = String(received);
    v.lastReceipt = 'GRN-' + ref + '-' + d.revision;
    v.receipts =
      (v.receipts ? v.receipts + '\n' : '') +
      v.lastReceipt +
      ' · ' +
      c.today +
      ' · ' +
      x.lot +
      ' · ' +
      x.qty +
      ' units · ' +
      x.cost +
      ' · ' +
      x.note;
    d.state = received === +v.qty ? 'Received' : 'Part received';
  } else if (b.action === 'Invoice') {
    check(
      money(x.total) === money(v.cost) * +v.received && +v.received === +v.qty,
      'Invoice does not match the purchase order and received quantity.',
    );
    check(
      !(await tx.expense.count({
        where: {
          propertyId: p,
          supplierId: v.supplier,
          reference: { equals: x.invoice, mode: 'insensitive' },
        },
      })),
      'Supplier invoice already recorded.',
    );
    const [duplicate] = await tx.$queryRaw<
      { id: string }[]
    >`select id from store_documents where property_id=${p} and kind in ('Purchase','Order') and data->>'supplier'=${v.supplier} and upper(data->>'invoice')=upper(${x.invoice}) limit 1`;
    check(!duplicate, 'Supplier invoice already matched.');
    Object.assign(v, x, { invoicedBy: user });
    d.state = 'Matched';
  } else if (b.action === 'Post') {
    const budget = await budgetCheck(tx, p, c, v, loc, d.id);
    check(
      !(await tx.expense.count({
        where: {
          propertyId: p,
          supplierId: v.supplier,
          reference: { equals: v.invoice, mode: 'insensitive' },
        },
      })),
      'Supplier invoice already recorded.',
    );
    const expense = await tx.expense.create({
      data: {
        propertyId: p,
        supplierId: v.supplier,
        categoryId: v.expense,
        incurredOn: d.created,
        amountMinor: money(v.total),
        currency: c.property.baseCurrency,
        paymentMethod: 'bank',
        status: 'draft',
        outletId: budget.outletId,
        remarks: ref + ' · Due ' + v.due + ' · ' + x.note,
        reference: v.invoice,
        createdBy: user,
      },
    });
    await tx.$executeRaw`insert into store_finance(document,property_id,supplier,invoice,due,amount,rows,expense) values(${d.id},${p},${v.supplier},${v.invoice},${v.due}::date,${money(v.total)},'[]'::jsonb,${expense.id})`;
    v.expenseId = expense.id;
    d.state = 'Closed';
  } else if (b.action === 'ReturnCredit') {
    v.credit = x.credit;
    d.state = 'Closed';
  } else if (b.action === 'Produce') {
    const parts = JSON.parse(v.parts) as { item: string; quantity: number; unit: string }[];
    let cost = 0;
    for (const part of parts) {
      const raw = c.products.find((i) => i.id === part.item);
      check(
        raw?.stockTracked && raw.stockUnit === part.unit && (raw.costPriceMinor ?? 0) > 0,
        'Check ingredient stock units and costs.',
      );
      const qty = units(v.qty) * part.quantity;
      const [entry] = await tx.$queryRaw<
        { average: string | null }[]
      >`select average::text from store_journal where property_id=${p} and location=${loc} and item=${part.item} order by seq desc limit 1`;
      cost += Math.round(qty * Number(entry?.average ?? raw.costPriceMinor));
      check(Number.isSafeInteger(cost), 'Batch value too high.');
      await movement(
        tx,
        p,
        user,
        raw.id,
        loc,
        -qty,
        'production_use',
        key + ':' + raw.id,
        ref + ' · ' + x.note,
      );
    }
    v.measured = x.measured;
    v.variance = String(+x.measured - +v.qty * +v.yield);
    const amount = Math.round(cost / +x.measured);
    check(amount <= 2147483647, 'Cost exceeds limit');
    await receive(+x.measured, amount, v.lot, v.expires, 'production');
    v.outputCost = (amount / 100).toFixed(2);
    d.state = 'Closed';
  } else throw new ForbiddenException();
  await tx.$executeRaw`update store_documents set state=${d.state},revision=revision+1,updated=now(),data=${JSON.stringify(v)}::jsonb where property_id=${p} and id=${d.id}`;
}
async function escalations27(db: Tx, p: string, c: Context) {
  const rows = await db.$queryRaw<
    { source: string; hours: number }[]
  >`select distinct on(source) source,(data->>'threshold')::int hours from store_documents where property_id=${p} and kind='Escalation' and state='Closed' order by source,updated desc`;
  const byPlace = new Map(rows.map((x) => [x.source, x.hours]));
  return (d: Doc) => (byPlace.get(d.source || '') || +(c.policy?.notice || 24)) * 3600000;
}
export async function storeWrite(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
  b: Command,
  kitchenSite?: string,
) {
  if (b.action === 'Device') {
    const c = await context(db, p, user, grant);
    if (!user.familyId || (!c.stock && !c.accounts) || b.preview || b.id || b.evidence)
      throw new ForbiddenException();
    const token = b.values.token;
    if (token)
      check(
        /^[a-zA-Z0-9:_-]{50,4096}$/.test(token) && !!firebase(),
        'Check Firebase configuration and token',
      );
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`delete from store_devices where staff=${user.id} and family=${user.familyId}`;
      if (token)
        await tx.$executeRaw`insert into store_devices(token,property_id,staff,family) values(${token},${p},${user.id},${user.familyId}) on conflict(token) do update set property_id=excluded.property_id,staff=excluded.staff,family=excluded.family,checked=now()`;
    });
    return { id: b.request, state: token ? 'Enabled' : 'Disabled' };
  }
  class Preview extends Error {
    constructor(readonly result: { id: string; state: string }) {
      super();
    }
  }
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p},371))`;
        const c = await context(tx, p, user, grant);
        const [prior] = await tx.$queryRaw<
          { actor: string; document: string; same: boolean }[]
        >`select actor,document,payload=${JSON.stringify(b)}::jsonb as same from store_actions where property_id=${p} and request=${b.request}`;
        if (prior) {
          if (prior.actor !== user.id || !prior.same)
            throw new ConflictException('Request already used.');
          return { id: prior.document };
        }
        if (b.values.signature)
          check(
            b.values.signature.trim().toLowerCase() === user.name.trim().toLowerCase(),
            'Enter your signed-in full name',
          );
        let d: Doc;
        if (!b.id) {
          const kitchenRequest =
            kitchenSite &&
            b.values.source === kitchenSite &&
            ['Issue', 'Production', 'Substitute'].includes(b.action);
          if (!c.forms.includes(b.action) && !kitchenRequest) throw new ForbiddenException();
          let validated = b.values;
          if (kitchenSite && b.action === 'Transfer' && c.scope) {
            const { source, ...rest } = b.values;
            validated = { ...rest, fromStore: source };
          }
          validateFields(formKeys(c, b.action), validated, c);
          d = {
            id: randomUUID(),
            ref: '',
            kind: b.action,
            state: 'Closed',
            item: b.values.item || null,
            source: b.values.source || b.values.fromStore || null,
            destination: b.values.destination || null,
            author: user.id,
            data: { ...b.values },
            revision: 1,
            created: new Date(),
            updated: new Date(),
          };
          if (['Opening', 'Intake'].includes(d.kind) && !canAt(c, d.source, 'Storekeeper'))
            throw new ForbiddenException();
          await openDoc(tx, p, c, d);
          if (d.kind === 'Recipe') await refreshDependents(tx, p, c, d);
          if (d.kind === 'Isolate') {
            check(
              await tx.$executeRaw`insert into store_isolated values(${d.id},${p},${d.data.batch},${d.data.balance}) on conflict do nothing`,
              'Lot already isolated',
            );
          }
          if (d.kind === 'Recall') {
            await tx.$executeRaw`insert into store_holds select ${p},b.id,l.id,${d.id} from sku_lots l join stock_balances b on l.balance_id=b.id where l.property_id=${p} and b."menuItemId"=${d.item} and l.lot=${d.data.lot} and l.remaining>0 on conflict do nothing`.then(
              (n) => check(n > 0, 'Batch already on hold'),
            );
          }
        } else {
          const [target] = await tx.$queryRaw<
            Doc[]
          >`select *, 'ST-'||number as ref from store_documents where id=${b.id} and property_id=${p} for update`;
          if (!target || !visible(c, target)) throw new NotFoundException();
          if (b.revision !== target.revision) stale();
          if (b.action === 'MarkSeen' && !b.preview) {
            await tx.$executeRaw`insert into store_alerts27(property_id,staff,document,revision) values(${p},${user.id},${target.id},${target.revision}) on conflict(property_id,staff,document) do update set revision=excluded.revision,acknowledged=now()`;
            return { id: target.id, state: target.state };
          }
          if (!allowed(c, target, user.id, true).includes(b.action)) throw new ForbiddenException();
          if (
            target.kind === 'Adjustment' &&
            ['Approve', 'Reject', 'PostAdjustment'].includes(b.action) &&
            (!user.mfaAt || user.mfaAt > Date.now() + 30000 || Date.now() - user.mfaAt > 300000)
          )
            throw new ForbiddenException(
              'Sign in with MFA within five minutes to review or post a correction.',
            );
          d = target;
          validateFields(actions[b.action], b.values, c);
          await progress(tx, p, c, d, user.id, b);
        }
        await tx.$executeRaw`insert into store_actions(property_id,request,document,actor,payload) values(${p},${b.request},${d.id},${user.id},${JSON.stringify(b)}::jsonb)`;
        await tx.auditLog.create({
          data: {
            propertyId: p,
            actorId: user.id,
            actorType: 'staff',
            targetType: 'store_document',
            targetId: d.id,
            action: 'store.' + b.action.toLowerCase(),
            after: { executive: c.executive, request: b.request, kind: d.kind, state: d.state },
          },
        });
        if (b.evidence)
          await tx.$executeRaw`insert into store_evidence values(${d.id},${b.request},${user.id},${b.evidence})`;
        if (b.preview) throw new Preview({ id: d.id, state: d.state });
        return { id: d.id, state: d.state };
      },
      { timeout: 60000 },
    );
  } catch (e) {
    if (e instanceof Preview) return { ...e.result, preview: true };
    throw e;
  }
}

export async function requireDirectAllowed(tx: Tx, p: string) {
  const [r] = await tx.$queryRaw<
    { review: string }[]
  >`select data->>'review' review from store_documents where property_id=${p} and kind='Policy' order by created desc limit 1`;
  if (r?.review === 'Require reviewed documents')
    throw new ConflictException('Use Store & Inventory to submit this change for approval.');
}
// Rebuild future recipe versions in dependency order. Do not overwrite a newer Studio profile.
async function refreshDependents(tx: Tx, p: string, c: Context, root: Doc) {
  const versions = await tx.$queryRaw<
    { id: string; item: string; data: Values; current: boolean }[]
  >`select distinct on(d.item) d.id,d.item,d.data, d.id=(select o.id from sku_operations o where o.property_id=d.property_id and o.kind='profile' and o.payload->>'item'=d.item order by created desc limit 1) as current from store_documents d where property_id=${p} and kind='Recipe' order by item,created desc,number desc`;
  const bySku = new Map(c.products.map((i) => [i.sku, i.id]));
  const deps = new Map(
    versions.map((v) => [
      v.item,
      v.data.recipe
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.startsWith('@'))
        .map((s) => bySku.get(s.slice(1).split('=')[0].trim())),
    ]),
  );
  const changed = new Set([root.item!]);
  for (let n = 0; n <= versions.length; n++) {
    let added = false;
    for (const v of versions)
      if (v.current && !changed.has(v.item) && deps.get(v.item)?.some((k) => k && changed.has(k))) {
        changed.add(v.item);
        added = true;
      }
    if (!added) break;
  }
  const pending = versions.filter((v) => changed.has(v.item));
  while (pending.length) {
    const index = pending.findIndex(
      (v) => !pending.some((x) => deps.get(v.item)?.includes(x.item)),
    );
    check(index >= 0, 'Circular subrecipe. Remove the dependency and save again.');
    const [v] = pending.splice(index, 1);
    if (v.item === root.item) continue;
    const id = randomUUID();
    await openDoc(tx, p, c, {
      ...root,
      id,
      item: v.item,
      data: {
        recipe: v.data.recipe,
        mode: v.data.mode,
        yield: v.data.yield,
        note: 'Recalculated after recipe ' + root.id,
      },
    });
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: root.author,
        actorType: 'staff',
        action: 'store.recipe.refresh',
        targetType: 'store_document',
        targetId: id,
        after: { source: root.id, item: v.item },
      },
    });
  }
}
async function conversionMap(tx: Tx, p: string, item: string, unit: string) {
  const packs = await tx.$queryRaw<
    { code: string; multiplier: string }[]
  >`select lower(data->>'name') code,data->>'multiplier' multiplier from store_documents where property_id=${p} and kind='Conversion' and state='Closed' and item=${item} and data->>'baseUnit'=${unit}`;
  return new Map(packs.map((r) => [r.code, +r.multiplier]));
}
// SKU=2 carton or SKU=90~10 (90 net base units at 10% preparation loss).
async function convertRecipe(tx: Tx, p: string, c: Context, recipe: string) {
  const lines = [];
  for (const line of recipe.trim().split(/\r?\n/)) {
    const parsed = /^([^=@]+)=\s*(\d+)(?:\s+([A-Za-z][A-Za-z0-9_-]*))?(?:~(\d{1,2}))?$/.exec(
      line.trim(),
    );
    if (!parsed) {
      lines.push(line);
      continue;
    }
    const [, sku, qty, unit, loss] = parsed;
    const i = c.products.find((r) => r.sku === sku.trim());
    check(i, 'Check SKU ' + sku);
    const u = unit?.toLowerCase();
    if (u && ['g', 'kg', 'ml', 'cl', 'l'].includes(u) && !loss) {
      lines.push(line);
      continue;
    }
    const factor = u ? (await conversionMap(tx, p, i.id, i.stockUnit)).get(u) : 1;
    check(factor, 'Use an approved pack or a base quantity for ' + sku);
    const gross = (units(qty) * factor * 100) / (100 - Number(loss || 0));
    check(Number.isSafeInteger(gross), 'Preparation loss must result in whole stock units');
    lines.push(i.sku + '=' + gross);
  }
  return lines.join('\n');
}
async function expandedRecipe(tx: Tx, p: string, c: Context, recipe: string, parent: string) {
  // A subrecipe is a frozen list of base ingredients. Referencing it as @SKU=2 uses two yields.
  const [plain, nested] = [false, true].map((flag) =>
    recipe
      .trim()
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('@') === flag),
  );
  const parts = plain.length
    ? ingredients(await convertRecipe(tx, p, c, plain.join('\n')), c.products, parent)
    : [];
  for (const line of nested) {
    const [, sku, n] = /^@([^=]+)=([1-9][0-9]*)$/.exec(line.trim()) || [];
    const item = c.products.find((i) => i.sku === sku?.trim());
    check(item && item.id !== parent, 'Use @SKU=whole batches for an existing subrecipe');
    const [doc] = await tx.$queryRaw<
      { data: Values }[]
    >`select data from store_documents where property_id=${p} and kind='Recipe' and item=${item.id} order by created desc limit 1`;
    check(doc, 'Missing subrecipe ' + sku);
    const batch: typeof parts = doc.data.components
      ? JSON.parse(doc.data.components)
      : ingredients(doc.data.recipe, c.products, item.id);
    for (const l of batch) {
      check(
        l.item !== parent &&
          c.products.some((i) => i.id === l.item && i.stockTracked && i.stockUnit === l.unit),
        'Check nested units or circular reference',
      );
      const prev = parts.find((x) => x.item === l.item);
      const qty = units(String(l.quantity * units(n) + (prev?.quantity || 0)), false, 1000000);
      if (prev) prev.quantity = qty;
      else parts.push({ ...l, quantity: qty });
    }
  }
  check(parts.length && parts.length <= 100, 'Use 1–100 base ingredients');
  return parts;
}
export async function storeRead(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
  range?: { start: string; end: string },
  dashboard = false,
) {
  const c = await context(db, p, user, grant);
  const names = new Map(c.locations.map((o) => [o.id, o.name]));
  for (const d of c.list) names.set('transit:' + d.id, 'In transit · ' + d.ref);
  const location = (id: string | null) => (id ? names.get(id) || 'Inactive location' : '');
  const costing = c.admin || c.accounts;
  const itemMap = new Map(c.products.map((i) => [i.id, i]));
  const namesByItem = new Map(c.options.item.map((i) => [i.id, i.name]));
  const product = (id: string | null) => (id ? namesByItem.get(id) || '' : '');
  const deadlines = await escalations27(db, p, c);
  const seen = new Set(
    (
      await db.$queryRaw<
        { document: string }[]
      >`select a.document from store_alerts27 a join store_documents d on a.document=d.id and a.revision=d.revision where a.property_id=${p} and a.staff=${user.id}`
    ).map((r) => r.document),
  );
  const documents = c.list.filter((d) => visible(c, d));
  const history = await db.$queryRaw<
    { document: string; action: string; name: string; created: Date; info: Values }[]
  >`select a.document,a.payload->>'action' action,u.name,a.created,a.payload->'values' info from store_actions a join users u on u.id=a.actor where a.property_id=${p} and a.document=any(${documents.map((d) => d.id)}::text[]) order by a.created`;
  const evidence = await db.$queryRaw<
    { document: string; request: string }[]
  >`select document,request from store_evidence where document=any(${documents.map((d) => d.id)}::text[]) union all select document,id as request from store_portal25 where property_id=${p} and document=any(${documents.map((d) => d.id)}::text[]) and response ? 'image' and ${costing}`;
  const active = new Set(['Counting', 'Recount']);
  const records = documents.map((d) => {
    const blind = active.has(d.state) || d.state === 'Counting bins';
    const data = Object.fromEntries(
      Object.entries(d.data)
        .filter(
          ([k]) =>
            ![
              'binOptions',
              'routeStamp',
              'originalCounters',
              ...(blind ? ['firstReport', 'recountReason'] : []),
              'basket',
              'batch',
              'balance',
              'mailActor',
              'mailTarget',
              'statementRevision',
              'stockKey',
              'originalId',
              ...(!costing ? ['unitMinor', 'costImpact'] : []),
              'folio',
              'parts',
              'components',
              'snapshot',
              'atAcceptance',
              'recheck',
              'lineItems',
              'fingerprint',
              'delta',
              'summary25',
              'lossRows',
              'profile25',
              'reply',
              'recipients',
              'counters',
              'way',
              'posted',
              'amount',
              'item',
              'fromStore',
              'source',
              'destination',
              'startRevision',
              'counter',
              'recounter',
              'dispatcher',
              'receiver',
              'invoicedBy',
              'approver',
            ].includes(k) &&
            (!blind || !['expected', 'count', 'firstCount', 'variance'].includes(k)),
        )
        .map(([k, v]) => [k, c.options[k]?.find((o) => o.id === v)?.name || v]),
    );
    const audit = history
      .filter((a) => a.document === d.id)
      .map(
        (a) =>
          a.created.toISOString().slice(0, 16).replace('T', ' ') +
          ' UTC · ' +
          a.name +
          ' · ' +
          a.action +
          ' ' +
          (blind
            ? ''
            : Object.entries(a.info)
                .filter(([k]) =>
                  [
                    'qty',
                    'actual',
                    'cost',
                    'lot',
                    'expires',
                    'note',
                    'reason',
                    'count',
                    'credit',
                  ].includes(k),
                )
                .map(([k, v]) => k + ' ' + v)
                .join(' · ')),
      );
    return {
      id: d.id,
      revision: d.revision,
      ref: d.ref,
      kind: d.kind,
      state: d.state,
      date: d.updated.toISOString(),
      product: product(d.item),
      location: [location(d.source), location(d.destination)].filter(Boolean).join(' → '),
      details: data,
      audit,
      evidence: evidence.filter((e) => e.document === d.id).map((e) => e.request),
      seen: seen.has(d.id),
      open: !terminal.includes(d.state),
      late:
        !terminal.includes(d.state) &&
        (Date.now() - d.updated.getTime() > deadlines(d) || (!!d.data.due && d.data.due < c.today)),
      actions: allowed(c, d, user.id).map((action) => ({
        action,
        label: commandNames[action] || action,
        fields: actions[action].map((k) =>
          field26(
            action,
            k,
            field(
              k,
              k === 'binChoice'
                ? { binChoice: choices(...JSON.parse(d.data.binOptions)) }
                : c.options,
            ),
          ),
        ),
      })),
    };
  });
  // Count progress is document-scoped. Never expose quantities to a blind counter.
  const binProgress = dashboard
    ? await db.$queryRaw<
        { document: string; total: number; done: number }[]
      >`select document,count(*)::int total,count(quantity)::int done from store_bins26 where property_id=${p} and document=any(${documents.filter((d) => d.kind === 'BinRound' && d.state === 'Counting bins').map((d) => d.id)}::text[]) group by document`
    : [];
  if (c.blindOnly)
    return {
      ...(dashboard ? { dashboard: { blind: true, binProgress } } : {}),
      proposals: [],
      readiness: 0,
      property: c.property.name,
      staffName: user.name,
      products: c.products.map((i) => ({
        id: i.id,
        tracked: i.stockTracked,
        sku: i.sku,
        name: (i.baseNameI18n as Values).en || i.sku,
        unit: i.stockUnit,
      })),
      today: c.today,
      currency: c.property.baseCurrency,
      valuation: null,
      missing: 0,
      extraReports: [],
      forms: [],
      records,
      rows: [],
      locations: c.options.source,
      policy: {},
      rules: [],
    };
  const balances = await db.stockBalance.findMany({
    where: { propertyId: p, ...(c.scope ? { locationKey: { in: [...c.scope] } } : {}) },
    orderBy: { updatedAt: 'desc' },
  });
  const lots = await db.$queryRaw<
    {
      id: string;
      balance_id: string;
      lot: string;
      remaining: number;
      expires: string;
      unit_cost: number;
      age: number;
    }[]
  >`select id,balance_id,lot,remaining,expires::text,unit_cost,(${c.today}::date-created::date)::int age from sku_lots where property_id=${p} and remaining>0 order by expires nulls last`;
  const moves = await db.$queryRaw<
    {
      balance: string;
      kind: string;
      qty: number;
      at: Date;
      reason: string;
      price: number | null;
      closing: number | null;
      actor: string;
    }[]
  >`select m."balanceId" balance,m.kind,m.quantity qty,m."createdAt" at,m.reason,c.price,c.closing,u.name actor from stock_movements m left join store_costs c on c.movement=m.id left join users u on u.id=m."actorId" where m."propertyId"=${p} and m."balanceId"=any(${balances.map((b) => b.id)}::text[]) and m."createdAt">=now()-interval '90 days' order by m."createdAt" desc limit 5000`;
  const demand = await db.$queryRaw<(Demand & { id: string })[]>`
 select "balanceId" id,
 coalesce(-sum(quantity) filter(where kind in ('fulfill','production_use','department_issue')),0)::int units,
 coalesce(-sum(quantity) filter(where kind in ('fulfill','production_use','department_issue') and "createdAt">=(now() at time zone 'UTC')-interval '7 days'),0)::int recent,
 coalesce(max(-quantity) filter(where kind in ('fulfill','production_use','department_issue')),0)::int peak,
 coalesce(-sum(quantity) filter(where kind='waste'),0)::int waste,
 count(*) filter(where kind in ('count','adjustment') and quantity<>0)::int changes,
 coalesce(sum(quantity) filter(where kind in ('count','adjustment')),0)::int counted
 from stock_movements where "propertyId"=${p} and "createdAt">=(now() at time zone 'UTC')-interval '30 days' group by 1`;
  const usage = new Map(demand.map((r) => [r.id, r]));
  const planning: (ReturnType<typeof planStock> & {
    item: string;
    location: string;
    source: string;
    blocked: boolean;
  })[] = [];
  const byId = new Map(balances.map((b) => [b.id, b]));
  const rows: Values[] = [];
  function row(
    section: string,
    item: string,
    where: string,
    detail: string,
    alert = '',
    date = '',
  ) {
    rows.push({ section, product: product(item), location: location(where), detail, alert, date });
  }
  const cash = (n: number) => c.property.baseCurrency + ' ' + (n / 100).toFixed(2);
  const live = c.products.filter((i) => i.isActive);
  const codes = await db.$queryRaw<
    { item_id: string }[]
  >`select distinct item_id from sku_links where property_id=${p} and state='active'`;
  const coded = new Set(codes.map((x) => x.item_id));
  const preparation = [
    ['Active products tracked', live.filter((i) => i.stockTracked).length],
    ['Active products with barcodes', live.filter((i) => coded.has(i.id)).length],
    [
      'Active products with balances',
      live.filter((i) => balances.some((b) => b.menuItemId === i.id)).length,
    ],
    ...(costing
      ? [['Active products with costs', live.filter((i) => (i.costPriceMinor ?? 0) > 0).length]]
      : []),
  ] as [string, number][];
  const readiness = live.length
    ? Math.round(
        (preparation.reduce((n, [, v]) => n + v, 0) * 100) / (live.length * preparation.length),
      )
    : 0;
  for (const [label, n] of preparation)
    row('Setup', '', '', label + ' · ' + n + ' / ' + live.length);
  for (const i of live) {
    const todo = [
      ...(!i.stockTracked ? ['Tracking off'] : []),
      ...(!balances.some((b) => b.menuItemId === i.id) ? ['No opening balance'] : []),
      ...(!coded.has(i.id) ? ['No barcode'] : []),
      ...(costing && (i.costPriceMinor ?? 0) <= 0 ? ['Add cost'] : []),
    ];
    if (todo.length) row('Setup', i.id, '', todo.join(' · '));
  }
  const isolated = await db.$queryRaw<
    { batch: string; balance: string; lot: string; qty: number; valid: boolean }[]
  >`select i.batch,i.balance,l.lot,l.remaining qty,(l.expires is null or l.expires>=${c.today}::date) valid from store_isolated i join sku_lots l on l.id=i.batch where i.property_id=${p}`;
  const holds = await db.$queryRaw<
    { balance: string; lot: string }[]
  >`select h.balance,l.lot from store_holds h join sku_lots l on l.id=h.batch where h.property_id=${p}`;
  const seals = await db.$queryRaw<
    { location: string; day: string }[]
  >`select location,day::text from store_periods where property_id=${p} and day>=${c.today}::date-90 order by day desc`;
  for (const seal of seals)
    if (!c.scope || c.scope.has(seal.location))
      row(
        'Closings',
        '',
        seal.location,
        seal.day === c.today ? 'Locked until midnight' : 'Closed',
        '',
        seal.day,
      );
  const averages = costing
    ? await db.$queryRaw<
        { location: string; item: string; average: string | null }[]
      >`select distinct on(location,item) location,item,average::text from store_journal where property_id=${p} order by location,item,seq desc`
    : [];
  const prices = new Map(averages.map((j) => [j.location + '|' + j.item, j.average]));
  function unitPrice(item: string, loc: string) {
    const price = prices.get(loc + '|' + item);
    return price == null ? itemMap.get(item)?.costPriceMinor : Number(price);
  }
  const stockFlows: {
    product: string;
    where: string;
    available: number;
    surplus: number;
    gap: number;
    used: number;
    value: number | null;
  }[] = [];
  const contractRows = costing
    ? await db.$queryRaw<
        Doc[]
      >`select distinct on(item,source,data->>'supplier') *, 'ST-'||number as ref from store_documents where property_id=${p} and kind='Contract' and state='Closed' order by item,source,data->>'supplier',updated desc`
    : [];
  const proposals: {
    supplier: string;
    name: string;
    source: string;
    lines: string;
    cost: number;
  }[] = [];
  const priceWatch = new Map<string, { supplier: string; name: string; cost: number }>();
  for (const d of contractRows) {
    const v = d.data,
      productId = d.item!,
      key = productId + '|' + d.source,
      price = money(v.cost);
    const supplier = c.options.supplier.find((s) => s.id === v.supplier);
    const current = itemMap.get(productId)?.costPriceMinor;
    if (supplier && v.due >= c.today && price < (priceWatch.get(key)?.cost ?? Infinity))
      priceWatch.set(key, { supplier: supplier.id, name: supplier.name, cost: price });
    row(
      'Supplier contracts',
      productId,
      d.source!,
      d.ref +
        ' · ' +
        (supplier?.name || 'Inactive supplier') +
        ' · ' +
        v.vendorCode +
        ' · ' +
        cash(price) +
        ' · ' +
        v.note,
      v.due < c.today ? 'Expired' : current && price > current ? 'Above catalogue cost' : '',
      v.due,
    );
  }
  if (costing) {
    const periods = await db.$queryRaw<
      {
        cutoff: string;
        reopened: boolean;
        totals: { debit: string; credit: string; total: string }[];
      }[]
    >`select through_day::text as cutoff,opened_by is not null as reopened,totals from store_periods22 where property_id=${p} order by created desc`;
    for (const period of periods)
      for (const entry of period.totals)
        row(
          'Period archive',
          '',
          '',
          (period.reopened ? 'Reopened' : 'Closed') +
            ' · Cumulative through ' +
            period.cutoff +
            ' · ' +
            entry.debit +
            ' / ' +
            entry.credit +
            ' · ' +
            cash(+entry.total),
          '',
          period.cutoff,
        );
    const chart = await db.$queryRaw<
      { account: string; category: string }[]
    >`select account,category from store_accounts22 where property_id=${p} order by category,account`;
    for (const account of chart)
      row('Chart of accounts', '', '', account.category + ' · ' + account.account);
  }
  const scorecard = new Map<
    string,
    { orders: number; received: number; late: number; unconfirmed: number }
  >();
  for (const d of documents) {
    const v = d.data;
    if (!['Cancelled', 'Rejected'].includes(d.state)) {
      if (!terminal.includes(d.state) && (v.expectedDate || v.due))
        row(
          'Calendar',
          d.item || '',
          d.source || '',
          d.ref + ' · ' + d.kind + ' · ' + d.state,
          (v.expectedDate || v.due) < c.today ? 'Past due' : '',
          v.expectedDate || v.due,
        );
      if (d.kind === 'Shipment' && d.state !== 'Closed')
        row(
          'Transfers',
          d.item || '',
          d.source!,
          d.ref + ' → ' + location(d.destination) + ' · ' + d.state + ' · ' + v.lines,
          d.state === 'Discrepancy' ? 'Investigate' : '',
        );
      if (costing && d.kind === 'Order' && d.state !== 'Requested') {
        const name = c.options.supplier.find((s) => s.id === v.supplier)?.name || v.supplier;
        const score = scorecard.get(name) || { orders: 0, received: 0, late: 0, unconfirmed: 0 };
        score.orders++;
        if (['Received', 'Closed'].includes(d.state)) score.received++;
        else if (!v.expectedDate) score.unconfirmed++;
        else if (v.expectedDate < c.today) score.late++;
        scorecard.set(name, score);
      }
      if (costing && Object.hasOwn(workflows22, d.kind)) {
        const section = (
          {
            LaundryBatch: 'Laundry register',
            Found: 'Lost and found',
            VendorBalance: 'Reconciliation',
            Inspection: 'Inspections',
            InspectionRoom: 'Inspections',
            Bottle: 'Beverage control',
            Returnables: 'Beverage control',
            Gift: 'Beverage control',
            Serving: 'Portion costing',
          } as Values
        )[d.kind];
        if (section)
          row(
            section,
            d.item || '',
            d.source || '',
            [
              d.ref,
              d.state,
              v.tag,
              v.name,
              v.room,
              v.temperature && v.temperature + ' °C',
              v.result,
              v.qty && v.qty + ' units',
              v.receivedClean && v.receivedClean + ' clean',
              v.damaged && v.damaged + ' damaged',
              v.missing && v.missing + ' missing',
              v.volumeMl && v.volumeMl + ' ml',
              v.difference &&
                'Difference ' + (d.kind === 'VendorBalance' ? cash(+v.difference) : v.difference),
              v.portionCost && 'Cost ' + v.portionCost,
              v.margin,
              v.lines,
              v.note,
              v.resolution,
            ]
              .filter(Boolean)
              .join(' · '),
            v.followUp ||
              (+v.difference
                ? 'Investigate'
                : d.state === 'Laundry discrepancy'
                  ? 'Resolve discrepancy'
                  : ''),
            v.due || '',
          );
      }
    }
  }
  for (const [supplier, x] of scorecard)
    row(
      'Delivery performance',
      '',
      '',
      supplier +
        ' · ' +
        x.orders +
        ' orders · ' +
        x.received +
        ' received or closed · ' +
        x.unconfirmed +
        ' awaiting confirmation · ' +
        x.late +
        ' past expected date',
      x.late ? 'Follow up' : '',
    );
  for (const item of live) {
    const bindings = item.outletMenuItems.filter((m) => !c.scope || c.scope.has(m.outletId));
    const problems = [
      !coded.has(item.id) && 'barcode',
      costing && (item.costPriceMinor ?? 0) <= 0 && 'cost',
      !item.stockTracked && 'tracking',
      !bindings.length && 'outlet',
    ].filter(Boolean);
    const routes = new Set(
      bindings.map((m) => m.supplyLocation ?? (m.stockMode === 'outlet' ? m.outletId : 'shared')),
    );
    for (const loc of routes) {
      if (c.scope && !c.scope.has(loc)) continue;
      if (!balances.some((b) => b.locationKey === loc && b.menuItemId === item.id))
        problems.push('opening at ' + location(loc));
      if (!c.rules.some((r) => r.location === loc && r.item === item.id))
        problems.push('rule at ' + location(loc));
    }
    row(
      'Product readiness',
      item.id,
      '',
      problems.length ? 'Check ' + problems.join(', ') : 'Ready for stock review',
      problems.length ? 'Incomplete' : '',
    );
    for (const m of bindings)
      row(
        'Outlet matrix',
        item.id,
        m.outletId,
        (m.supplyLocation
          ? 'Supplied by ' + location(m.supplyLocation)
          : m.stockMode === 'outlet'
            ? 'Outlet stock'
            : 'Shared stock') +
          ' · ' +
          (item.stockTracked ? 'Tracking' : 'Untracked'),
      );
  }
  for (const cfg of c.settings.filter(
    (x) => x.kind === 'Capacity' && c.options.source.some((s) => s.id === x.location),
  )) {
    const count = balances
      .filter((b) => b.locationKey === cfg.location)
      .reduce((n, b) => n + b.onHand, 0);
    row(
      'Capacity',
      '',
      cfg.location,
      cfg.data.zone +
        ' · ' +
        count +
        ' / ' +
        cfg.data.capacity +
        ' base units · ' +
        Math.round((100 * count) / +cfg.data.capacity) +
        '%',
      count > +cfg.data.capacity ? 'Over capacity' : '',
    );
  }

  if (range) {
    const { start, end } = range;
    check(
      z.string().date().safeParse(start).success &&
        z.string().date().safeParse(end).success &&
        start <= end &&
        end <= c.today,
      'Choose valid local dates through today',
    );
    const tz = c.property.timeZone;
    const summary = await db.$queryRaw<
      {
        item: string;
        location: string;
        net: number;
        closing: number;
        used: number;
        prior: number;
        received: number;
        loss: number;
        counted: number;
        avg: string | null;
      }[]
    >`
    with dates as (select ${start}::date::timestamp at time zone ${tz} as first,(${end}::date+1)::timestamp at time zone ${tz} as last,(${start}::date-(${end}::date-${start}::date+1))::timestamp at time zone ${tz} as prior),
    closing as (select distinct on(j.location,j.item) j.location,j.item,j.closing,j.average from store_journal j,dates d where j.property_id=${p} and j.created<d.last and j.location=any(${c.options.source.map((i) => i.id)}::text[]) order by j.location,j.item,j.seq desc),
    activity as (select j.location,j.item,sum(j.qty) filter(where j.created>=d.first) net,
    sum(j.qty) filter(where j.created>=d.first and j.qty>0 and m.kind<>'count') received,
    -sum(j.qty) filter(where j.created>=d.first and m.kind in ('fulfill','production_use')) used,
    -sum(j.qty) filter(where j.created<d.first and m.kind in ('fulfill','production_use')) prior,
    -sum(j.qty) filter(where j.created>=d.first and m.kind in ('waste','complimentary')) loss,
    sum(j.qty) filter(where j.created>=d.first and m.kind='count') counted
    from store_journal j join stock_movements m on j.movement=m.id cross join dates d where j.property_id=${p} and j.created>=d.prior and j.created<d.last group by j.location,j.item)
    select c.*,c.average::text as avg,coalesce(a.net,0)::int net,coalesce(a.received,0)::int received,coalesce(a.used,0)::int used,coalesce(a.prior,0)::int prior,coalesce(a.loss,0)::int loss,coalesce(a.counted,0)::int counted from closing c left join activity a using(location,item) order by c.location,c.item`;
    for (const r of summary) {
      if (!itemMap.has(r.item)) continue;
      const opening = r.closing - r.net,
        mean = (opening + r.closing) / 2;
      row(
        'Period comparison',
        r.item,
        r.location,
        'Opening ' +
          opening +
          ' · In ' +
          r.received +
          ' · Used ' +
          r.used +
          ' (previous ' +
          r.prior +
          ') · Waste & comps ' +
          r.loss +
          ' · Other net ' +
          (r.net - r.received + r.used + r.loss - r.counted) +
          ' · Count difference ' +
          r.counted +
          ' · Closing ' +
          r.closing +
          ' · Turnover ' +
          (mean > 0 ? (r.used / mean).toFixed(2) + '×' : '—') +
          (costing
            ? ' · Closing value ' + (r.avg == null ? 'Unknown' : cash(+r.avg * r.closing))
            : ''),
        r.counted ? 'Investigate count' : '',
        start + ' – ' + end,
      );
    }
    if (costing) {
      const accounts = await db.$queryRaw<
        { location: string; debit: string; credit: string; amount: string; missing: number }[]
      >`select location,debit,credit,sum(amount)::text amount,count(*) filter(where amount is null)::int missing from store_postings where property_id=${p} and created>=${start}::date::timestamp at time zone ${tz} and created<(${end}::date+1)::timestamp at time zone ${tz} group by 1,2,3`;
      for (const entry of accounts)
        row(
          'Period ledger',
          '',
          entry.location,
          entry.debit +
            ' / ' +
            entry.credit +
            ' · ' +
            (entry.amount == null ? 'Unknown' : cash(+entry.amount)),
          entry.missing ? entry.missing + ' costs missing' : '',
          start + ' – ' + end,
        );
    }
  }

  const brief = (label: string, n: number) =>
    row('Briefing', '', '', n + ' · ' + label, '', c.today);
  brief('Open documents', records.filter((d) => d.open).length);
  brief('Overdue documents', records.filter((d) => d.late).length);
  for (const d of records.filter((r) => r.late))
    row('Briefing', '', '', d.ref + ' · ' + d.kind + ' · ' + d.location, 'Follow up');
  const actionsByDay = documents.filter(
    (d) => d.updated.toLocaleDateString('sv-SE', { timeZone: c.property.timeZone }) === c.today,
  );
  brief('Documents updated today', actionsByDay.length);
  const unique = new Set<string>();
  for (const d of documents) {
    const v = d.data;
    if (d.kind === 'Handover')
      row(
        'Handovers',
        '',
        d.source || '',
        d.ref + ' · ' + v.note + ' · ' + (v.acceptedBy || d.state),
        d.state === 'Requested' ? 'Sign off' : '',
      );
    if (d.kind === 'Count' && v.size && v.expected) {
      const delta = Number(v.firstCount || v.count) - Number(v.expected);
      row(
        'Bar checks',
        d.item!,
        d.source!,
        d.ref +
          ' · Expected ' +
          v.expected +
          ' · Measured ' +
          (v.firstCount || v.count) +
          ' · Difference ' +
          delta +
          ' · ' +
          (delta / +v.size).toFixed(2) +
          ' bottles',
        delta < 0 ? 'Investigate short pour balance' : '',
      );
    }
    if (['Minibar', 'GuestCharge'].includes(d.kind))
      row(
        'Minibar',
        '',
        d.source!,
        d.ref + ' · ' + v.room + ' · ' + (v.receipt || d.state),
        d.state === 'Awaiting bill' ? 'Link guest receipt' : '',
      );
    if (v.stage)
      row(
        'Laundry',
        '',
        d.source!,
        v.stage + ' · ' + d.ref + ' · ' + d.state + ' · ' + location(d.destination),
      );
    if (d.kind === 'Production' && v.measured)
      row(
        'Yield',
        d.item!,
        d.source!,
        d.ref + ' · ' + v.measured + ' produced · ' + v.variance + ' vs plan',
        +v.variance < 0 ? 'Below plan' : '',
      );
    if (d.state !== 'Closed') continue;
    if (d.kind === 'Par' && !unique.has('room' + v.room + d.item + d.source)) {
      unique.add('room' + v.room + d.item + d.source);
      row('Amenities', d.item!, d.source!, v.room + ' · Standard ' + v.target);
    }
    if (costing && d.kind === 'Petty')
      row(
        'Petty cash',
        '',
        d.source!,
        d.ref +
          ' · ' +
          v.flow +
          ' · ' +
          v.credit +
          ' · ' +
          cash(money(v.total)) +
          ' · Balance ' +
          cash(Math.round(+v.remaining * 100)),
        '',
        d.updated.toISOString(),
      );
  }
  const assets = documents
    .filter((d) => ['Asset', 'ServiceAsset'].includes(d.kind) && d.state === 'Closed')
    .sort((a, b) => +b.updated - +a.updated);
  for (const d of assets)
    if (!unique.has('asset' + d.data.tag)) {
      unique.add('asset' + d.data.tag);
      row(
        'Equipment',
        '',
        d.source!,
        d.data.tag + ' · ' + d.data.room + ' · Next service ' + d.data.due,
        d.data.due <= c.today ? 'Service due' : '',
      );
    }

  const zones = c.settings.filter((s) => s.kind.startsWith('Zone:'));
  for (const plan of c.settings) {
    if (c.scope && !c.scope.has(plan.location)) continue;
    const v = plan.data;
    if (plan.kind.startsWith('Zone:'))
      row('Routes', v.item, plan.location, v.zone + ' · ' + v.bin + ' · stop ' + v.sequence);
    if (!costing) continue;
    if (plan.kind.startsWith('Depreciate:')) {
      const start = new Date(v.start),
        now = new Date(c.today);
      const months = Math.min(
        +v.months,
        Math.max(
          0,
          (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
            now.getUTCMonth() -
            start.getUTCMonth() -
            (now.getUTCDate() < start.getUTCDate() ? 1 : 0),
        ),
      );
      const accumulated = Math.round((money(v.cost) * months) / +v.months);
      row(
        'Asset values',
        '',
        plan.location,
        (c.options.asset?.find((a) => a.id === v.asset)?.name || v.asset) +
          ' · ' +
          months +
          ' of ' +
          v.months +
          ' months · Depreciation ' +
          cash(accumulated) +
          ' · Book value ' +
          cash(money(v.cost) - accumulated),
        '',
        v.start,
      );
    }
    if (v.cadence)
      row(
        'Schedules',
        '',
        plan.location,
        commandNames[plan.kind] + ' · ' + v.cadence + ' · ' + (plan.result || 'No runs yet'),
        plan.result && !plan.result.includes(' created on ') && !plan.result.startsWith('No items')
          ? 'Check schedule'
          : '',
        plan.next || '',
      );
    if (plan.kind === 'Controls')
      row(
        'Schedules',
        '',
        plan.location,
        'Invoice tolerance ' +
          +v.tolerance / 100 +
          '% · Recount at ' +
          (+v.valueLimit ? cash(+v.valueLimit * 100) : 'quantity threshold') +
          ' · Pour tolerance ' +
          v.pourLimit +
          ' · Lead time ' +
          v.lead +
          ' days · Buffer ' +
          v.buffer +
          ' days',
      );
  }
  const picks: { sequence: number; item: string; loc: string; label: string }[] = [];
  for (const d of documents) {
    const v = d.data;
    if (d.kind === 'Shipment' && d.state === 'Approved' && (!c.scope || c.scope.has(d.source!))) {
      for (const line of lineList(d)) {
        const zone = zones.find((z) => z.location === d.source && z.data.item === line.item)?.data;
        picks.push({
          sequence: zone ? +zone.sequence : Number.MAX_SAFE_INTEGER,
          item: line.item,
          loc: d.source!,
          label:
            d.ref +
            ' · ' +
            (zone ? zone.zone + ' / ' + zone.bin : 'Unassigned bin') +
            ' · ' +
            line.qty +
            ' ' +
            line.unit,
        });
      }
    }
    if (d.kind === 'RoomTask')
      row(
        'Work orders',
        '',
        d.source!,
        d.ref +
          ' · ' +
          v.task +
          ' · ' +
          v.room +
          ' · ' +
          (v.resolution || v.note) +
          ' · ' +
          d.state,
        d.state === 'Open' && v.due <= c.today ? 'Due' : '',
        v.due,
      );
    if (d.kind === 'Simulation')
      row(
        'Scenarios',
        d.item!,
        d.source!,
        v.qty + ' units · Cost ' + v.cost + ' · Sell ' + v.total + ' · ' + v.result,
        '',
        d.created.toISOString(),
      );
    if (d.kind === 'CashCount' && d.state === 'Closed')
      row(
        'Petty cash',
        '',
        d.source!,
        d.ref + ' · Counted ' + cash(+v.actual) + ' · Variance ' + cash(+v.variance),
        +v.variance ? 'Investigate' : '',
      );
    if (
      d.kind === 'Order' &&
      costing &&
      !['Requested', 'Cancelled', 'Rejected'].includes(d.state)
    ) {
      const supplier = c.options.supplier?.find((a) => a.id === v.supplier)?.name || 'Supplier';
      for (const l of lineList(d)) {
        const cost = itemMap.get(l.item)?.costPriceMinor;
        row(
          'Purchase prices',
          l.item,
          d.source!,
          d.ref +
            ' · ' +
            supplier +
            ' · ' +
            cash(l.cost!) +
            ' × ' +
            l.qty +
            (cost ? ' · ' + ((l.cost! / cost - 1) * 100).toFixed(1) + '% vs catalogue' : ''),
          cost && l.cost! > cost * 1.1 ? 'Above catalogue by over 10%' : '',
          d.created.toISOString(),
        );
      }
    }
  }
  for (const pick of picks.sort((a, b) => a.sequence - b.sequence))
    row('Picking list', pick.item, pick.loc, pick.label);
  if (costing) {
    const ledger = await db.$queryRaw<
      {
        debit: string;
        credit: string;
        location: string;
        amount: string | null;
        reference: string;
        created: Date;
      }[]
    >`select debit,credit,location,amount::text,reference,created from store_postings where property_id=${p} order by seq desc limit 1000`;
    for (const e of ledger)
      row(
        'Accounting entries',
        '',
        e.location,
        e.reference +
          ' · Dr ' +
          e.debit +
          ' / Cr ' +
          e.credit +
          ' · ' +
          (e.amount === null ? 'Cost missing' : cash(+e.amount)),
        e.amount === null ? 'Missing cost' : '',
        e.created.toISOString(),
      );
    const accounts = await db.$queryRaw<
      { account: string; dr: string; cr: string; missing: number }[]
    >`select a.account,sum(coalesce(a.dr,0))::text dr,sum(coalesce(a.cr,0))::text cr,count(*) filter(where amount is null)::int missing from store_postings s cross join lateral (values (s.debit,s.amount,0),(s.credit,0,s.amount)) as a(account,dr,cr) where s.property_id=${p} group by a.account order by a.account`;
    for (const a of accounts)
      row(
        'Trial balance',
        '',
        '',
        a.account +
          ' · Dr ' +
          cash(+a.dr) +
          ' · Cr ' +
          cash(+a.cr) +
          ' · Net ' +
          cash(+a.dr - +a.cr),
        a.missing ? a.missing + ' uncosted entries' : '',
      );
    const total = accounts.reduce((n, a) => n + Number(a.dr), 0);
    row(
      'Trial balance',
      '',
      '',
      'Inventory accounts since activation · Total debits and credits ' + cash(total),
    );
  }

  const health: { item: string; location: string; free: number; low: boolean }[] = [];
  let riskValue = 0;
  let valuation = 0,
    missing = 0;
  for (const b of balances) {
    const i = itemMap.get(b.menuItemId);
    if (!i) continue;
    const here = lots.filter((l) => l.balance_id === b.id);
    const rule = c.rules.find((r) => r.item === i.id && r.location === b.locationKey);
    const expired = here.reduce(
      (sum, l) => sum + (l.expires && l.expires < c.today ? l.remaining : 0),
      0,
    );
    const held = holds.filter((l) => l.balance === b.id);
    const frozen = isolated.filter((x) => x.balance === b.id);
    for (const x of frozen)
      row('Quarantine', i.id, b.locationKey, x.lot + ' · ' + x.qty + ' isolated', 'Review lot');
    const left = held.length
      ? 0
      : Math.max(
          0,
          b.onHand - b.reserved - expired - frozen.reduce((n, x) => n + (x.valid ? x.qty : 0), 0),
        );
    if (held.length)
      row(
        'Quarantine',
        i.id,
        b.locationKey,
        'All movements blocked pending review · ' + held.map((l) => l.lot).join(', '),
        'Quarantine',
      );
    const low = !b.locationKey.startsWith('transit:') && left <= (rule?.minimum ?? 0);
    if (dashboard && i.isActive && i.stockTracked && !b.locationKey.startsWith('transit:'))
      health.push({ item: i.id, location: location(b.locationKey), free: left, low });
    for (const lot of here) {
      const days = lot.expires
        ? Math.round((Date.parse(lot.expires) - Date.parse(c.today)) / 86400000)
        : Infinity;
      const group =
        lot.age <= 30 ? '0–30' : lot.age <= 60 ? '31–60' : lot.age <= 90 ? '61–90' : '91+';
      const text =
        lot.lot +
        ' · ' +
        lot.remaining +
        ' ' +
        i.stockUnit +
        (costing && lot.unit_cost != null ? ' · ' + cash(lot.remaining * lot.unit_cost) : '');
      row('Ageing', i.id, b.locationKey, text + ' · ' + group + ' days old', '', lot.expires || '');
      if (days <= 60)
        row(
          'Expiry centre',
          i.id,
          b.locationKey,
          text +
            ' · ' +
            (days < 0
              ? 'Expired'
              : (days <= 7 ? '0–7' : days <= 14 ? '8–14' : days <= 30 ? '15–30' : '31–60') +
                ' days to expiry'),
          days < 0 ? 'Isolate and review' : 'Check use or supplier return',
          lot.expires,
        );
    }
    if (dashboard && i.isActive && i.stockTracked && !b.locationKey.startsWith('transit:')) {
      const exp = here.flatMap((l) =>
        l.expires
          ? [
              {
                days: Math.round((Date.parse(l.expires) - Date.parse(c.today)) / 86400000),
                units: l.remaining,
              },
            ]
          : [],
      );
      planning.push({
        item: i.id,
        location: location(b.locationKey),
        source: b.locationKey,
        blocked: !!held.length,
        ...planStock(left, rule, usage.get(b.id), exp),
      });
    }
    const need = usage.get(b.id)?.units || 0;
    const valuePerUnit = unitPrice(i.id, b.locationKey);
    stockFlows.push({
      product: i.id,
      where: b.locationKey,
      available: left,
      surplus: rule ? Math.max(0, left - rule.target) : 0,
      gap: rule && left <= rule.minimum ? Math.max(0, rule.target - left) : 0,
      used: need,
      value: costing && valuePerUnit != null ? valuePerUnit * need : null,
    });
    row(
      'Stock cover',
      i.id,
      b.locationKey,
      left +
        ' available · ' +
        need +
        ' used in 30 days · ' +
        (need ? Math.floor((left * 30) / need) + ' days remaining' : 'No recorded demand'),
      need > 0 && left * 30 < 7 * need ? 'Under 7 days' : '',
    );

    const rate = demand.find((r) => r.id === b.id);
    const average = unitPrice(i.id, b.locationKey);
    if (rule) {
      const config = locationControls(c, b.locationKey),
        lead = Number(config.lead || 0) + Number(config.buffer || 0);
      const point = Math.max(rule.minimum, Math.ceil(((rate?.units || 0) * lead) / 30));
      if (left <= point) {
        const qty =
          Math.ceil((Math.max(rule.target, point + rule.pack) - left) / rule.pack) * rule.pack;
        row(
          'Suggestions',
          i.id,
          b.locationKey,
          qty +
            ' units · ' +
            qty / rule.pack +
            ' packs · Minimum with lead time ' +
            point +
            (average == null ? '' : ' · Estimated spend ' + cash(average * qty)),
          'Check supply',
        );
      }
    }
    if (costing) {
      const danger = held.length
        ? b.onHand
        : Math.min(
            b.onHand,
            here
              .filter(
                (l) =>
                  (l.expires &&
                    Date.parse(l.expires) - Date.parse(c.today) <= (rule?.days ?? 30) * 86400000) ||
                  frozen.some((x) => l.id === x.batch),
              )
              .reduce((n, l) => n + l.remaining, 0),
          );
      if (danger) {
        riskValue += danger * (average ?? 0);
        row(
          'At risk',
          i.id,
          b.locationKey,
          danger +
            ' units near expiry or on hold · ' +
            (average == null ? 'Unknown cost' : cash(average * danger)),
          'Review stock',
        );
      }
      if (!rate?.units && b.onHand > 0)
        row(
          'At risk',
          i.id,
          b.locationKey,
          'No recorded usage in 30 days · ' +
            (average == null ? 'Unknown cost' : cash(average * b.onHand)),
        );
    }
    const value = average == null ? null : average * b.onHand;
    if (value == null && b.onHand) missing++;
    else valuation += value || 0;
    row(
      'Stock',
      i.id,
      b.locationKey,
      `${b.onHand} on hand · ${b.reserved} reserved · ${left} available` +
        (costing ? ' · ' + (value == null ? 'No cost' : cash(value)) : '') +
        (rule ? ' · ' + rule.category + ' · Pack of ' + rule.pack : ''),
      low ? 'Low stock' : '',
    );
    const used = rate?.units || 0,
      variance = rate?.counted || 0;
    row(
      'Consumption',
      i.id,
      b.locationKey,
      `30 days · ${used} used · ${rate?.waste || 0} waste · ${variance} count variance · ${used - variance} usage adjusted for counts`,
      rate?.waste && rate.waste > Math.max(1, used / 10)
        ? 'High waste'
        : variance
          ? 'Check variance'
          : used === 0 && b.onHand > 0
            ? 'Slow moving'
            : '',
    );
    if (used > 0) {
      const days = Math.max(0, Math.floor((30 * left) / used));
      row(
        'Forecast',
        i.id,
        b.locationKey,
        days + ' days remaining · ' + (used / 30).toFixed(2) + ' per day',
        days <= 3 ? 'Order soon' : '',
      );
    }
    if (variance || rate?.waste)
      row(
        'Loss analysis',
        i.id,
        b.locationKey,
        'Usage ' +
          used +
          ' · Count delta ' +
          variance +
          ' · Waste ' +
          (rate?.waste || 0) +
          (costing && average != null
            ? ' · Net cost impact ' + cash(((rate?.waste || 0) - variance) * average)
            : ''),
        variance < 0 ? 'Investigate shortage' : '',
      );
    if (rule) {
      const need = Math.max(0, Math.max(rule.target, Math.ceil((used * 14) / 30)) - left);
      row(
        'Reorder',
        i.id,
        b.locationKey,
        `Min ${rule.minimum} · Target ${rule.target} · 14-day forecast ${Math.ceil((used * 14) / 30)} · ${Math.ceil(need / rule.pack)} packs to replenish` +
          (costing
            ? ' · ' +
              (c.options.supplier.find((s) => s.id === rule.supplier)?.name ||
                'No preferred supplier')
            : ''),
        low ? 'Reorder' : '',
      );
    }
    for (const l of here) {
      const days = l.expires ? (Date.parse(l.expires) - Date.parse(c.today)) / 86400000 : Infinity;
      row(
        'Batches',
        i.id,
        b.locationKey,
        `${l.lot} · ${l.remaining} left · ${l.age} days old · ${l.expires ? l.expires + ' · ' + days + ' days to expiry' : 'No expiry'}` +
          (costing ? ' · ' + cash(l.unit_cost) + ' per unit' : ''),
        days < 0 ? 'Expired' : days <= (rule?.days ?? 30) ? 'Expiring' : '',
      );
    }
  }
  for (const m of moves) {
    const b = byId.get(m.balance);
    if (!b || !itemMap.has(b.menuItemId)) continue;
    row(
      'Movements',
      b.menuItemId,
      b.locationKey,
      `${m.kind} · ${m.qty > 0 ? '+' : ''}${m.qty} · Closing ${m.closing ?? '—'} · ${m.reason} · ${m.actor || 'System'}` +
        (costing && m.price != null ? ' · ' + cash(m.qty * m.price) : ''),
      '',
      m.at.toISOString(),
    );
  }
  if (costing) {
    for (const d of documents.filter((d) => ['Quote', 'Purchase'].includes(d.kind))) {
      row(
        'Supplier costs',
        d.item!,
        '',
        (c.options.supplier.find((s) => s.id === d.data.supplier)?.name || 'Supplier') +
          ' · ' +
          cash(money(d.data.cost)) +
          ' · ' +
          d.ref +
          ' · ' +
          d.state,
        '',
        d.created.toISOString(),
      );
    }
    const recipeCosts = new Map<string, number>();
    const profiles = await db.$queryRaw<
      {
        item: string;
        parts: { item: string; quantity: number; unit?: string }[];
        consume: boolean;
      }[]
    >`select distinct on (payload->>'item') payload->>'item' item,payload->'ingredients' parts,payload->>'consume'='true' as consume from sku_operations where property_id=${p} and kind='profile' order by payload->>'item',created desc`;
    for (const profile of profiles) {
      if (!Array.isArray(profile.parts) || !profile.parts.length || !itemMap.has(profile.item))
        continue;
      let total = 0,
        complete = true;
      const parts = profile.parts.map((part) => {
        const ingredient = itemMap.get(part.item);
        if (
          !ingredient?.costPriceMinor ||
          ingredient.costPriceMinor < 0 ||
          (part.unit && part.unit !== ingredient.stockUnit)
        )
          complete = false;
        total += part.quantity * (ingredient?.costPriceMinor ?? 0);
        return (
          (ingredient?.sku || 'Unknown') +
          ' × ' +
          Number(part.quantity.toFixed(4)) +
          ' ' +
          (part.unit || ingredient?.stockUnit || '')
        );
      });
      if (complete) recipeCosts.set(profile.item, Math.round(total));
      row(
        'Recipes',
        profile.item,
        '',
        (profile.consume ? 'On sale' : 'Cost estimate') +
          ' · ' +
          (complete ? cash(Math.round(total)) + ' per serving' : 'Cost incomplete') +
          ' · ' +
          parts.join(', '),
        complete ? '' : 'Check ingredient costs',
      );
    }
    const sales = await db.$queryRaw<
      { id: string; outlet: string; amount: string; portions: string; cost: string | null }[]
    >`select m."menuItemId" id,o."outletId" outlet,sum(i.quantity)::text portions,sum(i."linePriceMinor")::text amount,case when count(coalesce(fc.cost,snap.unit_cost,c.unit_cost))=count(*) then sum(coalesce(fc.cost,snap.unit_cost*i.quantity,c.unit_cost::bigint*i.quantity))::text end cost from order_items i join orders o on o.id=i."orderId" join outlet_menu_items m on m.id=i."outletMenuItemId" left join store_recipe25 snap on snap.line_id=i.id left join sku_sale_cost c on c.line_id=i.id left join store_fulfilled_cost fc on fc.property_id=o."propertyId" and fc.line_id=i.id where o."propertyId"=${p} and o.currency=${c.property.baseCurrency} and o."placedAt">=now()-interval '30 days' and o.status in ('completed','delivered','closed') and not o."isSynthetic" and i.status not in ('voided','cancelled') group by 1,2`;

    const usage = await db.$queryRaw<
      {
        id: string;
        outlet: string;
        portions: string;
        legacy: boolean;
        parts: { quantity: number; unit: string; item: string }[];
      }[]
    >`select m."menuItemId" id,o."outletId" outlet,sum(i.quantity)::text portions,snap.line_id is null as legacy,coalesce(snap.parts,r.payload->'ingredients') parts from order_items i join orders o on o.id=i."orderId" join outlet_menu_items m on m.id=i."outletMenuItemId" left join store_recipe25 snap on snap.line_id=i.id join lateral (select payload from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=m."menuItemId" and (snap.line_id is null or id=snap.profile) order by created desc,id desc limit 1) r on true where r.payload->>'consume'='true' and o."propertyId"=${p} and o.currency=${c.property.baseCurrency} and o."placedAt">=now()-interval '30 days' and o.status in ('completed','delivered','closed') and not o."isSynthetic" and i.status not in ('voided','cancelled') group by 1,2,4,5`;
    const theoretical = new Map<string, number>();
    for (const sale of usage) {
      if (!Array.isArray(sale.parts)) continue;
      for (const part of sale.parts) {
        const qty = part.quantity * Number(sale.portions);
        theoretical.set(part.item, (theoretical.get(part.item) || 0) + qty);
        row(
          'Recipe demand',
          part.item,
          sale.outlet,
          product(sale.id) +
            ' × ' +
            sale.portions +
            (sale.legacy ? ' · estimate at current recipe · ' : ' · sale snapshot · ') +
            Number(qty.toFixed(4)) +
            ' ' +
            (part.unit || 'units'),
        );
      }
    }
    for (const [item, expected] of theoretical) {
      const ids = new Set(balances.filter((b) => b.menuItemId === item).map((b) => b.id));
      const rates = demand.filter((r) => ids.has(r.id));
      const actual = rates.reduce((sum, r) => sum + r.units + r.waste - r.counted, 0);
      row(
        'Ingredient comparison',
        item,
        '',
        '30 days · Expected usage including legacy estimates ' +
          Number(expected.toFixed(4)) +
          ' · Recorded depletion including production, waste and count corrections ' +
          actual +
          ' · Difference ' +
          Number((actual - expected).toFixed(4)),
        !ids.size
          ? 'Missing opening balance'
          : Math.abs(actual - expected) > 0.001
            ? 'Review other uses or recipe changes'
            : '',
      );
    }
    const thresholds = await db.$queryRaw<
      { item: string; limit: number }[]
    >`select distinct on(item) item,(data->>'percent')::int as "limit" from store_documents where property_id=${p} and kind='MenuTarget' and state='Closed' order by item,updated desc`;
    const popularity =
      sales.reduce((n, i) => n + Number(i.portions), 0) / Math.max(1, sales.length);
    for (const s of sales) {
      const cost = s.cost == null ? recipeCosts.get(s.id) : Number(s.cost) / Number(s.portions);
      if (cost == null || !+s.amount) continue;
      const goal = Number(
        documents.find((d) => d.kind === 'Target' && d.item === s.id && d.state === 'Closed')?.data
          .goal || 65,
      );
      const percent = (100 * cost * Number(s.portions)) / Number(s.amount);
      const limit = thresholds.find((t) => t.item === s.id)?.limit ?? 100 - goal;
      if (limit > 0)
        row(
          'Menu price review',
          s.id,
          s.outlet,
          (s.cost == null ? 'Estimated' : 'Recorded') +
            ' cost ' +
            cash(cost) +
            ' per serving · ' +
            percent.toFixed(1) +
            '% of sales · Target ' +
            limit +
            '% · Minimum price at target ' +
            cash(Math.ceil((100 * cost) / limit)),
          percent > limit ? 'Above target' : '',
        );
      const high = +s.portions >= popularity;
      row(
        'Menu analysis',
        s.id,
        s.outlet,
        (percent <= 100 - goal ? (high ? 'Star' : 'Puzzle') : high ? 'Plowhorse' : 'Dog') +
          ' · ' +
          s.portions +
          ' sold · ' +
          (s.cost == null ? 'Estimated ' : '') +
          'margin ' +
          (100 - percent).toFixed(1) +
          '% · Cost ' +
          percent.toFixed(1) +
          '% · Margin goal ' +
          goal +
          '% · Suggested price ' +
          cash(Math.ceil((cost * 100) / (100 - goal))),
        percent > 100 - goal ? 'Below target' : '',
      );
    }
    for (const s of sales)
      row(
        'Margins',
        s.id,
        s.outlet,
        '30 days · Sales ' +
          cash(+s.amount) +
          (s.cost != null
            ? ' · Estimated gross profit ' +
              cash(+s.amount - Number(s.cost)) +
              (+s.amount ? ' · ' + ((1 - Number(s.cost) / +s.amount) * 100).toFixed(1) + '%' : '')
            : recipeCosts.has(s.id)
              ? ' · Estimated gross profit at current recipe cost ' +
                cash(+s.amount - Number(s.portions) * recipeCosts.get(s.id)!)
              : ' · Missing sale cost'),
      );
  }
  const activeBins = new Set<string>();
  for (const d of documents) {
    if (d.kind === 'Bin' && !activeBins.has(d.item + '@' + d.source)) {
      row('Bins', d.item!, d.source!, d.data.bin + ' · ' + d.data.note);
      activeBins.add(d.item + '@' + d.source);
    }
    if (d.kind === 'Incident')
      row(
        'Incidents',
        d.item!,
        d.source!,
        d.ref + ' · ' + d.data.note + ' · ' + (d.data.resolution || 'Open'),
        d.state === 'Open' ? 'Investigate' : '',
        d.created.toISOString(),
      );
  }
  const changes = await db.$queryRaw<
    {
      location: string;
      item: string;
      change: number;
      sales: number;
      incoming: number;
      waste: number;
      adjust: number;
    }[]
  >`select "locationKey" location,"menuItemId" item,sum(quantity)::int change,
 sum(case when kind='fulfill' then -quantity else 0 end)::int sales,
 sum(greatest(quantity,0))::int incoming,sum(case when kind='waste' then -quantity else 0 end)::int waste,
 sum(case when kind in ('count','adjustment') then quantity else 0 end)::int adjust
 from stock_movements m join stock_balances s on s.id=m."balanceId" where m."propertyId"=${p} and m."createdAt">=(${c.today}::date::timestamp at time zone ${c.property.timeZone} at time zone 'UTC') group by 1,2`;
  for (const b of balances) {
    if (!itemMap.has(b.menuItemId)) continue;
    const day = changes.find((i) => i.location === b.locationKey && i.item === b.menuItemId);
    row(
      'Daily close',
      b.menuItemId,
      b.locationKey,
      'Opening ' +
        (b.onHand - (day?.change || 0)) +
        ' · In ' +
        (day?.incoming || 0) +
        ' · Out ' +
        ((day?.incoming || 0) - (day?.change || 0)) +
        ' · Sold / used ' +
        (day?.sales || 0) +
        ' · Waste ' +
        (day?.waste || 0) +
        ' · Net adjustments ' +
        (day?.adjust || 0) +
        ' · Closing ' +
        b.onHand,
      day && (day.waste || Math.abs(day.adjust) > +(c.policy?.threshold || 0))
        ? 'Review movement'
        : '',
      c.today,
    );
  }
  if (costing) {
    const journal = await db.$queryRaw<
      {
        location: string;
        item: string;
        debit: string;
        credit: string;
        qty: number;
        value: string | null;
        average: string | null;
        created: Date;
      }[]
    >`select location,item,debit,credit,qty,value::text,average::text,created from store_journal where property_id=${p} and created>=now()-interval '90 days' order by seq desc limit 5000`;
    for (const j of journal)
      row(
        'Journal',
        j.item,
        j.location,
        'Dr ' +
          j.debit +
          ' · Cr ' +
          j.credit +
          ' · ' +
          j.qty +
          ' units · ' +
          (j.value == null ? 'Cost missing' : cash(+j.value)),
        j.value == null ? 'Missing cost' : '',
        j.created.toISOString(),
      );
    for (const b of balances) {
      const price =
        averages.find((j) => j.location === b.locationKey && j.item === b.menuItemId)?.average ??
        itemMap.get(b.menuItemId)?.costPriceMinor;
      row(
        'Valuation',
        b.menuItemId,
        b.locationKey,
        price == null
          ? 'No cost'
          : 'Moving average ' + cash(+price) + ' × ' + b.onHand + ' · ' + cash(+price * b.onHand),
        price == null ? 'Review cost' : '',
      );
    }
    const invoices = await db.$queryRaw<
      {
        supplier: string;
        name: string;
        invoice: string;
        due: string;
        amount: number;
        paid: number;
        credited: number;
        status: string;
      }[]
    >`select f.supplier,s.name,f.invoice,f.due::text,f.amount,f.paid,f.credited,e.status from store_finance f join suppliers s on s.id=f.supplier left join expenses e on e.id=f.expense where f.property_id=${p} order by f.due`;
    for (const i of invoices)
      row(
        'Payables',
        '',
        '',
        i.name +
          ' · ' +
          i.invoice +
          ' · ' +
          (i.status || 'Matched') +
          ' · Due ' +
          i.due +
          ' · Paid ' +
          cash(i.paid) +
          ' · Credits ' +
          cash(i.credited) +
          ' · Outstanding ' +
          cash(i.amount - i.paid - i.credited) +
          ' · ' +
          ageing(i.due, c.today, i.amount - i.paid - i.credited),
        i.amount > i.paid + i.credited && i.due < c.today ? 'Overdue' : '',
        i.due,
      );
    for (const supplier of new Set(invoices.map((i) => i.supplier))) {
      const lines = invoices.filter((i) => i.supplier === supplier);
      const name = lines[0].name;
      const sum = (key: 'amount' | 'paid' | 'credited') => lines.reduce((n, l) => n + l[key], 0);
      row(
        'Supplier statements',
        '',
        '',
        name +
          ' · ' +
          lines.length +
          ' invoices · Billed ' +
          cash(sum('amount')) +
          ' · Paid ' +
          cash(sum('paid')) +
          ' · Credits ' +
          cash(sum('credited')) +
          ' · Due ' +
          cash(sum('amount') - sum('paid') - sum('credited')),
      );
    }
    for (const supplier of c.options.supplier || []) {
      const orders = documents.filter(
        (d) =>
          d.kind === 'Order' &&
          d.data.supplier === supplier.id &&
          !['Cancelled', 'Rejected', 'Requested'].includes(d.state),
      );
      if (!orders.length) continue;
      const lines = orders.flatMap(lineList);
      row(
        'Supplier performance',
        '',
        '',
        supplier.name +
          ' · ' +
          orders.length +
          ' orders · ' +
          lines.filter((l) => l.received === l.qty).length +
          ' of ' +
          lines.length +
          ' lines delivered · ' +
          orders.filter((o) => o.data.shortClose).length +
          ' short closed',
      );
    }
    const quotes = new Map<string, number>();
    for (const d of documents.filter((d) => d.kind === 'Offer' && d.data.due >= c.today)) {
      for (const l of lineList(d))
        quotes.set(l.item, Math.min(quotes.get(l.item) ?? Infinity, l.cost!));
    }
    for (const d of documents.filter((d) => d.kind === 'Offer' && d.data.due >= c.today)) {
      for (const l of lineList(d)) {
        const prev = itemMap.get(l.item)?.costPriceMinor;
        row(
          'Quotes',
          l.item,
          '',
          (c.options.supplier.find((s) => s.id === d.data.supplier)?.name || 'Supplier') +
            ' · ' +
            cash(l.cost!) +
            ' · Valid until ' +
            d.data.due +
            (quotes.get(l.item) === l.cost ? ' · Lowest quote' : ''),
          prev != null && prev < l.cost! ? 'Above catalogue cost by ' + cash(l.cost! - prev) : '',
          d.data.due,
        );
      }
    }
    const staff = await db.$queryRaw<
      { name: string; location: string; duty: string; ceiling: number }[]
    >`select u.name,location,duty,ceiling from store_delegations a join users u on u.id=a.staff where property_id=${p}`;
    for (const a of staff)
      row('Access', '', a.location, a.name + ' · ' + a.duty + ' · PO ceiling ' + cash(a.ceiling));
    const [digest] = await db.$queryRaw<
      {
        frequency: string;
        last_report: {
          pending: number;
          overdue: number;
          time: string;
          sales?: number;
          invoices?: number;
          stock?: number;
          loss?: number;
        } | null;
      }[]
    >`select frequency,last_report from store_subscriptions where property_id=${p} and staff=${user.id}`;
    if (digest?.last_report)
      row(
        'Digest',
        '',
        '',
        digest.frequency +
          ' · ' +
          digest.last_report.pending +
          ' open · ' +
          digest.last_report.overdue +
          ' overdue' +
          (digest.last_report.sales == null
            ? ''
            : ' · Last full day · Completed order total ' +
              cash(+digest.last_report.sales) +
              ' · Updated invoices ' +
              cash(Number(digest.last_report.invoices)) +
              ' · Stock units ' +
              digest.last_report.stock +
              ' · Waste units ' +
              digest.last_report.loss),
        '',
        digest.last_report.time,
      );
  }
  if (costing)
    row('Briefing', '', '', 'Near expiry or on hold · Known stock value ' + cash(riskValue));
  const redistributions: Values[] = [];
  for (const target of stockFlows.filter((r) => r.gap > 0)) {
    let remaining = target.gap;
    for (const source of stockFlows
      .filter((s) => s.product === target.product && s.where !== target.where && s.surplus > 0)
      .sort((a, b) => b.surplus - a.surplus)) {
      const amount = Math.min(remaining, source.surplus);
      if (!amount) break;
      row(
        'Transfer first',
        target.product,
        target.where,
        'Request ' + amount + ' units from ' + location(source.where) + ' before buying',
      );
      if (c.admin)
        redistributions.push({
          source: source.where,
          destination: target.where,
          item: source.product,
          qty: String(amount),
          note: 'Redistribute available surplus before purchasing',
        });
      source.surplus -= amount;
      remaining -= amount;
    }
    if (remaining && costing) {
      const offer = priceWatch.get(target.product + '|' + target.where);
      const pack =
        c.rules.find((i) => i.location === target.where && i.item === target.product)?.pack || 1;
      const qty = Math.ceil(remaining / pack) * pack;
      if (offer && c.forms.includes('Order')) {
        let draft = proposals.find(
          (r) =>
            r.supplier === offer.supplier &&
            r.source === target.where &&
            r.lines.split('\n').length < 100,
        );
        if (!draft) {
          draft = {
            supplier: offer.supplier,
            name: offer.name,
            source: target.where,
            lines: '',
            cost: 0,
          };
          proposals.push(draft);
        }
        draft.lines +=
          (draft.lines ? '\n' : '') +
          [itemMap.get(target.product)!.sku, qty, (offer.cost / 100).toFixed(2)].join(',');
        draft.cost += offer.cost * qty;
      }
      row(
        'Purchase planner',
        target.product,
        target.where,
        qty +
          ' units · ' +
          (offer ? offer.name + ' · ' + cash(offer.cost * qty) : 'Check current quotations'),
        offer ? '' : 'No active contract',
      );
    }
  }
  if (costing) {
    const ranked = stockFlows
      .filter((r) => r.value != null && r.value > 0)
      .sort((a, b) => b.value! - a.value!);
    const total = ranked.reduce((sum, r) => sum + r.value!, 0);
    let before = 0;
    for (const rank of ranked) {
      row(
        'ABC analysis',
        rank.product,
        rank.where,
        (before < total * 0.8 ? 'A' : before < total * 0.95 ? 'B' : 'C') +
          ' · ' +
          cash(rank.value!) +
          ' estimated 30-day usage · ' +
          ((100 * rank.value!) / total).toFixed(1) +
          '% of costed demand',
      );
      before += rank.value!;
    }
  }
  const incomplete = rows.filter((r) => r.section === 'Product readiness' && r.alert).length;
  brief('Active products with readiness gaps', incomplete);

  brief('Low stock lines', rows.filter((r) => r.section === 'Stock' && r.alert).length);
  brief(
    'Discrepancies needing review',
    rows.filter((r) => r.section === 'Loss analysis' && r.alert).length,
  );
  for (const b of balances) {
    const shortages = moves.filter(
      (m) => m.balance === b.id && m.qty < 0 && ['adjustment', 'count', 'waste'].includes(m.kind),
    );
    if (shortages.length >= 2)
      row(
        'Exceptions',
        b.menuItemId,
        b.locationKey,
        shortages.length +
          ' downward counts, losses or adjustments within movement history · ' +
          shortages.reduce((n, m) => n - m.qty, 0) +
          ' units',
        'Review evidence',
      );
  }
  await reports23(db, p, c, row, cash, documents, range);
  await insights24(db, p, c, row, cash);
  await reports25(db, p, c, row, cash);

  const activation: {
    id: string;
    name: string;
    total: number;
    ready: number;
    gaps: string[];
    shared: number;
  }[] = [];
  // Use the same supplying outlet and physical count plan as opening certification.
  const supply =
    costing && c.property && (await db.property.count({ where: { id: p, status: 'active' } }))
      ? await inventoryPlan(db, p)
      : null;
  const planned = supply?.routes.some((r) => r.required) ? supply : null;
  if (costing) {
    const policy = await db.$queryRaw<
      { item: string; category: string }[]
    >`select item,category from store_policy27 where property_id=${p}`;
    const categories = new Map(policy.map((i) => [i.item, i.category]));
    const profiles = await db.$queryRaw<
      {
        item: string;
        payload: { consume?: boolean; ingredients?: { item: string; quantity: number }[] };
      }[]
    >`select i.id item,x.payload from menu_items i cross join lateral store_recipe_for25(${p},i.id) x where i."propertyId"=${p}`;
    const profileById = new Map(profiles.map((o) => [o.item, o.payload]));
    const usage = await db.$queryRaw<
      {
        id: string;
        incoming: number;
        issues: number;
        losses: number;
        sold: number;
        net: number;
        recent: number;
        prior: number;
        largest: number;
        usable: number;
      }[]
    >`
    select b.id,coalesce(sum(m.quantity) filter(where m.quantity>0 and m."createdAt">=t.start),0)::int incoming,
    -coalesce(sum(m.quantity) filter(where m.quantity<0 and m.kind not in ('fulfill','waste') and m."createdAt">=t.start),0)::int issues,
    -coalesce(sum(m.quantity) filter(where m.kind='waste' and m."createdAt">=t.start),0)::int losses,
    -coalesce(sum(m.quantity) filter(where m.kind='fulfill' and m."createdAt">=t.start),0)::int sold,
    coalesce(sum(m.quantity) filter(where m."createdAt">=t.start),0)::int net,
    -coalesce(sum(m.quantity) filter(where m.kind in ('fulfill','production_use') and m."createdAt">=t.start-interval '7 days' and m."createdAt"<t.start),0)::int recent,
    -coalesce(sum(m.quantity) filter(where m.kind in ('fulfill','production_use') and m."createdAt"<t.start-interval '7 days'),0)::int prior,
    coalesce(max(-m.quantity) filter(where m.quantity<0 and m."createdAt">=t.start),0)::int largest,
    case when exists(select from store_holds where balance=b.id) or exists(select from store_sessions where property_id=${p} and location=b."locationKey" and closed_at is null and frozen_until>now()) then 0 else greatest(0,b."onHand"-b.reserved-coalesce((select sum(l.remaining) from sku_lots l where l.balance_id=b.id and l.remaining>0 and (l.expires<${c.today}::date or exists(select from store_isolated x where x.batch=l.id))),0))::int end usable
    from stock_balances b cross join (select ${c.today}::date::timestamp at time zone ${c.property.timeZone} as start) t
    left join stock_movements m on m."balanceId"=b.id and m."propertyId"=b."propertyId" and m."createdAt">=t.start-interval '28 days'
    where b."propertyId"=${p} group by b.id`;
    const outlook = usage.flatMap((u) => {
      const b = byId.get(u.id);
      if (!b || !itemMap.has(b.menuItemId)) return [];
      const item = b.menuItemId,
        loc = b.locationKey,
        r = c.rules.find((r) => r.item === item && r.location === loc);
      const daily = Math.max(0, ((2 * u.recent) / 7 + u.prior / 21) / 3),
        days = r?.days ?? 7,
        pack = r?.pack || 1;
      const target = Math.max(r?.target ?? 0, Math.ceil(daily * days) + (r?.minimum ?? 0));
      const flag = u.largest > Math.max(4, daily * 3) ? 'Review large issue of ' + u.largest : '';
      row(
        'Store day',
        item,
        loc,
        'Opening ' +
          (b.onHand - u.net) +
          ' · In ' +
          u.incoming +
          ' · Issues ' +
          u.issues +
          ' · Sales ' +
          u.sold +
          ' · Loss ' +
          u.losses +
          ' · Closing ' +
          b.onHand +
          ' · Reserved ' +
          b.reserved +
          ' · Usable ' +
          u.usable,
        flag,
        c.today,
      );
      if (flag)
        for (const m of moves
          .filter(
            (m) =>
              m.balance === u.id &&
              m.qty === -u.largest &&
              m.at.toLocaleDateString('sv-SE', { timeZone: c.property.timeZone }) === c.today,
          )
          .slice(0, 5))
          row(
            'Movement review',
            item,
            loc,
            m.kind + ' · ' + m.qty + ' · ' + (m.actor || 'System') + ' · ' + m.reason,
            flag,
            m.at.toISOString(),
          );
      const lotsHere = lots
        .filter((l) => l.balance_id === u.id && l.expires && l.expires >= c.today)
        .sort((a, b) => a.expires.localeCompare(b.expires));
      let cumulative = 0;
      for (const l of lotsHere) {
        cumulative += l.remaining;
        const daysLeft = (Date.parse(l.expires) - Date.parse(c.today)) / 86400000 + 1;
        const risk = Math.min(l.remaining, cumulative - Math.floor(daysLeft * daily));
        if (daysLeft <= 30 && risk > 0)
          row(
            'Expiry action',
            item,
            loc,
            l.lot +
              ' · ' +
              risk +
              ' units at risk · Check holds and use earliest released lot first',
            'Review transfer or supplier return',
            l.expires,
          );
      }
      return [
        {
          ...u,
          item,
          loc,
          pack,
          target,
          daily,
          surplus: Math.max(0, u.usable - target),
          short: Math.max(0, target - u.usable),
          days,
        },
      ];
    });
    for (const o of outlook) {
      const { item, loc, daily, short, pack } = o;
      let remaining = short;
      for (const donor of outlook
        .filter((d) => d.item === item && d.loc !== loc && d.surplus > 0)
        .sort((a, b) => b.surplus - a.surplus)) {
        if (!remaining) break;
        const qty = Math.min(donor.surplus, remaining);
        row(
          'Stock planning',
          item,
          loc,
          'Request ' + qty + ' from ' + location(donor.loc) + ' after checking open transfers',
          'Redistribute',
        );
        remaining -= qty;
        donor.surplus -= qty;
      }
      const buy = Math.ceil(remaining / pack) * pack;
      row(
        'Stock planning',
        item,
        loc,
        'Usable ' +
          o.usable +
          ' · Next 7 days ' +
          Math.ceil(7 * daily) +
          ' · ' +
          o.days +
          ' day target ' +
          o.target +
          ' · Purchase suggestion ' +
          buy,
        buy ? 'Check open orders' : !daily && o.usable ? 'No use in 28 full days' : '',
      );
    }
    const days28 = await db.$queryRaw<
      { loc: string; sales: string; count: number; week: string; prior: string }[]
    >`
    select o."outletId" loc,coalesce(sum(o."totalMinor") filter(where day=0),0)::text sales,count(*) filter(where day=0)::int count,
    coalesce(sum(o."totalMinor") filter(where day between 1 and 7),0)::text week,coalesce(sum(o."totalMinor") filter(where day between 8 and 28),0)::text prior
    from orders o cross join lateral (select ${c.today}::date-(o."placedAt" at time zone ${c.property.timeZone})::date as day) t
    where o."propertyId"=${p} and o."placedAt">now()-interval '30 days' and o.currency=${c.property.baseCurrency} and o.status in ('completed','delivered') and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' group by o."outletId"`;
    const depts = await db.$queryRaw<
      { location: string; debit: string; credit: string; amount: string; missing: number }[]
    >`select location,debit,credit,sum(amount)::text amount,count(*) filter(where amount is null)::int missing from store_effective24 where property_id=${p} and created>=${c.today}::date::timestamp at time zone ${c.property.timeZone} group by location,debit,credit`;
    for (const entry of depts)
      row(
        'Department journal',
        '',
        entry.location,
        entry.debit + ' → ' + entry.credit + ' · ' + cash(Number(entry.amount)),
        entry.missing ? 'Pending valuation' : '',
        c.today,
      );
    for (const place of c.options.source) {
      const day = days28.find((r) => r.loc === place.id),
        here = outlook.filter((o) => o.loc === place.id);
      if (!day && !here.length) continue;
      const forecast = day ? Math.round((2 * Number(day.week) + Number(day.prior) / 3) / 3) : 0;
      row(
        'Management brief',
        '',
        place.id,
        'Completed orders ' +
          (day?.count || 0) +
          ' · Gross ' +
          cash(Number(day?.sales || 0)) +
          ' · 7-day forecast ' +
          cash(forecast) +
          ' · Units in ' +
          here.reduce((n, x) => n + x.incoming, 0) +
          ' · Loss units ' +
          here.reduce((n, x) => n + x.losses, 0) +
          ' · Below target ' +
          here.filter((x) => x.short).length,
        '',
        c.today,
      );
    }
    const names28 = new Map<string, number>();
    for (const i of live) {
      const name = ((i.baseNameI18n as Values).en || '').trim().toLowerCase().replace(/\s+/g, ' ');
      names28.set(name, (names28.get(name) || 0) + 1);
    }
    for (const i of live) {
      const name = ((i.baseNameI18n as Values).en || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const problems = [
        !name ? 'Missing name' : (names28.get(name) || 0) > 1 ? 'Possible duplicate name' : '',
        !i.stockUnit.trim() ? 'Missing stock unit' : '',
        (i.costPriceMinor ?? 0) <= 0 ? 'Missing cost' : '',
        i.outletMenuItems.some((m) => m.isAvailable && m.priceMinor <= 0)
          ? 'Check selling price'
          : '',
        categories.get(i.id) === 'Prepared meal' && !profileById.get(i.id)?.ingredients?.length
          ? 'Missing recipe'
          : '',
      ].filter(Boolean);
      if (problems.length)
        row('Catalogue checks', i.id, '', problems.join(' · '), 'Review product');
    }
    const vendors28 = await db.$queryRaw<
      { name: string; requests: number; answers: number; hours: string }[]
    >`select s.name,count(*)::int requests,count(a.answered)::int answers,round(avg(extract(epoch from (a.answered-d.created))/3600),1)::text hours from store_portal25 a join suppliers s on s.id=a.supplier join store_documents d on d.id=a.document where a.property_id=${p} and (a.answered is not null or a.expires<now()) group by s.id,s.name`;
    for (const v of vendors28)
      row(
        'Supplier response',
        '',
        '',
        v.name +
          ' · ' +
          v.answers +
          ' of ' +
          v.requests +
          ' answered · Response score ' +
          Math.round((100 * v.answers) / v.requests) +
          '% · Mean hours from request ' +
          (v.hours ?? '—'),
        v.answers < v.requests ? 'Review missed replies' : '',
      );

    const openings = new Set(balances.map((b) => b.menuItemId + '/' + b.locationKey));
    const rules = new Set(c.rules.map((b) => b.item + '/' + b.location));
    for (const outlet of await db.outlet.findMany({
      where: { propertyId: p, status: 'active' },
      orderBy: { id: 'asc' },
    })) {
      const stat = {
        id: outlet.id,
        name: location(outlet.id),
        total: 0,
        ready: 0,
        shared: 0,
        gaps: [] as string[],
      };
      if (planned) {
        const demand = new Map<string, Set<string>>();
        for (const route of planned.routes.filter((r) => r.required && r.target === outlet.id)) {
          for (const line of route.lines) {
            const reasons = demand.get(line.id) ?? new Set<string>();
            for (const message of [...route.issues, ...line.issues]) reasons.add(message);
            demand.set(line.id, reasons);
          }
        }
        if (!demand.size) continue;
        for (const [id, issues] of demand) {
          const i = itemMap.get(id);
          if (!i) continue;
          const category = categories.get(id);
          if (category === 'Non-stock' && !issues.size) continue;
          stat.total++;
          if (
            ['Retail', 'Beverage', 'Returnable', 'Minibar'].includes(category || '') &&
            !coded.has(id)
          )
            issues.add('barcode');
          if (
            planned.requirements.some(
              (r) => r.site === outlet.id && r.items.includes(id) && r.locations.includes('shared'),
            )
          )
            stat.shared++;
          if (issues.size) stat.gaps.push(i.sku + ' · ' + Array.from(issues).join(', '));
          else stat.ready++;
        }
      } else
        for (const i of live) {
          const binding = i.outletMenuItems.find((m) => m.outletId === outlet.id && m.isAvailable);
          if (!binding) continue;
          const category = categories.get(i.id),
            profile = profileById.get(i.id);
          if (category === 'Non-stock' && !i.stockTracked && !profile?.consume) continue;
          stat.total++;
          const issues = new Set<string>();
          if (!category) issues.add('classification');
          if (category === 'Non-stock') issues.add('tracking still active');
          if (category === 'Prepared meal' && !profile?.ingredients?.length) issues.add('recipe');
          if (
            ['Retail', 'Beverage', 'Returnable', 'Minibar'].includes(category || '') &&
            !coded.has(i.id)
          )
            issues.add('barcode');
          const parts = profile?.consume
            ? profile.ingredients || []
            : [{ item: i.id, quantity: 1 }];
          if (!parts.length) issues.add('recipe');
          let usesShared = false;
          for (const part of parts) {
            const raw = itemMap.get(part.item);
            const stock = raw?.outletMenuItems.find((m) => m.outletId === outlet.id);
            const source =
              binding.supplyLocation ??
              stock?.supplyLocation ??
              (stock?.stockMode === 'outlet' ? outlet.id : 'shared');
            if (source === 'shared') usesShared = true;
            if (!raw?.stockTracked) issues.add('tracking');
            if ((raw?.costPriceMinor ?? 0) <= 0) issues.add('cost');
            if (!openings.has(part.item + '/' + source)) issues.add('balance');
            if (!rules.has(part.item + '/' + source)) issues.add('reorder rule');
          }
          if (usesShared) stat.shared++;
          if (issues.size) stat.gaps.push(i.sku + ' · ' + Array.from(issues).join(', '));
          else stat.ready++;
        }
      row(
        'Outlet readiness',
        '',
        outlet.id,
        stat.ready + ' / ' + stat.total + ' ready · ' + stat.shared + ' drawing shared stock',
        stat.gaps.length ? 'Review ' + stat.gaps.length + ' products' : '',
      );
      if (stat.gaps.length)
        row('Activation gaps', '', outlet.id, stat.gaps.join('\n'), 'Review before rollout');
      activation.push(stat);
    }
    const periods = await db.$queryRaw<
      { name: string; location: string; total: number; used: string; committed: string }[]
    >`select b.name, coalesce(b."outletId",'shared') location,b."amountMinor" total,
    coalesce((select sum(e."amountMinor") from expenses e where e."propertyId"=b."propertyId" and e.currency=b.currency and e.status not in ('rejected','cancelled') and (b."outletId" is null or e."outletId"=b."outletId") and (b."categoryId" is null or b."categoryId"=e."categoryId") and e."incurredOn" between b."periodStart" and b."periodEnd"),0)::text used,
    coalesce((select sum(case when kind='Order' then (data->>'amount')::numeric-coalesce((data->>'posted')::numeric,0) else (data->>'qty')::numeric*(data->>'cost')::numeric*100 end) from store_documents where property_id=${p} and kind in ('Purchase','Order') and data->>'budget'=b.id and state in ('Ordered','Part received','Received','Matched')),0)::text committed
    from budgets b where b."propertyId"=${p} and b.currency=${c.property.baseCurrency} and ${c.today}::date between b."periodStart" and b."periodEnd"`;
    for (const budget of periods) {
      const left = budget.total - Number(budget.used) - Number(budget.committed);
      row(
        'Budget position',
        '',
        budget.location,
        budget.name +
          ' · Budget ' +
          cash(budget.total) +
          ' · Expenses incl. drafts ' +
          cash(+budget.used) +
          ' · Committed ' +
          cash(+budget.committed) +
          ' · Remaining ' +
          cash(left),
        left < 0 ? 'Over budget' : left <= budget.total * 0.1 ? 'At least 90% committed' : '',
      );
    }
    const standards = await db.$queryRaw<
      { item: string; source: string; data: Values }[]
    >`select distinct on(item,source) item,source,data from store_documents where property_id=${p} and kind='ServingPlan' and state='Closed' order by item,source,updated desc`;
    for (const h of standards) {
      const cost = itemMap.get(h.item)?.costPriceMinor;
      row(
        'Bottle targets',
        h.item,
        h.source,
        h.data.standard +
          (cost != null
            ? ' · Unit pour cost ' +
              cash(cost * +h.data.measure) +
              ' · Target selling price ' +
              cash(Math.ceil((cost * +h.data.measure * 100) / +h.data.percent))
            : ' · Cost per ml needed'),
      );
    }
    const uses = await db.$queryRaw<
      { source: string; item: string; kind: string; ref: string; data: Values; day: string }[]
    >`select source,item,kind,'ST-'||number ref,data,(updated at time zone ${c.property.timeZone})::date::text as day from store_documents where property_id=${p} and state='Closed' and kind in ('Loss','PurposeIssue','Issue','Urgent','GuestCharge','Refill','RoomIssue','RoomReturn','RoomDamage','VoidMinibar') and updated>now()-interval '90 days' order by updated desc limit 2000`;
    for (const h of uses) {
      row(
        h.kind === 'Loss'
          ? 'Loss register'
          : h.kind === 'Urgent'
            ? 'Emergency releases'
            : h.data.room || h.kind === 'GuestCharge'
              ? 'Room consumption'
              : 'Department issues',
        h.item,
        h.source,
        [
          h.ref,
          h.data.purpose || h.data.loss || h.kind,
          h.data.qty,
          h.data.room,
          h.data.tag,
          h.data.originalStock,
          h.data.centre,
          h.data.costImpact,
          h.data.receipt,

          h.data.note || h.data.reason,
        ]
          .filter(Boolean)
          .join(' · '),
        '',
        h.day,
      );
    }
    const costs = await db.$queryRaw<
      { item: string; unit_cost: number; previous: number; location: string }[]
    >`select * from (select b."menuItemId" item,b."locationKey" location,l.unit_cost,lead(l.unit_cost) over w previous,row_number() over w pos from sku_lots l join stock_balances b on b.id=l.balance_id where l.property_id=${p} window w as(partition by l.balance_id order by l.created desc,l.id desc)) c where pos=1 and unit_cost>previous`;
    for (const q of costs)
      row(
        'Price watch',
        q.item,
        q.location,
        cash(q.previous) + ' → ' + cash(q.unit_cost),
        'Higher batch cost',
      );
  }
  for (const d of documents)
    if (d.kind === 'Loan' && !terminal.includes(d.state))
      row(
        'Stock loans',
        d.item || '',
        d.source || '',
        d.ref +
          ' → ' +
          location(d.destination) +
          ' · ' +
          (d.data.remaining || d.data.qty) +
          ' units · ' +
          d.state,
        d.data.due < c.today ? 'Return overdue' : '',
        d.data.due,
      );
  for (const d of records)
    if (d.late)
      rows.push({
        section: 'Escalated actions',
        location: d.location,
        product: d.product,
        detail: d.ref + ' · ' + d.state + ' · ' + (d.seen ? 'Seen' : 'Unseen'),
        alert: 'Follow up',
        date: d.date.slice(0, 10),
      });
  for (const b of balances) {
    if (!itemMap.has(b.menuItemId)) continue;
    const usage = demand.find((t) => t.id === b.id);
    if (usage && usage.units > 0) {
      const days = Math.floor(((b.onHand - b.reserved) * 30) / usage.units);
      if (days <= 7)
        row(
          'Stockout risk',
          b.menuItemId,
          b.locationKey,
          b.onHand - b.reserved + ' available · ' + usage.units + ' consumed in 30 days',
          days + ' days estimated cover',
        );
    }
  }

  const outstanding = await reports26(db, p, c, row, cash);
  const supplierNames = c.admin
    ? (
        await db.supplier.findMany({
          where: { propertyId: p, status: 'active', email: { not: null } },
          select: { name: true },
          orderBy: { name: 'asc' },
        })
      ).map((v) => v.name)
    : [];

  for (const place of c.options.source) {
    const items = planned
      ? c.products.filter((i) =>
          planned.requirements.some((r) => r.id === i.id && r.site === place.id),
        )
      : live.filter((i) =>
          i.outletMenuItems.some(
            (m) =>
              (m.supplyLocation ?? (m.stockMode === 'outlet' ? m.outletId : 'shared')) ===
                place.id &&
              (!c.scope || c.scope.has(m.outletId)),
          ),
        );
    if (!items.length) continue;
    const open = items.filter((i) =>
      balances.some((b) => b.locationKey === place.id && b.menuItemId === i.id),
    ).length;
    const covered = items.filter((i) =>
      c.rules.some((r) => r.location === place.id && r.item === i.id),
    ).length;
    const tracked = items.filter((i) => i.stockTracked).length;
    const missing = items.filter((i) => (i.costPriceMinor ?? 0) <= 0).length;
    const valid =
      (!planned ||
        !planned.routes.some(
          (r) => r.target === place.id && (r.issues.length || r.lines.some((l) => l.issues.length)),
        )) &&
      tracked === items.length &&
      open === items.length &&
      covered === items.length &&
      (!costing || !missing);
    row(
      'Activation checks',
      '',
      place.id,
      items.length +
        ' products routed here · ' +
        tracked +
        ' tracked · ' +
        open +
        ' opened · ' +
        covered +
        ' with reorder rules' +
        (costing ? ' · ' + missing + ' missing cost' : ''),
      valid ? '' : 'Check setup',
    );
  }

  for (const supplier of new Set(proposals.map((r) => r.supplier))) {
    const drafts = proposals.filter((r) => r.supplier === supplier);
    if (drafts.length > 1)
      row(
        'Combined purchasing',
        '',
        '',
        drafts[0].name +
          ' · ' +
          drafts.length +
          ' locations · ' +
          cash(drafts.reduce((n, d) => n + d.cost, 0)) +
          ' · ' +
          drafts
            .map((d) => c.locations.find((x) => x.id === d.source)?.name || d.source)
            .join(', '),
        'Review location budgets',
      );
  }

  return {
    proposals,
    redistributions,
    activation,
    reportStart: range?.start ?? c.today.slice(0, 4) + '-01-01',
    reportEnd: range?.end ?? c.today,
    outstanding,
    supplierNames,
    ...(dashboard
      ? {
          dashboard: {
            blind: false,
            health,
            binProgress,
            planning,
            codes: await db.$queryRaw<
              { item: string; code: string }[]
            >`select item_id item,code from sku_links where property_id=${p} and state='active' and item_id=any(${c.products.filter((i) => i.isActive).map((i) => i.id)}::text[])`,
            movement: await db.$queryRaw<{ day: string; received: number; issued: number }[]>`
        select (m."createdAt" at time zone 'UTC' at time zone ${c.property.timeZone})::date::text as "day",
        count(*) filter(where m.quantity>0)::int received,count(*) filter(where m.quantity<0)::int issued
        from stock_movements m join stock_balances b on b.id=m."balanceId" where m."propertyId"=${p}
        and b.id=any(${balances.filter((b) => !b.locationKey.startsWith('transit:')).map((b) => b.id)}::text[])
        and m.kind not in ('opening','count','adjustment') and m."createdAt">=((${c.today}::date-29)::timestamp at time zone ${c.property.timeZone} at time zone 'UTC') group by 1 order by 1`,
          },
        }
      : {}),
    readiness,
    property: c.property.name,
    staffName: user.name,
    products: c.products.map((i) => ({
      id: i.id,
      ...(dashboard ? { active: i.isActive } : {}),
      tracked: i.stockTracked,
      coded: coded.has(i.id),
      ...(costing ? { costMinor: i.costPriceMinor } : {}),
      ...(c.admin
        ? {
            missingCost: (i.costPriceMinor ?? 0) <= 0,
            opened: balances.filter((b) => b.menuItemId === i.id).map((b) => b.locationKey),
          }
        : {}),
      sku: i.sku,
      name: (i.baseNameI18n as Values).en || i.sku,
      unit: i.stockUnit,
    })),
    today: c.today,
    currency: c.property.baseCurrency,
    valuation: costing ? cash(valuation) : null,
    missing: costing ? missing : 0,
    extraReports: [...new Set(rows.map((r) => r.section))],
    forms: c.forms.map((action) => ({
      action,
      label: commandNames[action] || action,
      fields: formKeys(c, action).map((k) => {
        const input = field26(action, k, field(k, c.options));
        if (action === 'Route25' && k === 'threshold')
          input.label = 'Approval threshold (' + c.property.baseCurrency + ', whole units)';
        if (action === 'Tender' && k === 'vendor') {
          input.label = 'Second supplier';
          input.optional = false;
        }
        if (action === 'CaseFile' && k === 'tag')
          input.label = 'Original document or ticket reference';
        return input;
      }),
    })),
    records,
    rows,
    locations: c.options.source,
    policy: c.policy || {},
    rules: c.rules
      .filter((r) => !c.scope || c.scope.has(r.location))
      .map((r) => ({ item: r.item, source: r.location, pack: r.pack })),
  };
}

// Claim once before provider I/O. Uncertain delivery always requires a human check.
export async function dispatch25(db: PrismaClient, transport?: Pick<ReportMail, 'send'>) {
  const mail = () =>
    transport ??
    new ReportMail(
      db,
      new ReportCrypto(
        new ConfigService({
          privacy: { encryptionKey: process.env.PII_ENCRYPTION_KEY },
          nodeEnv: process.env.NODE_ENV,
        }),
      ),
    );
  for (let n = 0; n < 10; n++) {
    const [j] = await db.$queryRaw<
      { id: string; property_id: string; supplier: string; document: string }[]
    >`update store_portal25 set state='Check delivery' where id=(select id from store_portal25 where state='Queued' and expires>now() order by expires limit 1 for update skip locked) returning *`;
    if (!j) break;
    const p = j.property_id;
    let state = 'Blocked';
    try {
      const channel = await db.reportEmailChannel.findUnique({ where: { propertyId: p } });
      const supplier = await db.supplier.findFirst({
        where: { id: j.supplier, status: 'active', propertyId: p },
      });
      const [d] = await db.$queryRaw<
        { ref: string; data: Values }[]
      >`select 'ST-'||number ref,data from store_documents d where d.property_id=${p} and id=${j.document} and kind in ('Tender','InviteBids') and state='Closed' and exists(select from users u join role_assignments r on r."userId"=u.id where u.id=d.data->>'approver' and u.status='active' and r."propertyId"=d.property_id and r."outletId" is null and r.role in ('group_admin','property_admin'))`;
      if (
        d &&
        channel?.enabled &&
        channel.revision === channel.testedRevision &&
        supplier?.email &&
        (d.data.basket || [d.data.supplier, d.data.vendor].includes(supplier.id)) &&
        JSON.parse(d.data.recipients || '{}')[supplier.id] === supplier.email
      ) {
        const link = supplierLink();
        await db.$executeRaw`update store_portal25 set digest=${link.hash} where id=${j.id}`;
        state = 'Check delivery';
        await mail().send(
          channel,
          supplier.email,
          'Request for quotation ' + d.ref,
          [
            d.data.goods + (d.data.basket ? '' : ' × ' + d.data.qty),
            'Reply by ' + d.data.due,
            'Private single-use response link',
            link.href,
          ].join('\n'),
          '<rfq-' + j.id + '@hotelqr.local>',
        );
        state = 'Sent';
      }
    } catch {
      /* leave uncertain delivery for manual review */
    }
    await db.$executeRaw`update store_portal25 set state=${state},sent=case when ${state}='Sent' then now() end where id=${j.id} and answered is null`;
  }
  const recipients = await db.$queryRaw<
    { p: string; id: string; staff: string; email: string; day: string; name: string }[]
  >`with prefs as (select distinct on(property_id,author) property_id p,author staff,id,data from store_documents where kind='Briefing' and state='Closed' order by property_id,author,created desc,id desc)
 select f.p,f.id,f.staff,u.email,(now() at time zone h."timeZone")::date::text as day,h.name from prefs f join properties h on h.id=f.p join users u on u.id=f.staff and u.status='active' where f.data->>'briefChoice'='Daily' and extract(hour from now() at time zone h."timeZone")>=7 and exists(select from role_assignments r where r."userId"=f.staff and r."propertyId"=f.p and r."outletId" is null and r.role in ('accountant','property_admin','group_admin')) and not exists(select from store_briefs25 where property_id=f.p and staff=f.staff and day=(now() at time zone h."timeZone")::date) limit 20`;
  for (const { p, id, staff, email, day, name } of recipients) {
    if (
      !(await db.$executeRaw`insert into store_briefs25 values(${p},${staff},${day}::date,${id},'Check delivery') on conflict do nothing`)
    )
      continue;
    let status = 'Blocked';
    try {
      const channel = await db.reportEmailChannel.findUnique({ where: { propertyId: p } });
      if (channel?.enabled && channel.revision === channel.testedRevision && email) {
        const [value] = await db.$queryRaw<
          { cases: number; pending: number; low: number }[]
        >`select (select count(*) from store_cases25 where property_id=${p} and closed is null and due<${day}::date)::int cases,(select count(*) from store_documents where property_id=${p} and state='Requested')::int pending,(select count(*) from stock_balances b join store_rules r on r.property_id=b."propertyId" and r.item=b."menuItemId" and r.location=b."locationKey" where r.property_id=${p} and b."onHand"-b.reserved<=r.minimum)::int low`;
        const [summary] = await db.$queryRaw<
          { sales: string; received: string; loss: string; costs: string; currency: string }[]
        >`select h."baseCurrency" currency,
        (select coalesce(sum("totalMinor"),0)::text from orders where "propertyId"=h.id and currency=h."baseCurrency" and status in ('delivered','completed') and not "isSynthetic" and "paymentMethod"<>'owner_internal' and ("placedAt" at time zone h."timeZone")::date=${day}::date-1) sales,
        (select coalesce(sum(quantity),0)::text from stock_movements where "propertyId"=h.id and quantity>0 and ("createdAt" at time zone h."timeZone")::date=${day}::date-1) received,
        (select (-coalesce(sum(quantity),0))::text from stock_movements where "propertyId"=h.id and kind='waste' and ("createdAt" at time zone h."timeZone")::date=${day}::date-1) loss,
        (select coalesce(sum(amount),0)::text from store_effective24 where property_id=h.id and credit='Trade payables' and (created at time zone h."timeZone")::date=${day}::date-1) costs
        from properties h where h.id=${p}`;
        status = 'Check delivery';
        await mail().send(
          channel,
          email,
          'Inventory briefing · ' + day,
          [
            name,
            day,
            'Previous day · Gross completed orders ' +
              summary.currency +
              ' ' +
              (Number(summary.sales) / 100).toFixed(2),
            'Supplier credits to payables ' +
              summary.currency +
              ' ' +
              (Number(summary.costs) / 100).toFixed(2),
            'Positive stock movements ' +
              summary.received +
              ' units · Waste ' +
              summary.loss +
              ' units',
            value.cases + ' overdue investigations or counts',
            value.pending + ' requests for review',
            value.low + ' items at or below minimum',
            'Open the shift desk to review.',
          ].join('\n'),
          '<brief-' + id + '-' + day + '@hotelqr.local>',
        );
        status = 'Sent';
      }
    } catch {
      /* do not resend uncertain deliveries */
    }
    await db.$executeRaw`update store_briefs25 set state=${status} where property_id=${p} and staff=${staff} and day=${day}::date`;
  }
}

export async function sendPurchaseOrders(db: PrismaClient, transport?: Pick<ReportMail, 'send'>) {
  for (let i = 0; i < 5; i++) {
    const [job] = await db.$queryRaw<
      { id: string; property_id: string; number: string; state: string; data: Values }[]
    >`
    update store_documents set data=jsonb_set(data,'{deliveryStatus}','"Check delivery"'),revision=revision+1,updated=now()
    where id=(select id from store_documents where kind='Order' and data->>'deliveryStatus'='Queued' order by updated limit 1 for update skip locked)
    returning id,property_id,number::text,state,data`;
    if (!job) return;
    const p = job.property_id,
      v = job.data;
    let status = 'Blocked · check supplier, order or email settings';
    try {
      const [sender, supplier, channel, hotel] = await Promise.all([
        db.user.findFirst({
          where: {
            id: v.mailActor,
            status: 'active',
            roleAssignments: {
              some: {
                propertyId: p,
                outletId: null,
                role: { in: ['property_admin', 'group_admin'] },
              },
            },
          },
        }),
        db.supplier.findFirst({ where: { propertyId: p, id: v.supplier, status: 'active' } }),
        db.reportEmailChannel.findUnique({ where: { propertyId: p } }),
        db.property.findUnique({ where: { id: p }, select: { name: true, baseCurrency: true } }),
      ]);
      if (
        sender &&
        supplier?.email &&
        supplier.email === v.mailTarget &&
        channel?.enabled &&
        channel.revision === channel.testedRevision &&
        hotel &&
        job.state === 'Ordered' &&
        !v.expectedDate
      ) {
        const mail =
          transport ??
          new ReportMail(
            db,
            new ReportCrypto(
              new ConfigService({
                privacy: { encryptionKey: process.env.PII_ENCRYPTION_KEY },
                nodeEnv: process.env.NODE_ENV,
              }),
            ),
          );
        let response = '';
        if (process.env.STAFF_PUBLIC_ORIGIN) {
          const link = supplierLink();
          await db.$executeRaw`insert into store_portal25(id,property_id,document,supplier,channel,state,expires,digest,sent) values(${randomUUID()},${p},${job.id},${supplier.id},'order','Check delivery',now()+interval '7 days',${link.hash},now())`;
          response = 'Confirm delivery within seven days · ' + link.href;
        }
        const title = 'Purchase order ST-' + job.number;
        status = 'Check delivery';
        await mail.send(
          channel,
          supplier.email,
          title,
          [
            hotel.name,
            title,
            supplier.name,
            '',
            v.lines,
            'Total ' + hotel.baseCurrency + ' ' + v.total,
            'Please confirm the order reference and expected delivery date.',
            response,
          ].join('\n'),
          '<hotelqr-po-' + job.id + '@hotelqr.local>',
        );
        status = 'Accepted by email provider';
        if (response)
          await db.$executeRaw`update store_portal25 set state='Sent' where document=${job.id} and answered is null`;
      }
    } catch {
      /* leave an explicit non-retry status if the provider outcome is unknown */
    }
    await db.$executeRaw`update store_documents set data=data||${JSON.stringify({ deliveryStatus: status, deliveryAt: new Date().toISOString() })}::jsonb,revision=revision+1,updated=now() where property_id=${p} and id=${job.id}`;
  }
}

export async function runDigests(db: PrismaClient) {
  await db.$executeRaw`update store_subscriptions s set next_run=now()+case when frequency='Weekly' then interval '7 days' else interval '1 day' end,last_report=(select jsonb_build_object('time',now(),
      'pending',(select count(*) from store_documents where property_id=h.id and state not in ('Closed','Cancelled','Rejected')),
      'overdue',(select count(*) from store_documents where property_id=h.id and state not in ('Closed','Cancelled','Rejected') and data->>'due'<t.today::text),
      'sales',(select coalesce(sum("totalMinor"),0) from orders where "propertyId"=h.id and status in ('completed','delivered') and not "isSynthetic" and currency=h."baseCurrency" and "paymentMethod"<>'owner_internal' and ("placedAt" at time zone h."timeZone")::date=t.today-1),
      'invoices',(select coalesce(sum(f.amount),0) from store_finance f join store_documents d on d.id=f.document where f.property_id=h.id and (d.updated at time zone h."timeZone")::date=t.today-1),
      'stock',(select coalesce(sum("onHand"),0) from stock_balances where "propertyId"=h.id),
      'loss',(select -coalesce(sum(quantity),0) from stock_movements where "propertyId"=h.id and kind='waste' and ("createdAt" at time zone h."timeZone")::date=t.today-1))
      from properties h cross join lateral (select (now() at time zone h."timeZone")::date today) t where h.id=s.property_id) where frequency in ('Daily','Weekly') and next_run<=now()`;
  await alertDevices(db);
  await runStorePlans(db);
  await sendPurchaseOrders(db);
  await dispatchStocktakeMail(db);
  await dispatch25(db);
}
// Read directly from the action log so older documents remain available for audit.
export async function inventoryArchive(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  cursor: string,
  search = '',
) {
  if (
    user.lockedStation ||
    !user.roles.some(
      (r) =>
        r.propertyId === p && !r.outletId && ['property_admin', 'group_admin'].includes(r.role),
    )
  )
    throw new ForbiddenException();
  check(typeof search === 'string' && search.length <= 120, 'Use a shorter search');
  const after = cursor === 'first' ? '' : z.string().uuid().parse(cursor);
  const rows = await db.$queryRaw<
    { request: string; image: string | null }[]
  >`select a.request, a.created, 'ST-'||d.number as ref, d.kind, d.state as current_state, a.actor, u.name, a.payload - 'evidence' as command, e.image
    from store_actions a join store_documents d on d.id=a.document and d.property_id=a.property_id
    join users u on u.id=a.actor left join store_evidence e on e.document=a.document and e.request=a.request
    where a.property_id=${p} and a.request>${after}
    and (${search}='' or strpos(lower(concat_ws(' ','ST-'||d.number,d.kind,d.state,d.data::text,u.name,a.payload->>'action',a.payload->>'values')),lower(${search}))>0)
    order by a.request limit 21`;
  return {
    property: p,
    rows: rows.slice(0, 20),
    next: rows.length > 20 ? rows[19]!.request : null,
  };
}
export async function evidencePhoto(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
  request: string,
) {
  const c = await context(db, p, user, grant);
  const [e] = await db.$queryRaw<
    { document: string; image: string }[]
  >`select document,image from store_evidence where request=${request} union all select document,response->>'image' from store_portal25 where property_id=${p} and id=${request} and response ? 'image' and ${c.admin || c.accounts}`;
  if (!e || !c.list.some((d) => d.id === e.document && visible(c, d)))
    throw new NotFoundException();
  return { image: e.image };
}

// Push is a wake-up signal only. Resolve current access again on every sync.
async function alertDevices(db: PrismaClient) {
  const send = firebase();
  if (!send) return;
  await db.$executeRaw`delete from store_devices d where checked<now()-interval '31 days' or not exists(select from staff_refresh_sessions s where s."userId"=d.staff and s."familyId"=d.family and s."revokedAt" is null and s."expiresAt">now())`;
  const devices = await db.$queryRaw<
    { token: string; staff: string; property_id: string; checked: Date; until: Date }[]
  >`select d.*,now() until from store_devices d join users u on u.id=d.staff and u.status='active'
 where exists(select from staff_refresh_sessions s where s."userId"=d.staff and s."familyId"=d.family and s."revokedAt" is null and s."expiresAt">now() and (s."idleUntil" is null or s."idleUntil">now()))
 and (d.checked<now()-interval '15 minutes' or current_date>d.checked::date or exists(select from stock_movements m where m."propertyId"=d.property_id and m."createdAt">d.checked) or exists(select from store_documents r where r.property_id=d.property_id and r.updated>d.checked and r.state not in ('Closed','Cancelled','Rejected'))
 or exists(select from store_subscriptions h where h.property_id=d.property_id and h.staff=d.staff and (h.last_report->>'time')::timestamptz>d.checked))
 order by checked limit 30`;
  for (const device of devices) {
    const { token, staff, property_id: p, checked, until } = device;
    const roles = await db.roleAssignment.findMany({ where: { userId: staff, propertyId: p } });
    const [setting] = await db.$queryRaw<
      { inventory: boolean; digest: boolean }[]
    >`select exists(select from sku_options where property_id=${p} and settings->'grants'->>${staff}::text='inventory') inventory,exists(select from store_subscriptions where property_id=${p} and staff=${staff} and (last_report->>'time')::timestamptz>${checked}) digest`;
    if (
      !roles.some(
        (r) =>
          setting.inventory ||
          r.role === 'stock_keeper' ||
          (!r.outletId && ['accountant', 'property_admin', 'group_admin'].includes(r.role)),
      )
    ) {
      await db.$executeRaw`delete from store_devices where token=${token} and staff=${staff}`;
      continue;
    }
    const c = await context(
      db,
      p,
      {
        id: staff,
        name: '',
        email: '',
        propertyId: p,
        roles: roles.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
      },
      setting.inventory,
    );
    const actionable = c.list.some(
      (d) =>
        d.updated > checked &&
        visible(c, d) &&
        allowed(c, d, staff).some((a) => !['Cancel', 'Release', 'Reopen'].includes(a)),
    );
    const [warning] = await db.$queryRaw<{ alert: boolean }[]>`select exists(
 select from stock_balances b join store_rules r on r.property_id=b."propertyId" and r.item=b."menuItemId" and r.location=b."locationKey"
 where b."propertyId"=${p} and b."menuItemId"=any(${c.products.map((i) => i.id)}::text[]) and b."locationKey"=any(${c.options.source.map((l) => l.id)}::text[]) and
 ((b."onHand"-b.reserved<=r.minimum and exists(select from stock_movements m where m."balanceId"=b.id and m."createdAt">${checked} and m.quantity<0))
 or exists(select from sku_lots l where l.balance_id=b.id and l.remaining>0 and l.expires<=${c.today}::date+r.days and (l.created>${checked} or (${checked}::timestamptz at time zone ${c.property.timeZone})::date<l.expires-r.days)))) alert`;
    const deadlines = await escalations27(db, p, c);
    const overdue =
      c.admin &&
      c.list.some(
        (d) =>
          !terminal.includes(d.state) &&
          d.updated.getTime() + deadlines(d) > checked.getTime() &&
          d.updated.getTime() + deadlines(d) <= until.getTime(),
      );
    const escalate =
      overdue ||
      ((c.admin || c.accounts) &&
        checked.toLocaleDateString('sv-SE', { timeZone: c.property.timeZone }) !== c.today &&
        c.list.some(
          (d) => ['Assigned', 'Awaiting decision'].includes(d.state) && d.data.due < c.today,
        ));
    if (escalate || actionable || warning.alert || ((c.admin || c.accounts) && setting.digest)) {
      const result = await send
        .send(token, { event: 'inventory', outletId: '' }, false, 'com.hotelqr.sku')
        .catch(() => 'retry');
      if (result === 'retry') continue;
      if (result === 'invalid') {
        await db.$executeRaw`delete from store_devices where token=${token} and staff=${staff}`;
        continue;
      }
    }
    await db.$executeRaw`update store_devices set checked=${until} where token=${token} and staff=${staff}`;
  }
}

function ageing(due: string, today: string, outstanding: number) {
  const days = (Date.parse(today) - Date.parse(due)) / 86400000;
  return !outstanding
    ? 'Settled'
    : days <= 0
      ? 'Current'
      : days <= 30
        ? '1–30 days'
        : days <= 60
          ? '31–60 days'
          : days <= 90
            ? '61–90 days'
            : '90+ days';
}

// Generate requests under the original planner's current authority. Never post a movement
// or approve a purchase in the scheduler.
export async function runStorePlans(db: PrismaClient) {
  const due = await db.$queryRaw<
    { document: string; property_id: string }[]
  >`select s.document,s.property_id from store_settings21 s join properties p on p.id=s.property_id where s.next_run<=(now() at time zone p."timeZone")::date order by next_run limit 20`;
  for (const { document, property_id: p } of due) {
    try {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p},371))`;
          const [plan] = await tx.$queryRaw<
            { data: Values; author: string; kind: string; source: string; destination: string }[]
          >`select d.data,d.author,d.kind,d.source,d.destination from store_settings21 s join store_documents d on d.id=s.document join properties p on p.id=s.property_id where s.document=${document} and s.property_id=${p} and s.next_run<=(now() at time zone p."timeZone")::date and d.state='Closed' for update of s`;
          if (!plan) return;
          const { author, source, destination, kind, data: v } = plan;
          const user = await tx.user.findFirst({
            where: { id: author, status: 'active' },
            include: {
              roleAssignments: {
                where: {
                  propertyId: p,
                  outletId: null,
                  role: { in: ['property_admin', 'group_admin'] },
                },
              },
            },
          });
          check(user?.roleAssignments.length, 'Planner is no longer a property administrator');
          const c = await context(
            tx,
            p,
            {
              id: author,
              name: user.name,
              email: user.email,
              propertyId: p,
              roles: user.roleAssignments.map((r) => ({ role: r.role, propertyId: p })),
            },
            false,
          );
          const note = 'Scheduled by ' + document;
          let action = 'Stocktake',
            values: Values = { source, lock: 'Keep trading', due: c.today, note };
          if (kind === 'AutoDep') {
            const [next] = await tx.$queryRaw<
              { month: string }[]
            >`select to_char(period,'YYYY-MM') as month from store_settings21 s
              cross join lateral generate_series((s.data->>'start')::date - (extract(day from (s.data->>'start')::date)::int-1), (${c.today}::date-interval '1 month'),interval '1 month') as period
              where s.property_id=${p} and s.location=${source} and s.kind=${'Depreciate:' + v.asset}
              and period < date_trunc('month',(s.data->>'start')::date)+((s.data->>'months')::int * interval '1 month')
              and not exists(select from store_postings where property_id=${p} and event=${'dep/' + v.asset + '/'}||to_char(period,'YYYY-MM'))
              order by period limit 1`;
            if (next) {
              const doc: Doc = {
                id: randomUUID(),
                kind: 'Depreciation',
                author,
                source,
                destination: null,
                item: null,
                revision: 1,
                data: { asset: v.asset, month: next.month, note },
                ref: '',
                created: new Date(),
                updated: new Date(),
                state: 'Closed',
              };
              await openDoc(tx, p, c, doc);
              const [saved] = await tx.$queryRaw<
                Doc[]
              >`select *, 'ST-'||number as ref from store_documents where id=${doc.id}`;
              const reviewer = await tx.user.findFirst({
                where: {
                  id: v.approver,
                  status: 'active',
                  roleAssignments: {
                    some: {
                      propertyId: p,
                      outletId: null,
                      role: { in: ['property_admin', 'group_admin'] },
                    },
                  },
                },
              });
              check(reviewer && reviewer.id !== author, 'Review the automatic approval mandate');
              await progress(tx, p, c, saved, reviewer.id, {
                action: 'Approve',
                values: {},
                request: randomUUID(),
              });
              await tx.auditLog.create({
                data: {
                  propertyId: p,
                  actorId: author,
                  actorType: 'staff',
                  action: 'store.scheduled_depreciation',
                  targetType: 'store_document',
                  targetId: doc.id,
                  after: { schedule: document, month: next.month },
                },
              });
            }
            await tx.$executeRaw`update store_settings21 set next_run=case when ${!!next} then ${c.today}::date+1 else (date_trunc('month',${c.today}::date)+interval '1 month')::date end,result=${next ? 'Depreciation created on ' + c.today + ' for ' + next.month : 'No items due'} where document=${document}`;
            return;
          }
          if (kind === 'CarePlan') {
            const [asset] = await tx.$queryRaw<
              { tag: string; room: string }[]
            >`select data->>'tag' as tag,data->>'room' as room from store_documents where property_id=${p} and id=${v.asset} and state='Closed'`;
            check(
              asset &&
                !c.list.some(
                  (d) => d.kind === 'RoomTask' && d.state === 'Open' && d.data.note === note,
                ),
              'Check existing maintenance tasks',
            );
            action = 'RoomTask';
            values = { source, task: 'Repair', room: asset.room, due: c.today, note };
          }
          if (kind === 'Supply') {
            action = 'Restock';
            values = { source, destination, note };
          }
          if (kind === 'BuyPlan') {
            check(
              !c.list.some(
                (d) =>
                  d.kind === 'Order' &&
                  d.source === source &&
                  d.data.supplier === v.supplier &&
                  !terminal.includes(d.state),
              ),
              'Review pending orders for this supplier',
            );
            const lines = await tx.$queryRaw<
              { sku: string; qty: number; cost: string | null }[]
            >`select i.sku,(ceil((r.target-coalesce(b."onHand"-b.reserved,0))::numeric/r.pack)*r.pack)::int qty,(i."costPriceMinor"::numeric/100)::numeric(15,2)::text cost from store_rules r join menu_items i on i.id=r.item left join stock_balances b on b."menuItemId"=r.item and b."locationKey"=r.location where r.property_id=${p} and i."stockTracked" and r.location=${source} and r.supplier=${v.supplier} and coalesce(b."onHand"-b.reserved,0)<=r.minimum and r.target>coalesce(b."onHand"-b.reserved,0) order by i.sku`;
            check(lines.length, 'No items below the reorder point');
            check(
              lines.every((l) => Number(l.cost) > 0),
              'Enter supplier item costs before ordering',
            );
            action = 'Order';
            values = {
              source,
              note,
              budget: v.budget,
              supplier: v.supplier,
              lines: lines.map((l) => [l.sku, l.qty, l.cost].join(',')).join('\n'),
            };
          }
          validateFields(formKeys(c, action), values, c);
          const d: Doc = {
            id: randomUUID(),
            kind: action,
            author,
            source,
            destination: values.destination || null,
            item: null,
            revision: 1,
            data: values,
            ref: '',
            created: new Date(),
            updated: new Date(),
            state: 'Closed',
          };
          await openDoc(tx, p, c, d);
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorId: author,
              actorType: 'staff',
              action: 'store.schedule',
              targetType: 'store_document',
              targetId: d.id,
              after: { schedule: document, kind: d.kind },
            },
          });
          const period =
            v.cadence === 'Daily' ? '1 day' : v.cadence === 'Weekly' ? '7 days' : '1 month';
          await tx.$executeRaw`update store_settings21 set next_run=(${c.today}::date+${period}::interval)::date,result=${d.kind + ' created on ' + c.today} where document=${document}`;
        },
        { timeout: 30000 },
      );
    } catch (e) {
      const message =
        e instanceof BadRequestException ? e.message : 'Check planned request and permissions';
      await db.$executeRaw`update store_settings21 s set next_run=(now() at time zone p."timeZone")::date+1,result=${message} from properties p where s.property_id=p.id and s.document=${document} and s.next_run<=(now() at time zone p."timeZone")::date`;
    }
  }
}

type ReportRow = (
  section: string,
  item: string,
  where: string,
  detail: string,
  alert?: string,
  date?: string,
) => void;
async function statements23(
  db: Tx,
  p: string,
  c: Context,
  row: ReportRow,
  cash: (amount: number) => string,
  range?: { start: string; end: string },
) {
  const from = range?.start ?? c.today.slice(0, 4) + '-01-01',
    to = range?.end ?? c.today,
    tz = c.property.timeZone;
  const groups = await db.$queryRaw<
    { debit: string; credit: string; opening: string; change: string; missing: number }[]
  >`select debit,credit,
 coalesce(sum(amount) filter(where created<${from}::date::timestamp at time zone ${tz}),0)::text opening,
 coalesce(sum(amount) filter(where created>=${from}::date::timestamp at time zone ${tz}),0)::text change,
 count(*) filter(where amount is null)::int missing from store_effective24 where property_id=${p} and created<(${to}::date+1)::timestamp at time zone ${tz} group by debit,credit`;
  const categories = new Map<string, string>();
  for (const [key, accounts] of Object.entries(builtins))
    for (const name of accounts) categories.set(name, key);
  const accounts = await db.$queryRaw<
    { account: string; category: string }[]
  >`select account,category from store_accounts22 where property_id=${p}`;
  for (const a of accounts) if (!categories.has(a.account)) categories.set(a.account, a.category);
  const pnl = await db.$queryRaw<
    { location: string; income: string; spend: string; missing: number }[]
  >`select location,sum(case when credit=any(${[...categories].filter(([, k]) => k === 'Income').map(([a]) => a)}::text[]) then amount else 0 end-case when debit=any(${[...categories].filter(([, k]) => k === 'Income').map(([a]) => a)}::text[]) then amount else 0 end)::text income,sum(case when debit=any(${[...categories].filter(([, k]) => k === 'Expense').map(([a]) => a)}::text[]) then amount else 0 end-case when credit=any(${[...categories].filter(([, k]) => k === 'Expense').map(([a]) => a)}::text[]) then amount else 0 end)::text spend,count(*) filter(where amount is null)::int missing from store_effective24 where property_id=${p} and (created at time zone ${tz})::date between ${from}::date and ${to}::date group by location`;
  for (const l of pnl)
    row(
      'Department results',
      '',
      l.location,
      'Income ' +
        cash(+l.income) +
        ' · Expenses ' +
        cash(+l.spend) +
        ' · ' +
        (l.missing ? 'Incomplete costs' : 'Net ' + cash(+l.income - +l.spend)),
      l.missing ? l.missing + ' uncosted entries' : '',
    );
  const accountTotals = await db.$queryRaw<
    { account: string; debit: string; credit: string; missing: number }[]
  >`select side.account,sum(side.dr)::text debit,sum(side.cr)::text credit,count(*) filter(where e.amount is null)::int missing from store_effective24 e cross join lateral(values(e.debit,e.amount,0),(e.credit,0,e.amount))side(account,dr,cr) where e.property_id=${p} and e.created>=${from}::date::timestamp at time zone ${tz} and e.created<(${to}::date+1)::timestamp at time zone ${tz} group by 1 order by 1`;
  for (const a of accountTotals)
    row(
      'Account activity',
      '',
      '',
      a.account +
        ' · Debit ' +
        cash(+a.debit) +
        ' · Credit ' +
        cash(+a.credit) +
        ' · Net debit ' +
        cash(+a.debit - +a.credit),
      a.missing ? 'Incomplete' : '',
      from + ' – ' + to,
    );
  const cashAccounts = new Set(['Cash', 'Bank', 'Petty cash']);
  const sums = new Map<string, { opening: number; delta: number }>();
  let missing = 0;
  const adjust = (account: string, opening: number, delta: number) => {
    const x = sums.get(account) || { opening: 0, delta: 0 };
    x.opening += opening;
    x.delta += delta;
    sums.set(account, x);
  };
  for (const g of groups) {
    missing += g.missing;
    adjust(g.debit, +g.opening, +g.change);
    adjust(g.credit, -g.opening, -g.change);
    if (+g.change && cashAccounts.has(g.debit) !== cashAccounts.has(g.credit))
      row(
        'Cash flow',
        '',
        '',
        g.debit +
          ' / ' +
          g.credit +
          ' · ' +
          cash(cashAccounts.has(g.debit) ? +g.change : -g.change),
      );
  }
  let assets = 0,
    liabilities = 0,
    openingEquity = 0,
    capital = 0,
    earnings = 0,
    startCash = 0,
    changeCash = 0;
  for (const [name, { opening, delta }] of sums) {
    const kind = categories.get(name),
      end = opening + delta;
    if (!kind) {
      missing++;
      row('Finance exceptions', '', '', 'Classify ' + name, 'Unmapped account');
      continue;
    }
    if (cashAccounts.has(name)) {
      startCash += opening;
      changeCash += delta;
    }
    if (kind === 'Income' || kind === 'Expense') {
      earnings -= delta;
      openingEquity -= opening;
      row(
        'Profit and loss',
        '',
        '',
        kind + ' · ' + name + ' · ' + cash(kind === 'Expense' ? delta : -delta),
      );
    } else {
      if (kind === 'Asset') assets += end;
      else if (kind === 'Liability') liabilities -= end;
      else {
        openingEquity -= opening;
        capital -= delta;
      }
      row(
        'Balance sheet',
        '',
        '',
        kind + ' · ' + name + ' · ' + cash(kind === 'Asset' ? end : -end),
      );
    }
  }
  const cashFlows = await db.$queryRaw<
    { account: string; value: string }[]
  >`select case when debit in ('Cash','Bank','Petty cash') then credit else debit end account,
 sum(case when debit in ('Cash','Bank','Petty cash') then amount else -amount end)::text value
 from store_effective24 where property_id=${p} and created>=${from}::date::timestamp at time zone ${tz} and created<(${to}::date+1)::timestamp at time zone ${tz} and (debit in ('Cash','Bank','Petty cash'))<>(credit in ('Cash','Bank','Petty cash')) group by 1`;
  for (const x of cashFlows) {
    const group =
      categories.get(x.account) === 'Equity'
        ? 'Financing'
        : [
              'Guest receivables',
              'Room receivables',
              'Trade payables',
              'Settlement clearing',
              'Sales',
              'Bank fees',
              'Operating expenses',
              'Inventory',
            ].includes(x.account)
          ? 'Operating'
          : categories.get(x.account) === 'Asset'
            ? 'Investing'
            : 'Unclassified';
    row(
      'Cash flow',
      '',
      '',
      group + ' · ' + x.account + ' · ' + cash(+x.value),
      group === 'Unclassified' ? 'Assign cash flow category' : '',
    );
  }
  const note =
    'Provisional · ' +
    from +
    ' to ' +
    to +
    ' · ' +
    (missing ? missing + ' uncosted or unclassified entries' : 'Verify with Finance');
  const equity = openingEquity + capital + earnings;
  row('Profit and loss', '', '', 'Net result · ' + cash(earnings), note);
  row(
    'Balance sheet',
    '',
    '',
    'Assets ' +
      cash(assets) +
      ' · Liabilities ' +
      cash(liabilities) +
      ' · Equity including earnings ' +
      cash(equity) +
      ' · Difference ' +
      cash(assets - liabilities - equity),
    note,
  );
  row(
    'Changes in equity',
    '',
    '',
    'Opening ' +
      cash(openingEquity) +
      ' · Capital movements ' +
      cash(capital) +
      ' · Result ' +
      cash(earnings) +
      ' · Closing ' +
      cash(equity),
    note,
  );
  row(
    'Cash flow',
    '',
    '',
    'Opening ' +
      cash(startCash) +
      ' · Net movement ' +
      cash(changeCash) +
      ' · Closing ' +
      cash(startCash + changeCash),
    note,
  );
  const lines = await db.$queryRaw<
    {
      day: string;
      location: string;
      reference: string;
      event: string;
      debit: string;
      credit: string;
      amount: string | null;
    }[]
  >`select to_char(created at time zone ${tz},'YYYY-MM-DD') as day,location,reference,event,debit,credit,amount::text from store_effective24 where property_id=${p} and created>=${from}::date::timestamp at time zone ${tz} and created<(${to}::date+1)::timestamp at time zone ${tz} order by created desc,event limit 501`;
  for (const l of lines.slice(0, 500))
    row(
      'Combined journal',
      '',
      l.location,
      l.reference +
        ' · ' +
        l.debit +
        ' / ' +
        l.credit +
        ' · ' +
        (l.amount === null ? 'Cost missing' : cash(+l.amount)) +
        ' · ' +
        l.event,
      '',
      l.day,
    );
  if (lines.length > 500)
    row('Combined journal', '', '', 'Latest 500 shown. Narrow the date range for detail.');
  const payments = await db.$queryRaw<
    {
      id: string;
      outlet: string;
      number: string;
      amount: number;
      ref: string;
      matched: string | null;
      status: string;
    }[]
  >`select t.id,o."outletId" outlet,o.number,(t."amountMinor"-coalesce(t."refundedAmountMinor",0)-coalesce(a.paid,0))::int amount,t."providerRef" ref,coalesce(r.reference,case when a.paid=t."amountMinor"-coalesce(t."refundedAmountMinor",0) then a.refs end) matched,t.status from payments t join active_orders o on o.id=t."orderId" left join store_reconciled23 r on r.payment=t.id left join lateral (select sum(amount) paid,string_agg(reference,', ') refs from store_settlements24 where payment=t.id) a on true where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and t.currency=${c.property.baseCurrency} and t.status in ('captured','refunded','refund_pending') and coalesce(t."capturedAt",t."createdAt")>=${from}::date::timestamp at time zone ${tz} and coalesce(t."capturedAt",t."createdAt")<(${to}::date+1)::timestamp at time zone ${tz} order by t."createdAt" desc limit 500`;
  for (const r of payments)
    row(
      'Bank reconciliation',
      '',
      r.outlet,
      r.number +
        ' · ' +
        cash(r.amount) +
        ' · ' +
        (r.ref || r.id) +
        ' · ' +
        (r.matched || 'No bank match'),
      r.status !== 'captured' ? 'Review refund' : r.matched ? '' : 'Match statement',
    );
}
async function reports23(
  db: Tx,
  p: string,
  c: Context,
  row: ReportRow,
  cash: (n: number) => string,
  docs: Doc[],
  range?: { start: string; end: string },
) {
  if (c.admin || c.accounts) {
    await statements23(db, p, c, row, cash, range);
    const shifts = await db.$queryRaw<
      { name: string; source: string; item: string; loss: string; n: number }[]
    >`select u.name,d.source,d.item,sum(greatest(0,-(d.data->>'difference')::int))::text loss,count(*)::int n from store_documents d join users u on u.id=d.author where d.property_id=${p} and d.kind='Custody' and d.state='Closed' group by 1,2,3,d.author`;
    for (const s of shifts)
      row(
        'Custody history',
        s.item,
        s.source,
        s.name + ' · ' + s.n + ' shifts · ' + s.loss + ' units short',
        +s.loss ? 'Review shift records' : '',
      );
    const prices = await db.$queryRaw<
      { source: string; item: string; name: string; price: string; prev: string }[]
    >`select * from (select d.source,d.item,s.name,d.data->>'cost' price,lag(d.data->>'cost') over(partition by d.source,d.item,s.id order by d.updated) prev from store_documents d join suppliers s on s.id=d.data->>'supplier' where d.property_id=${p} and d.kind='Contract' and d.state='Closed') x where price::numeric>prev::numeric limit 200`;
    for (const change of prices)
      row(
        'Supplier price alerts',
        change.item,
        change.source,
        change.name + ' · ' + change.prev + ' → ' + change.price,
        'Increase ' + ((+change.price / +change.prev - 1) * 100).toFixed(1) + '%',
      );
    const linen = await db.$queryRaw<
      { source: string; item: string; tag: string; cycles: string; retired: string }[]
    >`select source,item,data->>'tag' tag,sum((data->>'cycles')::int)::text cycles,sum((data->>'retired')::int)::text retired from store_documents where property_id=${p} and kind='LinenLife' and state='Closed' group by 1,2,3`;
    for (const l of linen)
      row(
        'Linen history',
        l.item,
        l.source,
        l.tag + ' · ' + l.cycles + ' wash cycles · ' + l.retired + ' retired',
      );
    const people = await db.$queryRaw<
      { admins: number; staff: number }[]
    >`select count(distinct u.id) filter(where r.role in ('property_admin','group_admin') and r."outletId" is null)::int admins,count(distinct u.id)::int staff from users u join role_assignments r on r."userId"=u.id where u.status='active' and r."propertyId"=${p}`;
    row(
      'Setup',
      '',
      '',
      people[0].admins + ' property-wide administrators · ' + people[0].staff + ' active staff',
      people[0].admins < 2
        ? 'Assign an independent opening reviewer or delegate opening entry to a storekeeper'
        : '',
    );
  }
  const titles: Record<string, string> = {
    Roster: 'Shift sheets',
    Award: 'Quotation awards',
    Buffet: 'Buffet usage',
    Emergency: 'Urgent transfers',
    Breakdown: 'Maintenance costs',
    Claim: 'Till investigations',
    Replacement: 'Asset plans',
    RecipeChange: 'Recipe approvals',
    BankBatch: 'Settlement batches',
    Custody: 'Shift accountability',
    Keg: 'Keg control',
    ClearRoom: 'Room clearance',
    Spare: 'Maintenance parts',
    Refill: 'Room restocking',
    Depreciation: 'Asset postings',
    Equipment: 'Equipment directory',
    ForecastPlan: 'Production plans',
    Substitute: 'Substitutions',
    TenderReview: 'Supplier ratings',
    MatchBank: 'Matched credits',
    LinenLife: 'Linen activity',
  };
  for (const d of docs) {
    const v = d.data;
    if (!titles[d.kind] || ['Rejected', 'Cancelled'].includes(d.state)) continue;
    const issue =
      d.state === 'Investigate shift'
        ? 'Investigate count'
        : v.discrepancyMl && +v.discrepancyMl
          ? 'Check dispenser'
          : d.kind === 'Substitute' && v.due < c.today
            ? 'Expired'
            : '';
    const lines = Object.entries(v)
      .filter(
        ([k]) =>
          ![
            'source',
            'item',
            'approver',
            'note',
            'parts',
            'lineItems',
            'version',
            'applied',
          ].includes(k),
      )
      .map(([k, v]) => k + ' ' + (c.options[k]?.find((o) => o.id === v)?.name || v));
    row(
      titles[d.kind],
      d.item!,
      d.source!,
      [d.ref, d.state, ...lines, v.note].join(' · '),
      issue,
      d.updated.toISOString().slice(0, 10),
    );
  }
  const cards = await db.$queryRaw<
    {
      sku: string;
      location: string;
      qty: number;
      closing: number;
      day: string;
      reason: string;
      kind: string;
    }[]
  >`select j.item sku,j.location,j.qty,j.closing,to_char(j.created at time zone ${c.property.timeZone},'YYYY-MM-DD') as day,m.reason,m.kind from store_journal j join stock_movements m on m.id=j.movement where j.property_id=${p} and j.location=any(${c.options.source.map((l) => l.id)}::text[]) and j.created>=${range?.start || '1970-01-01'}::date::timestamp at time zone ${c.property.timeZone} and j.created<(${range?.end || c.today}::date+1)::timestamp at time zone ${c.property.timeZone} order by j.seq desc limit 1000`;
  for (const x of cards)
    if (c.products.some((i) => i.id === x.sku))
      row(
        'Stock cards',
        x.sku,
        x.location,
        [
          x.kind,
          'Opening ' + (x.closing - x.qty),
          x.qty > 0 ? 'In ' + x.qty : 'Out ' + -x.qty,
          'Closing ' + x.closing,
          c.admin || c.accounts ? x.reason : '',
        ]
          .filter(Boolean)
          .join(' · '),
        '',
        x.day,
      );
}

// Bound every history request to the signed-in user's current property, locations and product set.
export async function inventoryHistory(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
  kind: string,
  page: string,
  search: string,
  period?: { start: string; end: string; account?: string },
) {
  const c = await context(db, p, user, grant);
  if (period)
    check(
      z.string().date().safeParse(period.start).success &&
        z.string().date().safeParse(period.end).success &&
        period.start <= period.end &&
        (period.account === undefined ||
          (typeof period.account === 'string' && period.account.length <= 100)),
      'Choose valid journal dates',
    );
  check(
    typeof page === 'string' &&
      typeof search === 'string' &&
      ['stock', 'journal', 'settlements'].includes(kind) &&
      /^\d{1,6}$/.test(page) &&
      search.length <= 100,
    'Invalid history request',
  );
  if (c.blindOnly) throw new ForbiddenException();
  const offset = Number(page) * 100,
    term = search.trim().toLowerCase();
  const places = new Map(c.locations.map((l) => [l.id, l.name]));
  const rows: Values[] = [];
  if (kind === 'settlements') {
    if (!c.admin && !c.accounts) throw new ForbiddenException();
    const due = await db.$queryRaw<
      {
        id: string;
        createdAt: Date;
        location: string;
        ref: string;
        outstanding: string;
        refund: string;
      }[]
    >`select * from (select t.id,t."createdAt",o."outletId" location,coalesce(t."providerRef",t.id) ref,(t."amountMinor" - case when r.payment is null then coalesce(a.applied,0) else t."amountMinor" end)::text outstanding,(coalesce(t."refundedAmountMinor",0)-coalesce(a.reversed,0))::text refund from payments t join active_orders o on o.id=t."orderId" left join store_reconciled23 r on r.payment=t.id left join lateral(select sum(amount) filter(where amount>0) applied,-sum(amount) filter(where amount<0) reversed from store_settlements24 where payment=t.id) a on true where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and t.currency=${c.property.baseCurrency} and t.status in ('captured','refunded')) q where (outstanding::bigint<>0 or refund::bigint<>0) and strpos(lower(concat_ws(' ',id,ref)),${term})>0 order by "createdAt" desc,id limit 101 offset ${offset}`;
    for (const r of due)
      rows.push({
        section: 'Settlement',
        date: r.createdAt.toISOString(),
        product: r.ref,
        location: places.get(r.location) || r.location,
        detail:
          r.id +
          ' · ' +
          c.property.baseCurrency +
          ' · Unallocated ' +
          (+r.outstanding / 100).toFixed(2) +
          ' · Refund ' +
          (+r.refund / 100).toFixed(2),
        alert: +r.refund ? 'Review refund' : 'Match credit',
        source: r.location,
        allocation: r.id + ',' + ((+r.outstanding - +r.refund) / 100).toFixed(2),
      });
  } else if (kind === 'journal') {
    if (!c.admin && !c.accounts) throw new ForbiddenException();
    const lines = await db.$queryRaw<
      {
        reference: string;
        location: string;
        event: string;
        created: Date;
        amount: string | null;
        debit: string;
        credit: string;
      }[]
    >`select reference,location,event,created,amount::text,debit,credit from store_effective24 where property_id=${p} and (${period?.start || null}::date is null or (created>=${period?.start || null}::date::timestamp at time zone ${c.property.timeZone} and created<(${period?.end || null}::date+1)::timestamp at time zone ${c.property.timeZone})) and (${period?.account || null}::text is null or debit=${period?.account || null} or credit=${period?.account || null}) and strpos(lower(concat_ws(' ',reference,event,debit,credit)),${term})>0 order by created desc,event,reference,location,debit,credit limit 101 offset ${offset}`;
    for (const l of lines)
      rows.push({
        section: 'Journal',
        date: l.created.toISOString(),
        product: l.reference,
        location: places.get(l.location) || l.location,
        detail:
          l.debit +
          ' / ' +
          l.credit +
          ' · ' +
          (l.amount == null
            ? 'Uncosted'
            : c.property.baseCurrency + ' ' + (+l.amount / 100).toFixed(2)) +
          ' · ' +
          l.event,
        alert: '',
      });
  } else {
    const products = new Map(c.options.item.map((i) => [i.id, i.name]));
    const ids = c.options.item.filter((i) => i.name.toLowerCase().includes(term)).map((i) => i.id);
    const lines = await db.$queryRaw<
      {
        item: string;
        location: string;
        created: Date;
        movement: string;
        kind: string;
        qty: number;
        closing: number;
      }[]
    >`select j.item,j.location,j.created,j.movement,m.kind,j.qty,j.closing from store_journal j join stock_movements m on m.id=j.movement where j.property_id=${p} and j.location=any(${c.options.source.map((o) => o.id)}::text[]) and j.item=any(${ids}::text[]) order by j.seq desc limit 101 offset ${offset}`;
    for (const l of lines)
      rows.push({
        section: 'Stock cards',
        product: products.get(l.item) || '',
        location: places.get(l.location) || '',
        date: l.created.toISOString(),
        detail:
          l.kind +
          ' · Opening ' +
          (l.closing - l.qty) +
          ' · Change ' +
          l.qty +
          ' · Closing ' +
          l.closing +
          ' · ' +
          l.movement,
        alert: '',
      });
  }
  return { rows: rows.slice(0, 100), more: rows.length > 100 };
}
async function insights24(
  db: Tx,
  p: string,
  c: Context,
  row: ReportRow,
  cash: (n: number) => string,
) {
  const all = c.admin || c.accounts;
  const items = new Set(c.products.map((i) => i.id));
  const trend = await db.$queryRaw<
    {
      item: string;
      location: string;
      available: number;
      recent: number;
      earlier: number;
      waste: number;
      difference: number;
      counts: number;
    }[]
  >`
 select b."menuItemId" item,b."locationKey" location,b."onHand"-b.reserved available,
 -coalesce(sum(m.quantity) filter(where m.kind in ('fulfill','production_use') and m."createdAt">=now()-interval '7 days'),0)::int recent,
 -coalesce(sum(m.quantity) filter(where m.kind in ('fulfill','production_use') and m."createdAt"<now()-interval '7 days'),0)::int earlier,
 -coalesce(sum(m.quantity) filter(where m.kind='waste'),0)::int waste,
 coalesce(sum(m.quantity) filter(where m.kind='count'),0)::int difference,
 count(*) filter(where m.kind='count')::int counts
 from stock_balances b left join stock_movements m on m."balanceId"=b.id and m."createdAt">=now()-interval '28 days'
 where b."propertyId"=${p} and b."locationKey"=any(${c.options.source.map((l) => l.id)}::text[]) group by b.id`;
  for (const t of trend) {
    if (!items.has(t.item)) continue;
    const avg = t.earlier / 21,
      rate = t.recent / 14 + avg / 2;
    const lead = Number(locationControls(c, t.location).lead || 0);
    const rule = c.rules.find((l) => l.item === t.item && l.location === t.location);
    const pack = rule?.pack || 1;
    const qty = Math.max(
      0,
      Math.ceil((Math.max(rule?.target || 0, (lead + 7) * rate) - t.available) / pack) * pack,
    );
    const days = rate > 0 ? Math.floor(Math.max(t.available, 0) / rate) : null;
    row(
      'Demand outlook',
      t.item,
      t.location,
      '7 days · ' +
        t.recent +
        ' units · Prior 21 days · ' +
        t.earlier +
        ' units · ' +
        (days === null ? 'No recorded demand' : days + ' days left') +
        ' · Lead ' +
        lead +
        ' days · Suggested ' +
        qty +
        ' units in packs of ' +
        pack,
      days !== null && days <= lead
        ? 'Replenish now'
        : t.earlier > 0 && t.recent > avg * 7 * 1.5
          ? 'Demand up over 50%'
          : '',
    );
    if (t.counts || t.waste)
      row(
        'Usage exceptions',
        t.item,
        t.location,
        '28 days · Recorded use ' +
          (t.recent + t.earlier) +
          ' · Waste ' +
          t.waste +
          ' · Count adjustments ' +
          t.difference +
          ' · Adjusted depletion ' +
          (t.recent + t.earlier + t.waste - t.difference),
        t.difference < 0 ? 'Review shortages' : t.waste ? 'Review waste' : '',
      );
  }
  if (!all) return;
  const sums = await db.$queryRaw<
    { location: string; account: string; amount: string; missing: number }[]
  >`select location,account,sum(value)::text amount,count(*) filter(where value is null)::int missing from store_effective24 e cross join lateral(values(e.debit,e.amount),(e.credit,-e.amount)) t(account,value) where property_id=${p} and created>=date_trunc('month',now() at time zone ${c.property.timeZone}) at time zone ${c.property.timeZone} group by 1,2`;
  for (const x of sums)
    row(
      'Department ledger',
      '',
      x.location,
      x.account +
        ' · Month to date · Net ' +
        (+x.amount >= 0 ? 'debit ' : 'credit ') +
        cash(Math.abs(+x.amount)),
      x.missing ? 'Uncosted entries' : '',
    );
  const adjustments = await db.$queryRaw<
    { n: number }[]
  >`with latest as (select s.document,((s.through_day+1)::timestamp at time zone h."timeZone") boundary from store_periods22 s join properties h on h.id=s.property_id where s.property_id=${p} and s.opened_by is null and exists(select from store_closed24 where document=s.document) order by through_day desc limit 1),
 current_lines as (select e.* from store_ledger23 e,latest l where property_id=${p} and created<l.boundary),
 frozen as (select property_id,location,created,reference,debit,credit,amount,event from store_closed24 f join latest l using(document))
 select count(*)::int n from ((select * from current_lines except all select * from frozen) union all (select * from frozen except all select * from current_lines)) changed`;
  if (adjustments[0].n)
    row(
      'Period exceptions',
      '',
      '',
      adjustments[0].n +
        ' journal rows differ from the signed close. Check late transactions and reopen before reissuing figures.',
      'Finance review',
    );
  const due = await db.$queryRaw<
    { id: string; location: string; ref: string; outstanding: string; refund: string }[]
  >`select t.id,o."outletId" location,coalesce(t."providerRef",t.id) ref,(t."amountMinor" - case when r.payment is null then coalesce(a.applied,0) else t."amountMinor" end)::text outstanding,(coalesce(t."refundedAmountMinor",0)-coalesce(a.reversed,0))::text refund from payments t join active_orders o on o.id=t."orderId" left join store_reconciled23 r on r.payment=t.id left join lateral(select sum(amount) filter(where amount>0) applied,-sum(amount) filter(where amount<0) reversed from store_settlements24 where payment=t.id) a on true where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and t.currency=${c.property.baseCurrency} and t.status in ('captured','refunded') and t."createdAt">=now()-interval '90 days' order by t."createdAt" desc limit 1000`;
  for (const t of due)
    if (+t.outstanding || +t.refund)
      row(
        'Settlement queue',
        '',
        t.location,
        t.ref +
          ' · ' +
          t.id +
          ' · Unallocated ' +
          cash(+t.outstanding) +
          ' · Refund ' +
          cash(+t.refund),
        +t.refund ? 'Review refund' : 'Match credit',
      );
}
async function reports25(
  db: Tx,
  p: string,
  c: Context,
  row: ReportRow,
  cash: (n: number) => string,
) {
  if (!c.admin && !c.accounts) return;
  const cases = await db.$queryRaw<
    { name: string; due: string; kind: string; ref: string; source: string; state: string }[]
  >`select u.name,h.due::text,d.kind,'ST-'||d.number ref,d.source,d.state from store_cases25 h join users u on u.id=h.owner_id join store_documents d on d.id=h.document where h.property_id=${p} and h.closed is null order by h.due`;
  for (const r of cases)
    row(
      'Investigation desk',
      '',
      r.source,
      r.ref + ' · ' + r.name + ' · ' + r.kind + ' · ' + r.state + ' · Due ' + r.due,
      r.due < c.today ? 'Overdue · supervisor review' : '',
      r.due,
    );
  const shifts = await db.$queryRaw<
    { name: string; item: string; source: string; qty: string; frequency: number }[]
  >`with gaps as (
 select author,source,item,(data->>'difference')::int delta from store_documents where property_id=${p} and kind='Custody' and state='Closed'
 union all select author,source,l->>'item',(l->>'delta')::int from store_documents cross join lateral jsonb_array_elements((data->>'lossRows')::jsonb) l where property_id=${p} and kind='Roster' and state='Closed')
 select u.name,g.item,g.source,sum(-delta)::text qty,count(*)::int frequency from gaps g join users u on u.id=g.author where delta<0 group by u.id,g.item,g.source order by count(*) desc`;
  for (const r of shifts)
    row(
      'Custody exceptions',
      r.item,
      r.source,
      r.name + ' · ' + r.qty + ' units short across ' + r.frequency + ' reviewed shifts',
      r.frequency > 1 ? 'Recurring variance' : '',
    );
  const dispatch = await db.$queryRaw<
    { name: string; ref: string; state: string; channel: string; source: string; day: string }[]
  >`select s.name,'ST-'||d.number ref,case when a.answered is null and a.expires<now() then 'Expired' else a.state end state,a.channel,d.source,(a.expires at time zone ${c.property.timeZone})::date::text as day from store_portal25 a join store_documents d on d.id=a.document join suppliers s on s.id=a.supplier where a.property_id=${p} order by a.expires desc limit 250`;
  for (const r of dispatch)
    row(
      'Supplier inbox',
      '',
      r.source,
      r.ref + ' · ' + r.name + ' · ' + r.channel + ' · ' + r.state + ' · Expires ' + r.day,
      ['Blocked', 'Expired', 'Check delivery'].includes(r.state) ? 'Check with supplier' : '',
    );
  const stats = await db.$queryRaw<
    { name: string; state: string; day: string }[]
  >`select u.name,a.state,a.day::text from store_briefs25 a join users u on u.id=a.staff where a.property_id=${p} order by day desc limit 50`;
  for (const r of stats)
    row(
      'Briefing delivery',
      '',
      '',
      r.name + ' · ' + r.state,
      r.state === 'Sent' ? '' : 'Review email',
      r.day,
    );
  const stays = await db.$queryRaw<
    { no: string; reference: string; n: number; rev: number; balance: string }[]
  >`select r.number::text no,s."folioRef" reference,(s."stayCharges"->>'revision')::int n,coalesce(f.revision,0) rev,((s."stayCharges"->>'accommodation')::bigint+(s."stayCharges"->>'other')::bigint-(s."stayCharges"->>'paid')::bigint-coalesce((select sum((data->>'total')::numeric*100) from store_documents where property_id=${p} and kind='CompanyBill' and state='Closed' and data->>'rootStay'=s.id),0)+coalesce((select sum(t."amountMinor") from orders o join pms_postings t on t."orderId"=o.id where o."propertyId"=${p} and (o."roomStayId"=s.id or o."roomStayId" in(select t.id from room_stays t join rooms z on z.id=t."roomId" where t."folioGroupId"=s.id and z."propertyId"=${p})) and o.currency=${c.property.baseCurrency} and not o."isSynthetic" and t.status='posted'),0))::text balance from room_stays s join rooms r on r.id=s."roomId" left join store_folios25 f on f.stay=s.id where s.source='local_ledger' and r."propertyId"=${p} and s."folioGroupId" is null and s."stayCharges"->>'currency'=${c.property.baseCurrency}`;
  for (const r of stays)
    if (+r.balance || r.n !== r.rev)
      row(
        'Guest balances',
        '',
        '',
        'Room ' +
          r.no +
          ' · ' +
          r.reference +
          ' · ' +
          (+r.balance < 0 ? 'Credit ' : 'Due ') +
          cash(Math.abs(+r.balance)),
        r.n !== r.rev ? 'Review folio posting' : '',
      );
  const tills = await db.$queryRaw<
    { source: string; day: string; register: string; diff: number; amount: number; ref: string }[]
  >`select b."outletId" source,b."businessDate"::text as day,t."registerName" register,t."countedMinor"-t."expectedMinor" diff,t."countedMinor"-t."openingMinor" amount,coalesce(d.reference,(select string_agg(reference,', ') from store_allocations26 where shift_id=t.id having sum(amount)=t."countedMinor"-t."openingMinor")) ref from till_shifts t join business_days b on b.id=t."businessDayId" left join store_bank25 d on d.shift_id=t.id where b."propertyId"=${p} and b.currency=${c.property.baseCurrency} and t."closedAt" is not null order by b."businessDate" desc limit 500`;
  for (const r of tills)
    row(
      'Till reconciliation',
      '',
      r.source,
      r.register +
        ' · Less float ' +
        cash(r.amount) +
        ' · Variance ' +
        cash(r.diff) +
        ' · ' +
        (r.ref || 'No deposit'),
      r.diff ? 'Review variance' : !r.ref && r.amount > 0 ? 'Verify deposit' : '',
      r.day,
    );
  const idle = await db.$queryRaw<
    { item: string; loc: string; qty: number; expiry: string | null; expiring: string }[]
  >`select b."menuItemId" item,b."locationKey" loc,b."onHand"-b.reserved qty,min(l.expires)::text expiry,coalesce(sum(l.remaining),0)::text expiring from stock_balances b left join sku_lots l on l.balance_id=b.id and l.remaining>0 and l.expires<=${c.today}::date+7 where b."propertyId"=${p} and b."onHand">b.reserved group by b.id having min(l.expires) is not null or (exists(select from stock_movements where "balanceId"=b.id and "createdAt"<=now()-interval '60 days') and not exists(select from stock_movements where "balanceId"=b.id and quantity<0 and "createdAt">now()-interval '60 days'))`;
  for (const r of idle)
    row(
      'Stock recovery',
      r.item,
      r.loc,
      r.expiry
        ? r.expiring + ' units expiring within 7 days or earlier · First ' + r.expiry
        : r.qty + ' available · No issues for 60 days',
      r.expiry
        ? r.expiry <= c.today
          ? 'Isolate and inspect'
          : 'Review transfer or markdown'
        : 'Review slow stock',
    );
  if (c.admin) {
    const devices = await db.$queryRaw<
      { name: string; checked: Date }[]
    >`select u.name,d.checked from store_devices d join users u on u.id=d.staff where d.property_id=${p}`;
    for (const d of devices)
      row(
        'Notification devices',
        '',
        '',
        d.name + ' · Last server check ' + d.checked.toISOString(),
        Date.now() - d.checked.valueOf() > 86400000 ? 'Check registration' : '',
      );
  }
}

async function reports26(
  db: Tx,
  p: string,
  c: Context,
  row: ReportRow,
  cash: (n: number) => string,
) {
  const finance = c.admin || c.accounts;
  const today = c.today;
  const approvals = c.list.filter(
    (d) =>
      visible(c, d) && allowed(c, d, c.staffId).some((a) => !['Cancel', 'Release'].includes(a)),
  );
  for (const d of approvals) {
    const late = d.data.due && d.data.due < today;
    row(
      'Exception inbox',
      d.item || '',
      d.source || '',
      d.ref + ' · ' + (commandNames[d.kind] || d.kind) + ' · ' + d.state,
      late ? 'Escalate overdue action' : '',
      d.data.due || '',
    );
  }
  if (!finance) return;
  const history = await db.$queryRaw<
    {
      source: string;
      item: string;
      kind: string;
      state: string;
      ref: string;
      day: string;
      data: Values;
      cost: number | null;
    }[]
  >`select d.source,d.item,d.kind,d.state,'ST-'||d.number ref,(d.updated at time zone ${c.property.timeZone})::date::text as day,d.data,i."costPriceMinor" cost from store_documents d left join menu_items i on i.id=d.item and i."propertyId"=d.property_id where d.property_id=${p} and d.kind in ('BinRound','BottleRound','UsageShift','AcknowledgeRisk','EventPlan','LinkCorrection') and d.state not in ('Rejected','Cancelled') order by d.updated desc limit 1000`;
  for (const h of history) {
    const v = h.data;
    if (h.kind === 'EventPlan') {
      if (v.due >= today)
        row(
          'Production sheets',
          h.item,
          h.source,
          h.ref + ' · ' + v.covers + ' covers · ' + v.portions + ' servings\n' + v.requirements,
          '',
          v.due,
        );
    } else if (h.kind === 'AcknowledgeRisk') {
      if (h.state === 'Open')
        row(
          'Exception inbox',
          '',
          h.source,
          h.ref + ' · ' + v.tag + ' · ' + v.note,
          v.due < today ? 'Escalate overdue exception' : '',
          v.due,
        );
    } else if (h.kind === 'LinkCorrection') {
      if (h.state === 'Closed')
        row(
          'Correction trail',
          '',
          h.source,
          v.caseRef + ' → ' + v.correction + ' · ' + v.note,
          '',
          h.day,
        );
    } else {
      const delta = Number(v.gap);
      const cost =
        Number.isFinite(delta) && h.cost != null
          ? ' · Estimated impact ' + cash(Math.round(delta * h.cost))
          : '';
      row(
        h.kind === 'BottleRound'
          ? 'Open bottles'
          : h.kind === 'BinRound'
            ? 'Count accuracy'
            : 'Ingredient shifts',
        h.item,
        h.source,
        h.ref +
          ' · ' +
          h.state +
          ' · ' +
          (v.tag || v.bins || '') +
          ' · ' +
          (v.report || 'Opening ' + (v.count || 'pending')) +
          (Number.isFinite(delta) ? ' · Difference ' + delta + cost : '') +
          (v.signature ? ' · ' + v.signature : ''),
        delta ? 'Investigate difference' : '',
        h.day,
      );
    }
  }
  const tills = await db.$queryRaw<
    { id: string; loc: string; label: string; amount: string; day: string }[]
  >`select t.id,b."outletId" loc,t."registerName" label,b."businessDate"::text as day,(t."countedMinor"-t."openingMinor"-coalesce((select sum(amount) from store_allocations26 where shift_id=t.id),0))::text amount from till_shifts t join business_days b on b.id=t."businessDayId" where b."propertyId"=${p} and b.currency=${c.property.baseCurrency} and t."closedAt" is not null and not exists(select from store_bank25 where shift_id=t.id) order by b."businessDate" desc`;
  const outstanding = tills.filter((t) => +t.amount > 0);
  for (const t of outstanding)
    row(
      'Cash to deposit',
      '',
      t.loc,
      t.label + ' · ' + cash(+t.amount) + ' · ' + t.id,
      t.day < today ? 'Pending bank credit' : '',
      t.day,
    );
  const customers = await db.$queryRaw<
    {
      location: string;
      customer: string;
      reference: string;
      account: string;
      due: string;
      amount: string;
    }[]
  >`select s.location,coalesce(st."folioRef",s.customer) customer,s.reference,s.account,s.due::text,
 (s.amount+coalesce((select sum(t.amount) from store_subledger26 t join store_documents d on d.id=t.document where t.property_id=s.property_id and t.account=s.account and t.customer=s.customer and t.amount<0 and lower(d.data->>'invoiceRef')=s.reference),0))::text amount
 from store_subledger26 s left join room_stays st on st.id=s.customer and s.account='Guest advances' where s.property_id=${p} and s.account='Company receivables' and s.amount>0
 union all select '',st."folioRef",'',s.account,null,sum(s.amount)::text from store_subledger26 s join room_stays st on st.id=s.customer where s.property_id=${p} and s.account='Guest advances' group by s.customer,st."folioRef",s.account`;
  for (const s of customers)
    if (+s.amount) {
      const age = s.due ? Math.floor((Date.parse(today) - Date.parse(s.due)) / 86400000) : 0;
      row(
        'Receivables and advances',
        '',
        s.location,
        s.account + ' · ' + s.customer + ' · ' + s.reference + ' · ' + cash(+s.amount),
        age > 0 ? age + ' days overdue' : '',
        s.due || '',
      );
    }
  const vendors = await db.$queryRaw<
    { name: string; n: number; quality: string; accuracy: string; late: number }[]
  >`select s.name,count(*) filter(where d.kind='Order')::int n,avg((d.data->>'quality')::numeric) filter(where d.kind='TenderReview')::numeric(5,2)::text quality,avg((d.data->>'accuracy')::numeric) filter(where d.kind='TenderReview')::numeric(5,2)::text accuracy,count(*) filter(where d.kind='Order' and d.state in ('Ordered','Part received') and d.data->>'expectedDate'<${today})::int late from suppliers s left join store_documents d on d.property_id=s."propertyId" and d.data->>'supplier'=s.id and d.kind in ('Order','TenderReview') and d.state not in ('Rejected','Cancelled','Requested') where s."propertyId"=${p} group by s.id,s.name`;
  for (const v of vendors)
    row(
      'Supplier scorecards',
      '',
      '',
      v.name +
        ' · ' +
        v.n +
        ' orders · Quality ' +
        (v.quality || 'Unrated') +
        ' · Accuracy ' +
        (v.accuracy || 'Unrated'),
      v.late ? v.late + ' overdue deliveries' : '',
    );
  const market = await db.$queryRaw<
    { name: string; item: string; now: string; prior: string }[]
  >`with prices as(select s.name,d.item,(d.data->>'cost')::numeric as now,lag((d.data->>'cost')::numeric) over(partition by s.id,d.item order by d.created,d.id) prior,row_number() over(partition by s.id,d.item order by d.created desc,d.id desc) n from store_documents d join suppliers s on d.data->>'supplier'=s.id and s."propertyId"=d.property_id where d.property_id=${p} and d.kind='Quote' and d.state='Closed')select name,item,now::text,prior::text from prices where n=1 and prior>0 and now<>prior`;
  for (const q of market)
    row(
      'Purchase price watch',
      q.item,
      '',
      q.name +
        ' · ' +
        q.prior +
        ' → ' +
        q.now +
        ' · ' +
        ((+q.now / +q.prior - 1) * 100).toFixed(1) +
        '%',
      +q.now > +q.prior ? 'Price increased' : '',
    );
  const days = await db.$queryRaw<
    { day: string; income: string; cost: string; missing: number }[]
  >`select (created at time zone ${c.property.timeZone})::date::text as day,sum(case when credit in ('Sales','Stay extras','Accommodation') then amount when debit='Sales adjustments' then -amount else 0 end)::text income,sum(case when debit in ('Operating expenses','Petty expenses','Cost of sales','Stock loss','Internal consumption','Depreciation','Bank fees','Purchase variance') then amount when credit in ('Operating expenses','Petty expenses','Cost of sales','Stock loss','Internal consumption','Depreciation','Bank fees','Purchase variance') then -amount else 0 end)::text cost,count(*) filter(where amount is null)::int missing from store_effective24 where property_id=${p} and created>=(${today}::date-29)::timestamp at time zone ${c.property.timeZone} and created<(${today}::date+1)::timestamp at time zone ${c.property.timeZone} group by 1 order by 1 desc`;
  for (const day of days)
    row(
      'Daily operating trend',
      '',
      '',
      'Recorded revenue ' +
        cash(+day.income) +
        ' · Direct and operating costs ' +
        cash(+day.cost) +
        (day.missing ? '' : ' · Provisional contribution ' + cash(+day.income - +day.cost)),
      day.missing ? 'Incomplete cost data' : '',
      day.day,
    );
  const service = await db.$queryRaw<
    { outlet: string; amount: string }[]
  >`select o."outletId" outlet,sum(i."linePriceMinor")::text amount from orders o join order_items i on i."orderId"=o.id where o."propertyId"=${p} and o.currency=${c.property.baseCurrency} and not o."isSynthetic" and o.status in ('completed','delivered','completed_with_comp') and i.status not in ('voided','cancelled') and i."menuItemSnapshot"->>'serviceType' is not null and o."placedAt">=date_trunc('month',now() at time zone ${c.property.timeZone}) at time zone ${c.property.timeZone} group by 1`;
  for (const s of service)
    row(
      'Paid services',
      '',
      s.outlet,
      'Month to date · Gross service lines within sales ' +
        cash(+s.amount) +
        ' · Before order-level adjustments',
    );
  return outstanding;
}

/** Follow the same visibility and separation of duties as the document screen. */
export async function storeReviews(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
) {
  const c = await context(db, p, user, grant);
  return c.list
    .filter((d) => visible(c, d))
    .flatMap((d) => {
      const actions = allowed(c, d, user.id).filter((x) =>
        /approv|review|reject|authori|confirm|verify/i.test(x),
      );
      return actions.length
        ? [
            {
              id: d.id,
              ref: d.ref,
              kind: d.kind,
              state: d.state,
              actions,
              at: d.created.toISOString(),
            },
          ]
        : [];
    });
}

async function dispatchStocktakeMail(db: PrismaClient) {
  const mail = new ReportMail(
    db,
    new ReportCrypto(
      new ConfigService({
        privacy: { encryptionKey: process.env.PII_ENCRYPTION_KEY },
        nodeEnv: process.env.NODE_ENV,
      }),
    ),
  );
  for (let i = 0; i < 10; i++) {
    const [job] = await db.$queryRaw<
      { property_id: string; recipient: string; document: string; version: number }[]
    >`update hotel_count_mail set state='Sending' where (property_id,document,version,recipient)=(select property_id,document,version,recipient from hotel_count_mail where state='Queued' order by created limit 1 for update skip locked) returning *`;
    if (!job) return;
    const { property_id: p, document, version, recipient } = job;
    let state = 'Skipped';
    try {
      const channel = await db.reportEmailChannel.findUnique({ where: { propertyId: p } });
      const [target] = await db.$queryRaw<
        { email: string; status: string }[]
      >`select u.email,h.body->>'state' as status from users u join hotel_count_history h on h.property_id=${p} and h.document=${document} and h.version=${version} where u.id=${recipient} and u.status='active' and not exists(select 1 from hotel_count_history where property_id=h.property_id and document=h.document and version>h.version) and exists(select 1 from role_assignments r where r."userId"=u.id and r."propertyId"=h.property_id and r."outletId" is null and coalesce(r.scope,'')<>'unassigned' and r.role in ('accountant','hotel_manager','stock_keeper','director','group_admin','property_admin'))`;
      if (target && channel?.enabled && channel.testedRevision === channel.revision) {
        await mail.send(
          channel,
          target.email,
          'HotelQR stocktaking · ' + target.status,
          'Sign in to HotelQR and open Stocktaking & approvals. Record ' +
            document +
            ' is ready. No reply is required.',
        );
        state = 'Sent';
      }
    } catch {
      state = 'Check delivery';
    }
    await db.$executeRaw`update hotel_count_mail set state=${state} where property_id=${p} and document=${document} and version=${version} and recipient=${recipient}`;
  }
}
