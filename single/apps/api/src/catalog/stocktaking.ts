import { fifoAt, valueFifo } from './fifo.js';
import { isDeepStrictEqual } from 'node:util';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { consumeAdminAction } from '../auth/super-admin-action.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { configureTransactions, transactionEdit } from '../manager/transaction-policy.js';
import { movement } from './stores.js';

type Tx = Prisma.TransactionClient;
const id = z.uuid(),
  short = z.string().trim().min(1).max(120),
  note = z.string().trim().max(600).default(''),
  qty = z.number().int().min(0).max(1e9),
  day = z.iso.date();
const roles = [
  'stock_keeper',
  'accountant',
  'hotel_manager',
  'property_admin',
  'director',
  'group_admin',
];
const processes = ['Annual', 'Count', 'Issue', 'Loss', 'Transfer', 'Receipt', 'Assets'] as const;
const rule = z.object({
  email: z.boolean().optional(),
  process: z.enum(processes),
  location: z.string().max(50).default(''),
  from: qty.default(0),
  mode: z.enum(['None', 'Self', 'Single', 'Sequential', 'Parallel', 'Any', 'Minimum', 'Executive']),
  steps: z.array(short).max(12),
  minimum: z.number().int().min(1).max(12).default(1),
  delegate: id.optional(),
  forStep: short.optional(),
  until: day.optional(),
});
type Rule = z.infer<typeof rule>;
const product = z.object({
  sku: short,
  name: short,
  unit: short,
  category: short,
  pack: qty.min(1),
  cost: qty,
  barcode: note,
  supplier: note,
  minimum: qty.default(0),
  expiry: day.optional(),
  image: z.string().url().startsWith('https://').max(500).optional(),
});
const asset = z.object({
  tag: short,
  name: short,
  serial: note,
  custodian: short,
  room: note,
  condition: short,
  cost: qty,
  acquired: day,
  years: qty.min(1),
  template: note,
});
const count = z.object({
  key: short,
  packs: z.number().min(0).max(1e9),
  loose: qty,
  damaged: qty.default(0),
  expired: qty.default(0),
  at: z.iso.datetime(),
  comment: note,
  evidence: note,
});
const draft = z.object({
  valuation: z.enum(['Weighted average', 'FIFO']).default('Weighted average'),
  title: short,
  type: z.enum([
    'Annual',
    'Opening',
    'Daily',
    'Shift',
    'Monthly',
    'Quarterly',
    'Surprise',
    'Emergency',
    'Single',
    'Issue',
    'Loss',
    'Transfer',
    'Receipt',
    'Assets',
  ]),
  locations: z.array(short).min(1).max(200),
  cutoff: z.iso.datetime(),
  instructions: note,
  officers: z.array(id).max(100),
  item: id.optional(),
  destination: short.optional(),
  units: qty.optional(),
  room: note,
  reference: note,
});
const command = z.object({
  action: z.enum([
    'Location',
    'Catalogue',
    'Asset',
    'Settings',
    'Start',
    'Count',
    'Recount',
    'Submit',
    'Sign',
    'Override',
    'Return',
    'Cancel',
    'Reopen',
    'Pause',
    'Resume',
    'Cost',
    'Include',
  ]),
  version: qty,
  document: short.default('new'),
  reason: note,
  location: short.optional(),
  name: short.optional(),
  custodian: id.optional(),
  products: z.array(product).min(1).max(500).optional(),
  asset: asset.optional(),
  rules: z.array(rule).max(100).optional(),
  draft: draft.optional(),
  counts: z.array(count).min(1).max(1000).optional(),
  key: short.optional(),
  costs: z
    .array(z.object({ key: short, cost: qty.min(1) }))
    .min(1)
    .max(1000)
    .optional(),
  cost: qty.optional(),
  method: z.enum(['Weighted average', 'Specific', 'Opening']).optional(),
  step: short.optional(),
});
type Cmd = z.infer<typeof command>;
type Entry = z.infer<typeof count> & {
  actor: string;
  by: string;
  book: number;
  physical: number;
  delta: number;
};
type Line = {
  key: string;
  location: string;
  item: string;
  sku: string;
  name: string;
  pack: number;
  unit: string;
  cost: number;
  method: string;
  fifo?: ReturnType<typeof valueFifo>;
  opening?: number;
  purchase?: number;
  barcode: string;
  count?: Entry;
  recount?: Entry;
  closing?: number;
  book?: number;
  adjustment?: number;
  asset?: z.infer<typeof asset>;
  net?: number;
};
type Doc = z.infer<typeof draft> & {
  process: (typeof processes)[number];
  author: string;
  started: string;
  state: string;
  lines: Line[];
  policy?: Rule;
  signatures: { actor: string; name: string; step: string; at: string; reason: string }[];
  total?: number;
  variance?: number;
  exception?: string;
  hash?: string;
  posted?: string;
  prior?: string;
};
type Row = { document: string; version: number; kind: string; body: Doc };
const defaults: Rule[] = processes.map((process) => ({
  process,
  location: '',
  from: 0,
  mode: 'Sequential',
  steps:
    process === 'Annual'
      ? ['stock_keeper', 'accountant', 'hotel_manager']
      : ['accountant', 'hotel_manager'],
  minimum: 1,
}));
function check(value: unknown, msg: string): asserts value {
  if (!value) throw new BadRequestException(msg);
}
function permit(value: unknown): asserts value {
  if (!value) throw new ForbiddenException('This action needs an authorized hotel assignment.');
}
function required<T>(v: T | undefined): T {
  check(v !== undefined, 'Required value missing');
  return v;
}
const final = (l: Line) => l.recount ?? l.count;
const terminal = (d: Doc) => ['Posted', 'Cancelled'].includes(d.state);
const unique = (a: string[]) => a.length === new Set(a).size;
const now = () => new Date().toISOString();
const wat = (s: string) => new Date(Date.parse(s) + 3600000).toISOString().slice(0, 10);
async function journal(
  tx: Tx,
  p: string,
  a: StaffUserData,
  b: Cmd,
  doc: string,
  kind: string,
  body: unknown,
  version: number,
) {
  if (version !== b.version)
    throw new ConflictException('New revision available. Refresh and review before saving.');
  await tx.$executeRaw`insert into hotel_count_history(property_id,document,version,kind,action,actor,actor_name,reason,body) values(${p},${doc},${version + 1},${kind},${b.action},${a.id},${a.name},${b.reason},${JSON.stringify(body)}::jsonb)`;
  await tx.auditLog.create({
    data: {
      actorId: a.id,
      propertyId: p,
      actorType: 'staff',
      targetType: 'stocktaking',
      targetId: doc,
      action: 'stocktaking.' + b.action,
      reason: b.reason,
      after: { version: version + 1, kind },
    },
  });
  return { document: doc, version: version + 1 };
}
async function expected(tx: Tx, p: string, l: Line, at: string) {
  if (l.asset) return 1;
  const [r] = await tx.$queryRaw<
    { n: number }[]
  >`select (b."onHand"-coalesce((select sum(quantity) from stock_movements where "balanceId"=b.id and "propertyId"=${p} and "createdAt">${new Date(at)}),0))::int n from stock_balances b where b.id=${l.key} and b."propertyId"=${p} for update`;
  return required(r).n;
}
function assetLine(x: z.infer<typeof asset> & { id: string; location: string }, at: string): Line {
  const age = Math.max(0, (Date.parse(at) - Date.parse(x.acquired)) / 31557600000);
  return {
    asset: x,
    key: x.id,
    item: x.id,
    name: x.name,
    sku: x.tag,
    location: x.location,
    unit: 'asset',
    pack: 1,
    cost: x.cost,
    net: Math.max(0, Math.round(x.cost * (1 - age / x.years))),
    method: 'Straight line',
    barcode: x.tag,
  };
}
async function run(tx: Tx, p: string, a: StaffUserData, b?: Cmd) {
  permit(
    !a.lockedStation &&
      !a.mcpGrantId &&
      a.roles.some((r) => r.propertyId === p && !r.outletId && roles.includes(r.role)),
  );
  permit(a.familyId);
  if (b) await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p},319))`;
  const staff = (
    await tx.roleAssignment.findMany({
      where: { propertyId: p, outletId: null, user: { status: 'active' }, role: { in: roles } },
      select: {
        userId: true,
        role: true,
        scope: true,
        user: { select: { name: true, jobTitle: true } },
      },
    })
  )
    .filter(
      (r) =>
        r.scope !== 'unassigned' &&
        !(r.role === 'hotel_manager' && /\bsupervisor\b/i.test(r.user.jobTitle || '')) &&
        (r.role !== 'director' || r.scope === 'property'),
    )
    .map((r) => ({ id: r.userId, role: r.role, name: r.user.name }));
  const mine = staff.filter((r) => r.id === a.id).map((r) => r.role);
  permit(mine.length);
  const exec = mine.some((r) => ['director', 'group_admin'].includes(r)),
    manage = exec || mine.includes('property_admin'),
    setup = manage || mine.includes('stock_keeper'),
    finance = manage || mine.includes('accountant');
  if (b && exec) permit(consumeAdminAction(a));
  const locations = await tx.$queryRaw<
    { id: string; name: string }[]
  >`select id,name from store_locations where property_id=${p} union all select id,"nameI18n"->>'en' from outlets where "propertyId"=${p} and status='active' union all select 'shared','Shared stock' order by name`;
  const valid = (loc: string) => locations.some((i) => i.id === loc);
  const rooms = (await tx.room.findMany({ where: { propertyId: p }, select: { number: true } }))
    .map((r) => r.number)
    .sort();
  const rows = await tx.$queryRaw<
    Row[]
  >`select distinct on (document) document,version,kind,body from hotel_count_history where property_id=${p} order by document,version desc`;
  const docs = rows.filter((r) => r.kind === 'Session');
  const current = rows.find((r) => r.document === 'policy');
  const rules = (current?.body as unknown as Rule[]) ?? defaults;
  const assets = rows
    .filter((r) => r.kind === 'Asset')
    .map((r) => r.body as unknown as z.infer<typeof asset> & { location: string; id: string });
  const items = await tx.$queryRaw<
    Line[]
  >`select b.id as key,b."locationKey" as location,i.id as item,i.sku,i."baseNameI18n"->>'en' as name,i."stockUnit" as unit,coalesce(round(j.average,6),i."costPriceMinor",0)::float8 as cost,case when j.average is null then 'Catalogue' else 'Weighted average' end as method,coalesce(i."sourceData"->'stockCentre'->>'barcode','') as barcode,coalesce((i."sourceData"->'stockCentre'->>'pack')::int,1) as pack from stock_balances b join menu_items i on i.id=b."menuItemId" and i."propertyId"=b."propertyId" left join lateral (select average from store_journal where property_id=b."propertyId" and location=b."locationKey" and item=i.id order by seq desc limit 1) j on true where b."propertyId"=${p} and (i."baseNameI18n"->>'en')!~* '(^Shisha$|[0-9] Shot\\))' order by name,b.id`;
  const history =
    await tx.$queryRaw`select document,version,action,actor_name,recorded,reason,case when kind='Policy' then body end as rules from hotel_count_history where property_id=${p} order by recorded desc limit 500`;
  if (!b) {
    const pauses =
      await tx.$queryRaw`select location,until_at from hotel_count_pause where property_id=${p} and until_at>now()`;
    const hotel = await tx.property.findUniqueOrThrow({
      where: { id: p },
      select: { name: true, baseCurrency: true, timeZone: true },
    });
    for (const { body: d } of docs)
      if (d.state === 'Counting')
        for (const l of d.lines) {
          delete l.book;
          delete l.fifo;
          delete l.adjustment;
          delete l.closing;
          Object.assign(l, { needsRecount: Boolean(l.count?.delta && !l.recount) });
          for (const e of [l.count, l.recount])
            if (e)
              Object.assign(e, {
                physical: undefined,
                book: undefined,
                delta: undefined,
                loose: undefined,
                packs: undefined,
                comment: undefined,
                evidence: undefined,
                damaged: undefined,
                expired: undefined,
              });
        }
    const transactions = exec ? await configureTransactions(tx, p, a.id) : undefined;
    return {
      transactions,
      hotel,
      locations,
      rooms,
      staff,
      mine,
      exec,
      manage,
      setup,
      finance,
      items,
      assets,
      docs,
      rules,
      version: current?.version ?? 0,
      history,
      pauses,
      custodians: rows.filter((r) => r.kind === 'Location').map((r) => r.body),
    };
  }
  const save = (doc: string, kind: string, data: unknown, v = 0) =>
    journal(tx, p, a, b, doc, kind, data, v);
  const active = (u: string) => staff.some((s) => s.id === u);
  const reason = () =>
    check(b.reason.length >= 6, 'Enter a reason or signed declaration of at least six characters.');
  if (b.action === 'Settings') {
    permit(exec);
    reason();
    const list = required(b.rules);
    check(unique(list.map((r) => [r.process, r.location, r.from].join(':'))), 'Duplicate rule');
    for (const r of list) {
      check(!r.location || valid(r.location), 'Unknown location');
      check(
        unique(r.steps) && r.steps.every((s) => roles.includes(s) || active(s)),
        'Unknown or repeated approver',
      );
      check(
        ['None', 'Self', 'Executive'].includes(r.mode) || r.steps.length > 0,
        'Choose approvers',
      );
      check(r.mode !== 'Minimum' || r.minimum <= r.steps.length, 'Quorum exceeds approvers');
      check(r.mode !== 'Single' || r.steps.length === 1, 'Select exactly one approver');
      if (r.delegate)
        check(
          active(r.delegate) &&
            r.forStep &&
            r.steps.includes(r.forStep) &&
            r.until &&
            r.until >= wat(now()),
          'Check the delegate, step and end date',
        );
    }
    return save('policy', 'Policy', list, current?.version ?? 0);
  }
  if (b.action === 'Location') {
    permit(setup);
    const name = required(b.name),
      loc = randomUUID();
    check(
      !locations.some((l) => l.name.toLowerCase() === name.toLowerCase()),
      'Location already exists',
    );
    check(!b.custodian || active(b.custodian), 'Invalid custodian');
    await tx.$executeRaw`insert into store_locations(id,property_id,name,kind) values(${loc},${p},${name},'Department')`;
    return save(loc, 'Location', { name, custodian: b.custodian, id: loc });
  }
  if (b.action === 'Catalogue' || b.action === 'Asset') {
    permit(setup);
    const loc = required(b.location);
    check(valid(loc), 'Select a stock location');
    const doc = randomUUID();
    if (b.action === 'Asset') {
      const x = required(b.asset);
      check(
        !assets.some(
          (r) => r.tag.toLowerCase() === x.tag.toLowerCase() || (x.serial && x.serial === r.serial),
        ),
        'Duplicate tag or serial',
      );
      check(!x.room || rooms.includes(x.room), 'Select a hotel room');
      check(x.acquired <= wat(now()), 'Check purchase date');
      return save(doc, 'Asset', { ...x, location: loc, id: doc });
    }
    for (const x of required(b.products)) {
      const sku = x.sku.toUpperCase();
      let i = await tx.menuItem.findFirst({
        where: { propertyId: p, sku: { equals: sku, mode: 'insensitive' } },
      });
      if (!i) {
        const clash =
          await tx.$queryRaw`select id from menu_items where "propertyId"=${p} and (lower("baseNameI18n"->>'en')=lower(${x.name}) or (${x.barcode}<>'' and "sourceData"->'stockCentre'->>'barcode'=${x.barcode})) limit 1`;
        check(!(clash as unknown[]).length, 'Duplicate name or barcode for ' + sku);
        i = await tx.menuItem.create({
          data: {
            propertyId: p,
            sku,
            isActive: false,
            stockTracked: true,
            baseNameI18n: { en: x.name },
            baseDescI18n: {},
            stockUnit: x.unit,
            costPriceMinor: x.cost || null,
            sourceData: { stockCentre: x },
            allergenTags: [],
            dietaryTags: [],
          },
        });
      } else
        check(
          (i.baseNameI18n as { en: string }).en === x.name && i.stockUnit === x.unit,
          'Existing SKU has a different name or unit',
        );
      check(
        !(await tx.stockBalance.findFirst({ where: { menuItemId: i.id, locationKey: loc } })),
        'Already registered here. ' + sku,
      );
      await tx.stockBalance.create({ data: { propertyId: p, menuItemId: i.id, locationKey: loc } });
    }
    return save(doc, 'Catalogue', { location: loc, products: b.products });
  }
  const existing = docs.find((r) => r.document === b.document);
  if (b.action === 'Start' || b.action === 'Reopen') {
    permit(setup);
    const prior = b.action === 'Reopen' ? required(existing) : undefined;
    if (prior) {
      permit(exec);
      reason();
      check(
        prior.body.state === 'Posted' &&
          ['Annual', 'Count', 'Assets'].includes(prior.body.process) &&
          !docs.some((r) => r.body.prior === prior.document && r.body.state !== 'Cancelled'),
        'Only the latest posted count can be reopened',
      );
    }
    const q = prior ? draft.parse(prior.body) : required(b.draft);
    check(
      unique(q.locations) && q.locations.every(valid) && q.officers.every(active),
      'Check locations and officers',
    );
    check(!q.room || rooms.includes(q.room), 'Unknown room');
    const process: Doc['process'] = processes.find((k) => k === q.type) ?? 'Count';
    const inventory = ['Annual', 'Count', 'Assets'].includes(process);
    if (inventory) {
      const conflict = await tx.$queryRaw<
        unknown[]
      >`select 1 from store_sessions where property_id=${p} and location=any(${q.locations}::text[]) and closed_at is null limit 1`;
      check(!conflict.length, 'A store count is still open at this location');
    }
    if (inventory)
      check(
        !docs.some(
          (r) =>
            !terminal(r.body) &&
            ['Annual', 'Count', 'Assets'].includes(r.body.process) &&
            r.body.locations.some((l) => q.locations.includes(l)),
        ),
        'An active count covers this location',
      );
    if (process === 'Annual') {
      check(
        q.cutoff.endsWith('-12-31T22:59:59.999Z') && !q.room,
        'Use 31 December, 23:59:59 WAT for all rooms',
      );
      if (!prior)
        check(
          !docs.some(
            (r) =>
              r.body.process === 'Annual' &&
              r.body.cutoff === q.cutoff &&
              r.body.state !== 'Cancelled' &&
              r.body.locations.some((l) => q.locations.includes(l)),
          ),
          'Annual period exists. Use the audited reopen action.',
        );
    }
    if (!inventory) {
      check(
        q.locations.length === 1 && q.item && q.units && q.reference,
        'Select one item, quantity and source reference',
      );
      check(
        !docs.some(
          (r) =>
            r.body.process === process &&
            r.body.reference === q.reference &&
            r.body.state !== 'Cancelled',
        ),
        'Reference already used',
      );
      if (process === 'Transfer')
        check(
          q.destination && valid(q.destination) && !q.locations.includes(q.destination),
          'Check destination',
        );
    }
    const lines: Line[] =
      process === 'Assets'
        ? []
        : items.filter(
            (l) =>
              q.locations.includes(l.location) &&
              ((inventory && q.type !== 'Single') || l.item === q.item),
          );
    if (process === 'Assets' || process === 'Annual')
      for (const x of assets.filter(
        (r) => q.locations.includes(r.location) && (!q.room || r.room === q.room),
      )) {
        lines.push(assetLine(x, q.cutoff));
      }
    check(
      lines.length && q.locations.every((loc) => lines.some((l) => l.location === loc)),
      'Register stock or assets at each selected location first',
    );
    const d: Doc = {
      ...q,
      process,
      author: a.id,
      started: now(),
      state: 'Counting',
      lines,
      signatures: [],
      prior: prior?.document,
    };
    return save(randomUUID(), 'Session', d);
  }
  const { document: doc, body: d, version } = required(existing);
  const inventory = ['Annual', 'Count', 'Assets'].includes(d.process);
  const fifo =
    d.valuation === 'FIFO' && ['Submit', 'Sign', 'Override'].includes(b.action)
      ? await fifoAt(
          tx,
          p,
          d.lines.filter((l) => !l.asset).map((l) => l.item),
          inventory ? new Date(d.cutoff) : new Date(),
        )
      : null;
  const calculateFifo = async (l: Line, book: number) => {
    const layers = fifo?.get(l.key) ?? [];
    const explicit = l.opening ?? l.purchase;
    return valueFifo(
      layers,
      book,
      required(l.adjustment),
      explicit,
      l.purchase ?? l.opening ?? (l.method === 'Catalogue' ? l.cost : undefined),
      inventory,
    );
  };
  const counting = d.state === 'Counting',
    review = d.state === 'Review';
  const officer = !d.officers.length || d.officers.includes(a.id) || manage;
  const release = () =>
    tx.$executeRaw`delete from hotel_count_pause where property_id=${p} and document=${doc}`;
  const stamp = (step: string) =>
    d.signatures.push({ actor: a.id, name: a.name, step, reason: b.reason, at: now() });
  check(!terminal(d), 'Locked record');
  if (b.action === 'Pause' || b.action === 'Resume') {
    permit(manage && inventory && counting);
    reason();
    await release();
    if (b.action === 'Pause')
      for (const loc of d.locations)
        await tx.$executeRaw`insert into hotel_count_pause values(${p},${loc},${doc},now()+interval '10 minutes') on conflict(property_id,location) do update set document=excluded.document,until_at=excluded.until_at`;
  } else if (b.action === 'Cancel') {
    permit(manage || (a.id === d.author && counting));
    reason();
    await release();
    d.state = 'Cancelled';
  } else if (b.action === 'Include') {
    permit(setup && inventory && counting && d.process !== 'Assets');
    const asset = assets.find((x) => x.id === b.key && d.locations.includes(x.location));
    const l =
      asset && d.process === 'Annual'
        ? assetLine(asset, d.cutoff)
        : required(items.find((i) => i.key === b.key && d.locations.includes(i.location)));
    check(!d.lines.some((r) => r.key === l.key), 'Already included');
    d.lines.push(l);
  } else if (b.action === 'Cost') {
    permit(finance && counting);
    reason();
    const changes = b.costs ?? [{ key: required(b.key), cost: required(b.cost) }];
    check(unique(changes.map((i) => i.key)), 'Repeated cost line');
    for (const change of changes) {
      const l = required(d.lines.find((i) => i.key === change.key && !i.asset));
      if (b.method === 'Opening') l.opening = change.cost;
      else l.purchase = change.cost;
      l.cost = change.cost;
      check(l.cost > 0, 'Enter a positive amount');
      l.method = required(b.method);
    }
  } else if (b.action === 'Count' || b.action === 'Recount') {
    permit(counting && inventory && officer);
    const entries = required(b.counts);
    check(unique(entries.map((r) => r.key)), 'Repeated line');
    for (const e of entries) {
      const l = required(d.lines.find((i) => i.key === e.key));
      const raw = e.packs * l.pack + e.loose,
        physical = Math.round(raw);
      check(Math.abs(raw - physical) < 1e-7, 'Fractions must convert to whole base units');
      check(
        physical <= 1e9 && e.damaged + e.expired <= physical && (!l.asset || physical <= 1),
        'Include damaged and expired stock in the physical total.',
      );
      check(
        Date.parse(e.at) >= Date.parse(d.started) && Date.parse(e.at) <= Date.now() + 5000,
        'Check count time and device clock',
      );
      const book = await expected(tx, p, l, e.at);
      const value = { ...e, actor: a.id, by: a.name, physical, book, delta: physical - book };
      if (b.action === 'Recount') {
        check(
          l.count && l.count.actor !== a.id && e.comment.length >= 3 && e.at >= l.count.at,
          'Independent recount and investigation note required',
        );
        l.recount = value;
      } else {
        check(!l.count, 'Original count is locked. Use independent recount.');
        l.count = value;
      }
    }
  } else if (b.action === 'Return') {
    permit(review && (manage || finance || mine.includes('hotel_manager')));
    reason();
    d.state = 'Counting';
    d.signatures = [];
    delete d.policy;
    delete d.total;
    delete d.variance;
  } else {
    reason();
    const direct = b.action === 'Override';
    if (direct) permit(exec);
    if (counting) {
      check(b.action === 'Submit' || direct, 'Submit this count before signing');
      permit(setup || (officer && d.officers.includes(a.id)));
      if (inventory) {
        check(Date.parse(d.cutoff) <= Date.now(), 'Wait for the cutoff before submission');
        check(
          d.lines.every((l) => final(l)),
          'Complete all blank counts including zero stock',
        );
        check(
          d.lines.every((l) => !l.count?.delta || l.recount) || direct,
          'Investigate and independently recount every discrepancy',
        );
        if (d.process === 'Annual')
          check(
            assets.every(
              (i) => !d.locations.includes(i.location) || d.lines.some((l) => l.key === i.id),
            ) &&
              items.every(
                (i) => !d.locations.includes(i.location) || d.lines.some((l) => l.key === i.key),
              ),
            'Include newly registered stock before submitting',
          );
      }
      let value = 0,
        variance = 0,
        missing = false;
      for (const l of d.lines) {
        const e = final(l);
        l.adjustment = inventory
          ? required(e).delta
          : (d.process === 'Receipt' ? 1 : -1) * required(d.units);
        if (inventory) {
          check(
            (await expected(tx, p, l, required(e).at)) === e!.book,
            'Ledger changed. Recount this line.',
          );
          l.book = await expected(tx, p, l, d.cutoff);
          if (d.prior) {
            const [posted] = await tx.$queryRaw<
              { delta: number }[]
            >`select coalesce(sum(quantity),0)::int delta from stock_movements where "propertyId"=${p} and "balanceId"=${l.key} and "eventKey"=any(${docs.filter((r) => r.body.state === 'Posted' && r.body.type === d.type && r.body.cutoff === d.cutoff).map((r) => 'cert:' + r.document + ':' + l.key)}::text[])`;
            l.book += posted.delta;
          }
          l.closing = l.book + l.adjustment;
          check(l.closing >= 0, 'Negative cutoff quantity. Check movements and recount.');
        }
        if (fifo && !l.asset) {
          const result = await calculateFifo(l, l.book ?? (await expected(tx, p, l, now())));
          l.fifo = result;
          value += result.amount;
          variance += result.variance;
          if (result.missing) missing = true;
          continue;
        }
        const cost = l.net ?? l.cost;
        if (!l.cost && ((l.closing ?? 0) || l.adjustment)) missing = true;
        value += Math.round((l.closing ?? Math.abs(l.adjustment)) * cost);
        variance += Math.round(Math.abs(l.adjustment) * cost);
      }
      check(Number.isSafeInteger(value) && Number.isSafeInteger(variance), 'Amount too large');
      check(
        !missing || direct,
        'Missing unit cost. Finance must supply a cost or an executive must sign an exception.',
      );
      if (missing) d.exception = 'Unvalued stock excluded from totals. ' + b.reason;
      d.total = value;
      d.variance = variance;
      const matches = rules.filter(
        (r) =>
          r.process === d.process &&
          r.from * 100 <= variance &&
          (!r.location || d.locations.includes(r.location)),
      );
      const local = matches.filter((r) => r.location);
      check(
        direct ||
          (new Set(local.map((r) => r.location)).size <= 1 &&
            (!local.length || d.locations.length === 1)),
        'Different department rules. Submit separate counts or use executive certification.',
      );
      d.policy =
        (local.length ? local : matches).sort((x, y) => y.from - x.from)[0] ??
        required(defaults.find((r) => r.process === d.process));
      d.state = 'Review';
      await release();
      if (!direct && ['Self', 'None'].includes(d.policy.mode)) {
        stamp(d.policy.mode === 'Self' ? 'Self certification' : 'Submitted • no approval required');
        d.state = 'Approved';
      }
    } else check(review && (b.action === 'Sign' || direct), 'Invalid action');
    if (direct) {
      stamp(mine.includes('director') ? 'Director • MFA' : 'Super Admin • MFA');
      d.state = 'Approved';
    } else if (b.action === 'Sign') {
      const rule = required(d.policy),
        step = required(b.step);
      const remaining = rule.steps.filter((s) => !d.signatures.some((r) => r.step === s));
      permit(
        rule.mode !== 'Executive' &&
          remaining.includes(step) &&
          !d.signatures.some((r) => r.actor === a.id),
      );
      permit(
        step === a.id ||
          mine.includes(step) ||
          (rule.forStep === step && rule.delegate === a.id && required(rule.until) >= wat(now())),
      );
      permit(rule.mode !== 'Sequential' || step === remaining[0]);
      permit(
        ![d.author, ...d.lines.flatMap((l) => [l.count?.actor, l.recount?.actor])].includes(a.id) ||
          (step === 'stock_keeper' && inventory),
      );
      stamp(step);
      if (
        ['Single', 'Any'].includes(rule.mode) ||
        remaining.length === 1 ||
        (rule.mode === 'Minimum' && d.signatures.length >= rule.minimum)
      )
        d.state = 'Approved';
    }
  }
  if (d.state === 'Approved') {
    if (inventory)
      check(
        !(
          await tx.$queryRaw<
            unknown[]
          >`select 1 from store_sessions where property_id=${p} and location=any(${d.locations}::text[]) and closed_at is null limit 1`
        ).length,
        'Resolve the overlapping store count first',
      );
    for (const l of d.lines) {
      if (l.asset) continue;
      const amount = required(l.adjustment);
      if (inventory && !d.prior)
        check(
          (await expected(tx, p, l, d.cutoff)) === l.book,
          'Cutoff changed. Return for review.',
        );
      if (fifo) {
        const current = await calculateFifo(l, l.book ?? (await expected(tx, p, l, now())));
        check(
          isDeepStrictEqual(current, l.fifo),
          'FIFO receipts changed. Return for review before signing.',
        );
      }
      if (!amount) continue;
      await tx.$queryRaw`select set_config('hotelqr.unit_price',${l.fifo && amount > 0 ? String(l.fifo.changed[0]?.cost ?? 0) : l.cost ? String(l.cost) : ''},true)`;
      const kind =
        (
          {
            Receipt: 'receive',
            Transfer: 'transfer',
            Loss: 'waste',
            Issue: 'department_issue',
          } as Record<string, string>
        )[d.process] ?? 'count';
      await movement(
        tx,
        p,
        a.id,
        l.item,
        l.location,
        amount,
        kind,
        'cert:' + doc + ':' + l.key,
        d.title + ' • ' + b.reason,
        d.process === 'Transfer' ? d.destination : undefined,
      );
    }
    d.state = 'Posted';
    d.posted = now();
    d.hash = createHash('sha256').update(JSON.stringify({ p, doc, d })).digest('hex');
  }
  const result = await save(doc, 'Session', d, version);
  if (d.policy?.email && ['Review', 'Posted'].includes(d.state)) {
    const pending = d.policy.steps.filter((s) => !d.signatures.some((r) => r.step === s));
    const target = d.policy.mode === 'Sequential' ? pending.slice(0, 1) : pending;
    for (const recipient of new Set(
      staff
        .filter((s) =>
          d.state === 'Posted'
            ? s.id === d.author
            : target.includes(s.role) ||
              target.includes(s.id) ||
              (s.id === d.policy?.delegate && (d.policy.until ?? '') >= wat(now())),
        )
        .map((s) => s.id),
    )) {
      await tx.$executeRaw`insert into hotel_count_mail(property_id,document,version,recipient) values(${p},${doc},${result.version},${recipient})`;
    }
  }
  return result;
}
@Controller('api/v1/staff/stocktaking/:property')
@UseGuards(JwtAuthGuard)
export class StocktakingController {
  constructor(private readonly db: PrismaClient) {}
  @Get('fifo')
  @Header('Cache-Control', 'no-store')
  async valuation(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    permit(
      !a.lockedStation &&
        !a.mcpGrantId &&
        a.familyId &&
        a.roles.some((r) => r.propertyId === p && !r.outletId),
    );
    return this.db.$transaction(
      async (tx) => {
        permit(
          await tx.roleAssignment.count({
            where: {
              propertyId: p,
              userId: a.id,
              outletId: null,
              user: { status: 'active' },
              OR: [
                { role: 'director', scope: 'property' },
                {
                  role: { in: ['accountant', 'property_admin', 'group_admin'] },
                  OR: [{ scope: null }, { scope: { not: 'unassigned' } }],
                },
              ],
            },
          }),
        );
        const [blocked] = await tx.$queryRaw<
          { location: string }[]
        >`select document as location from (select distinct on(document) document,body from hotel_count_history where property_id=${p} and kind='Session' order by document,version desc) d where body->>'state'='Counting' and body->>'process' in ('Count','Annual') union all select location from store_sessions where property_id=${p} and closed_at is null limit 1`;
        check(!blocked, 'Complete the blind count before viewing live FIFO quantities.');
        const [at] = await tx.$queryRaw<{ stamp: Date }[]>`select now() as stamp`;
        const data = await tx.$queryRaw<
          {
            key: string;
            item: string;
            location: string;
            sku: string;
            name: string;
            units: number;
          }[]
        >`select b.id as key,b."menuItemId" as item,b."locationKey" as location,i.sku,i."baseNameI18n"->>'en' as name,b."onHand" as units from stock_balances b join menu_items i on i.id=b."menuItemId" and i."propertyId"=b."propertyId" where b."propertyId"=${p} and b."onHand">0 and (i."baseNameI18n"->>'en')!~* '(^Shisha$|[0-9] Shot\\))' order by b."locationKey",i.sku`;
        const layers = await fifoAt(
          tx,
          p,
          data.map((r) => r.item),
          at.stamp,
        );
        const lines = data.map((r) => ({
          ...r,
          ...valueFifo(layers.get(r.key) ?? [], r.units, 0, undefined, undefined, true),
        }));
        return { at: at.stamp, lines };
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
  @Post('transactions')
  editTransactions(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body() body: unknown,
  ) {
    const parsed = transactionEdit.safeParse(body);
    check(parsed.success, 'Invalid transaction policy');
    permit(!a.lockedStation && !a.mcpGrantId && a.familyId && consumeAdminAction(a));
    return this.db.$transaction(async (tx) => {
      permit(
        await tx.roleAssignment.count({
          where: {
            userId: a.id,
            propertyId: p,
            outletId: null,
            user: { status: 'active' },
            OR: [
              { role: 'director', scope: 'property' },
              { role: 'group_admin', NOT: { scope: 'unassigned' } },
            ],
          },
        }),
      );
      return configureTransactions(tx, p, a.id, parsed.data);
    });
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  read(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    return this.db.$transaction((t) => run(t, p, a), { timeout: 30000 });
  }
  @Post()
  write(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body() body: unknown,
  ) {
    const parsed = command.safeParse(body);
    check(parsed.success, 'Check input values, dates, IDs and amounts');
    return this.db.$transaction((t) => run(t, p, a, parsed.data), {
      timeout: 60000,
      isolationLevel: 'Serializable',
    });
  }
}
