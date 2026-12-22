import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { productCatalogueGroup } from '@hotelqr/contracts';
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
    values: z.record(z.string().regex(/^[a-zA-Z]+$/), z.string().trim().max(3000)),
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
  review: 'Direct counts and waste',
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
            : key === 'recipe'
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
  const stock = admin || grant;
  if (!stock && !accounts && !roles.some((r) => r.role === 'manager'))
    throw new ForbiddenException();
  const permitted = stock || accounts ? roles : roles.filter((r) => r.role === 'manager');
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
        sourceData: true,
        stockUnit: true,
        stockTracked: true,
        costPriceMinor: true,
        outletMenuItems: { select: { outletId: true } },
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
    ),
    purpose: choices('Housekeeping', 'Minibar', 'Staff consumption', 'Maintenance'),
    direction: choices('Increase', 'Decrease'),
    mode: choices('On sale', 'During production', 'Estimate only'),
    loss: choices('Damage', 'Spillage', 'Expiry', 'Breakage', 'Spoilage', 'Missing'),
    review: choices('Require reviewed documents', 'Allow legacy actions'),
  };
  if (admin || accounts) {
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
  const forms = Object.keys(requestForms).filter(
    (k) => admin || (stock && ['Count', 'Transfer', 'Loss'].includes(k)),
  );
  return {
    admin,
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
    policy: policy?.data,
    forms,
  };
}
type Context = Awaited<ReturnType<typeof context>>;

function formKeys(c: Context, k: string) {
  return requestForms[k].map((key) =>
    c.scope && k === 'Transfer' && key === 'source' ? 'fromStore' : key,
  );
}
function allowed(c: Context, d: Doc, who: string) {
  return permission(c.admin, c.stock, c.accounts, d, who, c.scope);
}
function visible(c: Context, d: Doc) {
  return (
    c.admin ||
    c.accounts ||
    (['Transfer', 'Count', 'Loss'].includes(d.kind) &&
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
    check(value && value.length <= (key === 'recipe' ? 3000 : 160), 'Check ' + fields[key]);
    if (c.options[key])
      check(
        c.options[key].some((o) => o.id === value),
        'Choose a valid ' + fields[key],
      );
    if (numeric.has(key))
      units(value, ['count', 'actual', 'minimum', 'threshold', 'loose', 'packs'].includes(key));
    if (key === 'cost' || key === 'total') money(value);
    if (key === 'due' || key === 'expires')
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
async function movement(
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
  >`select coalesce(sum((data->>'qty')::numeric*(data->>'cost')::numeric*100),0)::text as sum from store_documents where property_id=${p} and id<>${exclude} and kind='Purchase' and data->>'budget'=${b.id} and state in ('Ordered','Part received','Received','Matched')`;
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
      return { item: i.id, quantity: units(parts[1], false, 1000000), unit: i.stockUnit };
    });
  check(result.length <= 100, 'Limit recipes to 100 ingredients.');
  return result;
}
async function openDoc(tx: Tx, p: string, c: Context, d: Doc) {
  const { data: v, kind, item, source, author } = d;
  if (kind === 'Location') {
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
    const parts = ingredients(v.recipe, c.products, item!);
    const [previous] = await tx.$queryRaw<
      { payload: Prisma.JsonObject }[]
    >`select payload from sku_operations where property_id=${p} and kind='profile' and payload->>'item'=${item} order by created desc limit 1`;
    const consume = v.mode === 'On sale';
    const yieldQty = units(v.yield);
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
      v.parts = JSON.stringify(ingredients(v.recipe, c.products, item!));
    }
    if (kind === 'Deposit')
      check(money(v.cost) * units(v.qty) <= 2147483647, 'Deposit exceeds limit.');
    if (kind === 'Purchase') await budgetCheck(tx, p, c, v, source!, '');
    if (kind === 'Transfer') check(source !== d.destination, 'Choose another destination.');
    if (kind === 'Count') {
      const b = await balance(tx, p, item!, source!);
      v.startRevision = String(b.revision);
    }
    d.state = kind === 'Count' ? 'Counting' : 'Requested';
  }
  await tx.$executeRaw`insert into store_documents(id,property_id,kind,state,item,source,destination,author,data) values(${d.id},${p},${kind},${d.state},${d.item},${source},${d.destination},${author},${JSON.stringify(v)}::jsonb)`;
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
    const id = await move(n, tag);
    await tx.$executeRaw`update store_costs set price=${unitCost} where movement=(select id from stock_movements where "propertyId"=${p} and "eventKey"=${key})`;
    await tx.$executeRaw`insert into sku_lots(property_id,balance_id,receipt,lot,expires,remaining,unit_cost) values(${p},${id},${d.id},${lot},${expires || null}::date,${n},${unitCost})`;
  }
  if (b.action === 'Reject' || b.action === 'Cancel') {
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
        where: { id: item, propertyId: p, costPriceMinor: null },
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
    if (kind === 'Loss' || kind === 'Return' || kind === 'Adjustment') {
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
      b.action === 'Counted' && Math.abs(variance) > Number(c.policy?.threshold ?? 0)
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
    >`select id from store_documents where property_id=${p} and kind='Purchase' and data->>'supplier'=${v.supplier} and upper(data->>'invoice')=upper(${x.invoice}) limit 1`;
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
        raw?.stockTracked && raw.stockUnit === part.unit && raw.costPriceMinor != null,
        'Check ingredient stock units and costs.',
      );
      const qty = units(v.qty) * part.quantity;
      cost += qty * raw.costPriceMinor;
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
export async function storeWrite(
  db: PrismaClient,
  p: string,
  user: StaffUserData,
  grant: boolean,
  b: Command,
) {
  return db.$transaction(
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
      let d: Doc;
      if (!b.id) {
        if (!c.forms.includes(b.action)) throw new ForbiddenException();
        validateFields(formKeys(c, b.action), b.values, c);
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
        await openDoc(tx, p, c, d);
      } else {
        const [target] = await tx.$queryRaw<
          Doc[]
        >`select *, 'ST-'||number as ref from store_documents where id=${b.id} and property_id=${p} for update`;
        if (!target || !visible(c, target)) throw new NotFoundException();
        if (b.revision !== target.revision) stale();
        if (!allowed(c, target, user.id).includes(b.action)) throw new ForbiddenException();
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
          after: { request: b.request, kind: d.kind, state: d.state },
        },
      });
      return { id: d.id, state: d.state };
    },
    { timeout: 20000 },
  );
}

