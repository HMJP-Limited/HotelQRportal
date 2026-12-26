import { menuSection } from '../menu/menu-section.js';
import { splitRoutes } from '../manager/pos-operations.js';
import { productCatalogueGroup } from '@hotelqr/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { reportingRoles } from '../manager/oversight-access.js';
import {
  dayOffset,
  current,
  permit,
  requireThat,
  type Tx,
  type Control,
  type Data,
} from './model.js';
import { overview } from './finance.js';

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const rolloutRequest = z.strictObject({
  action: z.enum(['start', 'accounts', 'stock', 'certify', 'approve', 'return', 'activate']),
  confirmation: z.literal('ACTIVATE').optional(),
  through: z.iso.date(),
  version: z.string().length(64),
  reference: z.string().trim().min(5).max(200),
  values: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(160),
        amounts: z.array(z.string().trim().max(18)).max(4),
      }),
    )
    .max(5000)
    .default([]),
});
export type RolloutInput = z.infer<typeof rolloutRequest>;
type Line = { id: string; name: string; values: string[] };
type Stock = { sku: string; qty: number; revision: number; reserved: number };
type Certificate = { document: string; location: string; day: string; rows: Stock[] };
type Entry = Control & { author: string; name: string; at: Date };
const money = (minor: string) => (Number(minor) / 100).toFixed(2);
function compare(lines: Line[], submitted: RolloutInput['values'], stock: boolean) {
  const rows = new Map(submitted.map((row) => [row.id, row.amounts]));
  requireThat(
    lines.length && lines.length === submitted.length && rows.size === lines.length,
    'Provide every row exactly once.',
  );
  let differences = 0;
  const evidence = lines.map((line) => {
    const values = rows.get(line.id);
    requireThat(values && values.length === line.values.length, 'Unknown or missing row.');
    const amounts = values.map((v, i) => {
      requireThat(
        (stock ? /^\d{1,10}$/ : /^-?\d{1,12}(\.\d{1,2})?$/).test(v),
        'Enter every amount. Use whole units for stock and up to two decimal places for money.',
      );
      if (Number(v) !== Number(line.values[i])) differences++;
      return v;
    });
    return { ...line, amounts };
  });
  return { differences: String(differences), evidence: JSON.stringify(evidence) };
}

export async function rolloutAccess(tx: Tx, p: string, user: StaffUserData) {
  if (!user.familyId || user.lockedStation || user.roles.some((r) => r.role === 'director'))
    return null;
  const person = await tx.user.findUnique({
    where: { id: user.id },
    select: { status: true, isTestAccount: true },
  });
  if (!person || person.status !== 'active' || person.isTestAccount) return null;
  const { roles, config } = await reportingRoles(tx, user, p);
  const assigned = await tx.roleAssignment.findMany({
    where: { propertyId: p, userId: user.id, outletId: null },
    select: { role: true, scope: true },
  });
  const has = (role: string) =>
    roles.some((r) => r.role === role && !r.outletId) &&
    assigned.some((r) => r.role === role && r.scope !== 'unassigned');
  const owner = has('group_admin'),
    admin = owner || has('property_admin');
  const manage = admin || (has('manager') && config.profile !== 'supervisor');
  const accounts = admin || has('accountant'),
    stock = admin || has('stock_keeper');
  return manage || accounts || stock
    ? { owner, manage, accounts, stock, financial: manage || accounts }
    : null;
}