export async function requireDirectAllowed(tx: Tx, p: string) {
  const [r] = await tx.$queryRaw<
    { review: string }[]
  >`select data->>'review' review from store_documents where property_id=${p} and kind='Policy' order by created desc limit 1`;
  if (r?.review === 'Require reviewed documents')
    throw new ConflictException('Use Store & Inventory to submit this change for approval.');
}
export async function storeRead(db: PrismaClient, p: string, user: StaffUserData, grant: boolean) {
  const c = await context(db, p, user, grant);
  const names = new Map(c.locations.map((o) => [o.id, o.name]));
  for (const d of c.list) names.set('transit:' + d.id, 'In transit · ' + d.ref);
  const location = (id: string | null) => (id ? names.get(id) || 'Inactive location' : '');
  const costing = c.admin || c.accounts;
  const itemMap = new Map(c.products.map((i) => [i.id, i]));
  const namesByItem = new Map(c.options.item.map((i) => [i.id, i.name]));
  const product = (id: string | null) => (id ? namesByItem.get(id) || '' : '');
  const risk = +(c.policy?.notice || 24);
  const documents = c.list.filter((d) => visible(c, d));
  const history = await db.$queryRaw<
    { document: string; action: string; name: string; created: Date; info: Values }[]
  >`select a.document,a.payload->>'action' action,u.name,a.created,a.payload->'values' info from store_actions a join users u on u.id=a.actor where a.property_id=${p} and a.document=any(${documents.map((d) => d.id)}::text[]) order by a.created`;
  const active = new Set(['Counting', 'Recount']);
  const records = documents.map((d) => {
    const blind = active.has(d.state);
    const data = Object.fromEntries(
      Object.entries(d.data)
        .filter(
          ([k]) =>
            ![
              'parts',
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
      open: !terminal.includes(d.state),
      late:
        !terminal.includes(d.state) &&
        (Date.now() - d.updated.getTime() > risk * 3600000 ||
          (!!d.data.due && d.data.due < c.today)),
      actions: allowed(c, d, user.id).map((action) => ({
        action,
        label: commandNames[action] || action,
        fields: actions[action].map((k) => field(k, c.options)),
      })),
    };
  });
  const balances = await db.stockBalance.findMany({
    where: { propertyId: p, ...(c.scope ? { locationKey: { in: [...c.scope] } } : {}) },
    orderBy: { updatedAt: 'desc' },
  });
  const lots = await db.$queryRaw<
    {
      balance_id: string;
      lot: string;
      remaining: number;
      expires: string;
      unit_cost: number;
      age: number;
    }[]
  >`select balance_id,lot,remaining,expires::text,unit_cost,(${c.today}::date-created::date)::int age from sku_lots where property_id=${p} and remaining>0 order by expires nulls last`;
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
  const demand = await db.$queryRaw<
    { id: string; units: number; waste: number; counted: number }[]
  >`select "balanceId" id, -sum(case when kind in ('fulfill','production_use') then quantity else 0 end)::int units,-sum(case when kind='waste' then quantity else 0 end)::int waste,sum(case when kind='count' then quantity else 0 end)::int counted from stock_movements where "propertyId"=${p} and "createdAt">=now()-interval '30 days' group by 1`;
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
    const left = b.onHand - b.reserved - expired;
    const low = !b.locationKey.startsWith('transit:') && left <= (rule?.minimum ?? 0);
    const rate = demand.find((r) => r.id === b.id);
    const loose = Math.max(0, b.onHand - here.reduce((sum, l) => sum + l.remaining, 0));
    const value =
      i.costPriceMinor == null && loose
        ? null
        : loose * (i.costPriceMinor ?? 0) +
          here.reduce((sum, l) => sum + l.unit_cost * l.remaining, 0);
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
        `${l.lot} · ${l.remaining} left · ${l.age} days old · ${l.expires || 'No expiry'}` +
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
        if (ingredient?.costPriceMinor == null || (part.unit && part.unit !== ingredient.stockUnit))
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
    >`select m."menuItemId" id,o."outletId" outlet,sum(i.quantity)::text portions,sum(i."linePriceMinor")::text amount,case when count(c.line_id)=count(*) then sum(c.unit_cost::bigint*i.quantity)::text end cost from order_items i join orders o on o.id=i."orderId" join outlet_menu_items m on m.id=i."outletMenuItemId" left join sku_sale_cost c on c.line_id=i.id where o."propertyId"=${p} and o.currency=${c.property.baseCurrency} and o."placedAt">=now()-interval '30 days' and o.status in ('completed','delivered','closed') and not o."isSynthetic" and i.status not in ('voided','cancelled') group by 1,2`;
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
  return {
    property: c.property.name,
    today: c.today,
    currency: c.property.baseCurrency,
    valuation: costing ? cash(valuation) : null,
    missing: costing ? missing : 0,
    forms: c.forms.map((action) => ({
      action,
      label: commandNames[action] || action,
      fields: formKeys(c, action).map((k) => field(k, c.options)),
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