export async function rollout(
  tx: Tx,
  p: string,
  user: StaffUserData,
  through?: string,
  command?: RolloutInput,
) {
  const access = await rolloutAccess(tx, p, user);
  permit(access);
  const [hotel] = await tx.$queryRaw<{ today: string; zone: string; currency: string }[]>`
    select (now() at time zone "timeZone")::date::text today,"timeZone" zone,"baseCurrency" currency from properties where id=${p} and status='active'`;
  permit(hotel);
  const end = through || dayOffset(hotel.today, -1);
  requireThat(
    z.iso.date().safeParse(end).success && end >= '2000-01-01' && end <= hotel.today,
    'Select a completed or current hotel day.',
  );
  const controls = await tx.$queryRaw<Entry[]>`
    select h.id,h.kind,h.code,h.revision,h.data,h.author,u.name,h.updated as at from hotel_controls h join users u on u.id=h.author where h.property_id=${p} and kind in ('Rollout','Daily','Balance','Mapping','Enforce') order by h.updated desc,h.id`;
  const entries = controls.filter((c) => c.kind === 'Rollout');
  const get = (code: string) => entries.find((x) => x.code === code);
  const start = get('start'),
    live = get('activate');
  const report = await overview({ tx, p, controls, zone: hotel.zone }, end);
  const certificates = await tx.$queryRaw<Certificate[]>`
    select distinct on (location, snapshot->>'day') document,location,snapshot->>'day' as day,snapshot->'snapshot' as rows
    from store_runs28 where property_id=${p} and snapshot->>'day' between ${dayOffset(end, -6)} and ${end}
    order by location,snapshot->>'day',signed_at desc,document desc`;
  const balances = await tx.$queryRaw<
    (Stock & {
      id: string;
      location: string;
      name: string;
      cost: number | null;
      unit: string;
      rule: boolean;
      opening: boolean;
    })[]
  >`
    select b.id,b."locationKey" location,coalesce(o."nameI18n"->>'en',l.name,b."locationKey") name,
      i.sku,b."onHand" qty,b.revision,b.reserved,i."costPriceMinor" cost,i."stockUnit" unit,
      exists(select from store_rules where property_id=${p} and item=i.id and location=b."locationKey") as rule,
      exists(select from store_runs28 r join store_documents d on r.document=d.id where r.property_id=${p} and r.location=b."locationKey" and d.data->>'stage28'='Opening' and r.snapshot->>'day'<=${end} and exists(select from jsonb_array_elements(r.snapshot->'snapshot') s where s->>'sku'=i.sku)) as opening
    from stock_balances b join menu_items i on i.id=b."menuItemId" and i."propertyId"=b."propertyId"
    left join outlets o on o.id=b."locationKey" and o."propertyId"=b."propertyId"
    left join store_locations l on l.id=b."locationKey" and l.property_id=b."propertyId"
    where b."propertyId"=${p} and i."stockTracked" order by b.id`;
  const [setup] = await tx.$queryRaw<
    {
      journal: string;
      journalKey: string | null;
      missing: number;
      pending: number;
      keeper: boolean;
      suppliers: boolean;
    }[]
  >`
    select coalesce(sum(amount),0)::text as journal,encode(sha256(convert_to(string_agg(to_jsonb(e)::text,',' order by event),'UTF8')),'hex') as "journalKey",
    (select count(*)::int from menu_items i where i."propertyId"=${p} and i."isActive" and i."stockTracked" and not exists(select from stock_balances b where b."menuItemId"=i.id)) as missing,
    (select count(*)::int from store_sessions where property_id=${p} and closed_at is null) +
    (select count(*)::int from store_documents where property_id=${p} and kind in ('Opening','OpeningLedger','Certificate') and state in ('Requested','Pending')) as pending,
    exists(select from role_assignments a join users u on u.id=a."userId" where a."propertyId"=${p} and a.role='stock_keeper' and coalesce(a.scope,'')<>'unassigned' and a."outletId" is null and u.status='active' and not u."isTestAccount") as keeper,
    exists(select from suppliers where "propertyId"=${p} and status='active') as suppliers
    from store_effective24 e where property_id=${p} and event like 'opening28/%' and (created at time zone ${hotel.zone})::date<=${end}::date`;
  // Only outlets opted into inventory controls participate in the supply audit.
  const split = await splitRoutes(tx, p);
  const missingSupply = await tx.$queryRaw<
    {
      name: string;
      sku: string;
      outlet: string;
      menu: string;
      sourceData: unknown;
      category: { code: string } | null;
    }[]
  >`
    select distinct coalesce(o."nameI18n"->>'en',o.id) name,i.sku,o.id as outlet,c.menu_scope as menu,i."sourceData",case when cat.id is null then null else jsonb_build_object('code',cat.code) end as category
    from outlets o join outlet_stock_controls c on c.property_id=o."propertyId" and c.outlet_id=o.id and c.enabled
    join outlet_menu_items m on m."outletId"=o.id and m."isAvailable"
    join menu_items i on i.id=m."menuItemId" and i."isActive" and i."propertyId"=o."propertyId"
    left join menu_categories cat on cat.id=i."categoryId"
    left join store_policy27 policy on policy.property_id=o."propertyId" and policy.item=i.id
    left join lateral store_recipe_for25(${p},i.id) recipe on true
    where o."propertyId"=${p} and o.status='active' and (
      policy.category is null or
      (policy.category='Non-stock' and (i."stockTracked" or recipe.payload->>'consume'='true')) or
      (policy.category<>'Non-stock' and (
        (policy.category='Prepared meal' and coalesce(jsonb_array_length(recipe.payload->'ingredients'),0)=0) or
        case when recipe.payload->>'consume'='true' then
          coalesce(jsonb_array_length(recipe.payload->'ingredients'),0)=0 or exists(
           select from jsonb_array_elements(recipe.payload->'ingredients') part
           left join menu_items raw on raw.id=part->>'item' and raw."propertyId"=${p}
           left join outlet_menu_items b on b."menuItemId"=raw.id and b."outletId"=o.id
           where raw."stockTracked" is not true or not exists(
             select from stock_balances s where s."menuItemId"=raw.id and s."locationKey"=coalesce(m."supplyLocation",b."supplyLocation",case when b."stockMode"='outlet' then o.id else 'shared' end)))
        else not i."stockTracked" or not exists(select from stock_balances s where s."menuItemId"=i.id
          and s."locationKey"=coalesce(m."supplyLocation",case when m."stockMode"='outlet' then o.id else 'shared' end)) end)))
    order by 1,2`;
  const supplyGaps = missingSupply
    .filter((item) => {
      const section = menuSection(item);
      const route = split.rules.find((r) => r.source === item.outlet);
      return (
        productCatalogueGroup(item) !== 'services' &&
        (item.menu === 'all' || item.menu === section) &&
        (!route || route[section] === item.outlet)
      );
    })
    .map(({ name, sku }) => ({ name, sku }));
  const days = report.days.map((d) => {
    const certs = certificates.filter((c) => c.day === d.day);
    const lines = balances.map((b) => {
      const proof = certs.find((c) => c.location === b.location)?.rows.find((r) => r.sku === b.sku);
      return {
        id: b.id,
        name: b.name + ' · ' + b.sku + ' · ' + b.unit,
        values: [proof ? String(proof.qty) : ''],
        proof,
      };
    });
    const counted = !!lines.length && lines.every((l) => l.proof && !l.proof.reserved);
    const stockKey = hash([certs, lines]);
    const accountsKey = d.key;
    const valid = (area: string, key: string) => {
      const entry = get(area + '/' + d.day);
      return (
        !!entry &&
        entry.data.key === key &&
        entry.data.differences === '0' &&
        !!start &&
        d.day >= start.data.day
      );
    };
    const accountsOK = d.signed && valid('accounts', accountsKey);
    const stockOK = counted && valid('stock', stockKey);
    return {
      day: d.day,
      signed: d.signed,
      clear: d.clear,
      counted,
      accountsOK,
      stockOK,
      stockKey,
      accountsKey,
      lines,
      current:
        counted &&
        lines.every(
          (l, i) =>
            l.proof?.revision === balances[i].revision &&
            l.proof.qty === balances[i].qty &&
            !balances[i].reserved,
        ),
    };
  });
  const last = days.at(-1)!;
  const outlets = report.days.at(-1)!.outlets;
  const accounts = outlets.map((o) => ({
    id: o.outlet,
    name: o.name,
    values: [o.cash, o.terminal, o.transfer, o.other].map(money),
  }));
  const stock = last.lines.map(({ id, name, values }) => ({ id, name, values }));
  const issues = balances.filter(
    (b) => !b.cost || !b.unit.trim() || !b.rule || !b.opening || b.qty < 0,
  );
  const gates = [
    ['Opening journal posted', Number(setup.journal) > 0],
    ['Checked through the last completed hotel day', end === dayOffset(hotel.today, -1)],
    ['Product classifications and supply locations for stock outlets', !supplyGaps.length],
    [
      'Mapped and verified accounts, balanced ledger and seven signed days',
      report.ready && report.statement.reduce((n, r) => n + Number(r.balance), 0) === 0,
    ],
    [
      'Tracked stock with unit costs, reorder rules and signed openings',
      !!balances.length && !setup.missing && !issues.length,
    ],
    ['Storekeeper and supplier directory', setup.keeper && setup.suppliers],
    ['Counts closed and latest quantities unchanged', last.current && !setup.pending],
    [
      'Seven consecutive days reconciled in both registers',
      days.every((d) => d.accountsOK && d.stockOK),
    ],
  ] as const;
  const inventoryMinor = balances.reduce((sum, b) => sum + b.qty * (b.cost ?? 0), 0);
  const totals: Line[] = [
    { id: 'opening', name: 'Opening journal control total', values: [money(setup.journal)] },
    {
      id: 'stock',
      name: 'Counted inventory at unit cost',
      values: [money(String(inventoryMinor))],
    },
  ];
  const ready =
    Number.isSafeInteger(inventoryMinor) &&
    Number.isSafeInteger(Number(setup.journal)) &&
    gates.every(([, ok]) => ok);
  const key = hash([
    end,
    setup,
    get('return')?.revision,
    supplyGaps,
    balances,
    report.statement,
    days.map((d) => [d.accountsKey, d.stockKey, d.accountsOK, d.stockOK]),
    entries
      .filter((e) => e.code === 'start' || days.some((d) => e.code.endsWith('/' + d.day)))
      .map((x) => [x.code, x.revision]),
    gates,
  ]);
  // A fresh comparison or a change of signatory invalidates outstanding approvals.
  const certification = get('certify'),
    approval = get('approve');
  async function currentSigner(entry: Entry | undefined, roles: string[]) {
    if (!entry) return false;
    const [signer] = await tx.$queryRaw<{ valid: boolean }[]>`
      select exists(select from role_assignments a join users u on u.id=a."userId"
      left join oversight_access oa on oa.property_id=a."propertyId" and oa.user_id=u.id
      where a."propertyId"=${p} and a."outletId" is null and coalesce(a.scope,'')<>'unassigned'
        and u.status='active' and not u."isTestAccount" and u.id=${entry.author}
        and a.role=any(${roles}::text[]) and (a.role<>'manager' or
          (coalesce(u."jobTitle",'') not ilike '%supervisor%' and coalesce(oa.settings->>'profile','')<>'supervisor'))
        and not exists(select from role_assignments d where d."userId"=u.id and d.role='director')) as valid`;
    return signer.valid;
  }
  const certified =
    ready &&
    certification?.data.key === key &&
    (await currentSigner(certification, ['accountant', 'property_admin', 'group_admin']));
  const approvalKey = hash([key, certification?.revision]);
  const approved =
    certified &&
    approval?.data.key === approvalKey &&
    (await currentSigner(approval, ['manager', 'property_admin', 'group_admin']));
  const canCertify = !live && ready && !certified && access.accounts;
  const canApprove =
    !live && certified && !approved && access.manage && user.id !== certification?.author;
  const canReturn = !live && certified && access.manage && user.id !== certification?.author;
  const canActivate =
    !live &&
    approved &&
    access.owner &&
    user.id !== certification?.author &&
    user.id !== approval?.author;
  const version = hash([key, entries.map((x) => [x.code, x.revision])]);
  const allowed = !!start && !live && end >= start.data.day;
  if (command) {
    current(command.version === version);
    requireThat(!live, 'Production has already been activated.');
    const { action, reference, values } = command;
    let code: string = action;
    let data: Data = { day: end, reference };
    if (action === 'start') {
      permit(access.manage);
      requireThat(!start, 'Parallel operation has already started.');
      data.day = hotel.today;
    } else if (action === 'accounts' || action === 'stock') {
      permit(access[action]);
      requireThat(allowed, 'Choose a date in the active parallel run.');
      const inventory = action === 'stock';
      requireThat(
        !inventory || last.counted,
        'Countersign all stock counts for the selected day first.',
      );
      code += '/' + end;
      data = {
        ...data,
        key: inventory ? last.stockKey : last.accountsKey,
        ...compare(inventory ? stock : accounts, values, inventory),
      };
    } else if (action === 'certify') {
      permit(canCertify);
      const comparison = compare(totals, values, false);
      requireThat(
        comparison.differences === '0',
        'Check the signed journal and inventory control totals.',
      );
      data = {
        ...data,
        key,
        ...comparison,
        snapshot: JSON.stringify({
          statement: report.statement,
          balances,
          setup,
          days: days.map((d) => ({ day: d.day, accountsKey: d.accountsKey, stockKey: d.stockKey })),
        }),
      };
    } else if (action === 'approve') {
      permit(canApprove);
      data = {
        ...data,
        key: approvalKey,
        certificate: certification!.id,
        revision: String(certification!.revision),
      };
    } else if (action === 'return') {
      permit(canReturn);
      data = { ...data, key, review: certification!.id };
    } else if (action === 'activate') {
      permit(canActivate);
      requireThat(command.confirmation === 'ACTIVATE', 'Type ACTIVATE to confirm production.');
      const enforced = controls.find((c) => c.kind === 'Enforce');
      requireThat(
        !enforced || enforced.data.start <= hotel.today,
        'Review the existing verified close date.',
      );
      if (!enforced)
        await tx.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${randomUUID()},'Enforce','Enforce',${JSON.stringify({ start: hotel.today })}::jsonb,${user.id})`;
      data = {
        ...data,
        key: approvalKey,
        effective: hotel.today,
        approval: approval!.id,
        revision: String(approval!.revision),
      };
    } else permit(false);
    const id = randomUUID();
    await tx.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${id},'Rollout',${code},${JSON.stringify(data)}::jsonb,${user.id})
      on conflict(property_id,kind,code) do update set data=excluded.data,revision=hotel_controls.revision+1,author=excluded.author,updated=now()`;
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorType: 'staff',
        propertyId: p,
        action: 'rollout.' + action,
        targetType: 'rollout',
        targetId: code,
        reason: reference,
        after: data,
        before: get(code)?.data ?? {},
      },
    });
    return { saved: true };
  }
  return {
    access,
    ...hotel,
    end,
    version,
    ready,
    started: start?.data.day,
    active: !!live,
    effective: live?.data.effective,
    certification: access.financial
      ? {
          certified: !!live || certified,
          approved: !!live || approved,
          canCertify,
          canApprove,
          canActivate,
          canReturn,
          totals: live && certification ? JSON.parse(certification.data.evidence) : totals,
          statement:
            live && certification
              ? JSON.parse(certification.data.snapshot).statement
              : report.statement,
        }
      : null,
    allowed,
    gates: access.financial ? gates : gates.slice(2, 7),
    opening: access.financial ? money(setup.journal) : null,
    gaps: [
      ...supplyGaps.map((g) => [g.name, g.sku, 'classification or supply']),
      ...issues.map((b) => [
        b.name,
        b.sku,
        ...[
          !b.cost ? 'cost' : '',
          !b.unit.trim() ? 'unit' : '',
          !b.rule ? 'reorder rule' : '',
          !b.opening ? 'opening' : '',
          b.qty < 0 ? 'negative stock' : '',
        ].filter(Boolean),
      ]),
    ],
    days: days.map((d) => ({
      day: d.day,
      signed: access.financial && d.signed,
      clear: access.financial && d.clear,
      counted: d.counted,
      accountsOK: access.financial && d.accountsOK,
      stockOK: d.stockOK,
    })),
    accounts: access.financial ? accounts : [],
    stock,
    exceptions: access.financial
      ? outlets.map(({ name, status, pending, unmatched, variance, issues }) => ({
          name,
          status,
          pending,
          unmatched,
          variance,
          issues,
        }))
      : [],
    entries: entries
      .filter((e) => access.financial || e.code.startsWith('stock/'))
      .filter((e, i) => i < 60 || e.data.day === end || !e.code.includes('/'))
      .map((e) => ({
        code: e.code,
        name: e.name,
        at: e.at,
        reference: e.data.reference,
        differences: e.data.differences,
        revision: e.revision,
        evidence: e.data.day === end && e.data.evidence ? JSON.parse(e.data.evidence) : undefined,
      })),
  };
}
