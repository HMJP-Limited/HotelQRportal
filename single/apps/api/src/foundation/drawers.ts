import {
  amount,
  current,
  lookup,
  permit,
  requireThat,
  save,
  type Ctx,
  type Data,
  type Control,
} from './model.js';
import { drawerPairs, rule } from './registration-gate.js';

const drawers = (c: Ctx) => c.controls.filter((x) => x.kind === 'ReceptionDrawer');
const open = (c: Ctx) =>
  drawers(c).find((x) => x.data.operator === c.who && x.data.state === 'Open');
const label = (x: Control) => [x.data.till, x.data.shiftName, x.code].join(' · ');
const receivers = (c: Ctx) =>
  Array.from(
    new Set(
      c.staff
        .filter(
          (s) =>
            !s.outlet &&
            s.id !== c.who &&
            (s.role === 'group_admin' ||
              c.drawerGrants.some(
                (g) => g.assignment === s.assignment && g.task === 'drawer.accept',
              )),
        )
        .map((s) => s.name.slice(0, 60) + ' · ' + s.id),
    ),
  );
const money = (n: number) => '₦' + (n / 100).toFixed(2);
async function roster(c: Ctx) {
  const now = new Date();
  const duty = await c.tx.staffShift.findFirst({
    where: {
      propertyId: c.p,
      userId: c.who,
      outletId: null,
      status: { not: 'cancelled' },
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    orderBy: { startsAt: 'desc' },
  });
  requireThat(duty || !rule(c, 'shifts').rosterRequired, 'An active hotel shift is required.');
  return duty?.id ?? '';
}

// The caller holds the property accounting lock. Recording and posting commit together.
export async function drawerEntry(
  c: Ctx,
  event: string,
  method: string,
  n: number,
  reference: string,
) {
  if (!rule(c, 'shifts').enabled || !n) return;
  const drawer = open(c);
  requireThat(drawer, 'Open a reception shift before recording this transaction.');
  await roster(c);
  await entry(c, drawer, event, method, n, reference);
}
async function entry(
  c: Ctx,
  d: Control,
  event: string,
  method: string,
  n: number,
  reference: string,
) {
  requireThat(Number.isSafeInteger(n) && n !== 0, 'Check movement amount.');
  current(
    await c.tx
      .$executeRaw`insert into reception_shift_entries(property_id,drawer,event,actor,method,amount,reference)
values(${c.p},${d.id},${event},${d.data.operator},${method},${n},${reference}) on conflict do nothing`,
  );
}
export async function drawerCorrection(
  c: Ctx,
  original: string,
  event: string,
  n: number,
  reference: string,
) {
  const [prior] = await c.tx.$queryRaw<
    { method: string; amount: bigint }[]
  >`select method,amount from reception_shift_entries where property_id=${c.p} and event=${original}`;
  if (prior) await drawerEntry(c, event, prior.method, prior.amount > 0 ? -n : n, reference);
}
async function pending(c: Ctx, d: Control) {
  return c.tx.$queryRaw<
    { reference: string; amount: bigint }[]
  >`select e.reference,e.amount from reception_shift_entries e join folio_pending q on q.property_id=e.property_id and e.event='claim/'||q.id where e.property_id=${c.p} and e.drawer=${d.id} and e.method='pending' order by e.created`;
}
async function closeCounts(c: Ctx, d: Control, v: Data) {
  const rows = await c.tx.$queryRaw<
    { method: string; total: bigint }[]
  >`select method,sum(amount)::bigint total from reception_shift_entries where property_id=${c.p} and drawer=${d.id} and method<>'pending' group by method`;
  const counts: Data = {};
  const amounts: Data = {};
  const movements = await c.tx.$queryRaw<{ kind: string; total: bigint }[]>`select
  case when e.event like 'out/%' then m.data->>'operation'
       when e.event like 'correction/%' then 'Correction'
       when e.amount<0 then 'Refund' else 'Receipt' end kind,sum(e.amount)::bigint total
  from reception_shift_entries e left join hotel_controls m on m.kind='DrawerMovement' and m.property_id=e.property_id and e.event='out/'||m.code
  where e.property_id=${c.p} and e.drawer=${d.id} and e.method='cash' group by 1 order by 1`;

  let difference = false,
    urgent = false;
  for (const method of ['cash', 'pos', 'bank', 'online']) {
    const declared = amount(v[method + 'Count'], method !== 'cash');
    const expected =
      Number(rows.find((r) => r.method === method)?.total || 0) +
      (method === 'cash' ? +d.data.opening : 0);
    const delta = declared - expected;
    requireThat(Number.isSafeInteger(delta), 'Review drawer totals.');
    amounts[method + 'Expected'] = String(expected);
    amounts[method + 'Declared'] = String(declared);
    amounts[method + 'Variance'] = String(delta);
    if (delta) difference = true;
    if (Math.abs(delta) > rule(c, 'shifts').varianceLimit * 100) urgent = true;
    counts[method] =
      method +
      ' counted ' +
      money(declared) +
      ' expected ' +
      money(expected) +
      ' difference ' +
      money(delta);
  }
  const claims = await pending(c, d);
  return {
    ...amounts,
    difference: difference ? 'Yes' : 'No',
    priority: urgent ? 'Urgent' : 'Normal',
    summary: [
      'Float ' + money(+d.data.opening),
      ...movements.map((x) => x.kind + ' ' + money(Number(x.total))),
      ...Object.values(counts),
      'Pending at close ' +
        (claims.map((x) => x.reference + ' ' + money(Number(x.amount))).join(', ') || 'none'),
    ].join(' / '),
    pendingCount: String(claims.length),
  };
}
const requests = (c: Ctx) =>
  c.controls.filter((x) => x.kind === 'DrawerMovement' && x.data.state === 'Pending');
const movementLabel = (x: Control) => [x.data.operation, money(+x.data.value), x.code].join(' · ');
export async function drawerCommand(c: Ctx, k: string, v: Data, id: string) {
  const policy = rule(c, 'shifts');
  requireThat(policy.enabled, 'Enable reception shifts first.');
  const active = open(c);
  if (k === 'OpenDrawer') {
    const pair = drawerPairs(policy.drawers).find((r) => r.join(' · ') === v.stationTill);
    const opening = amount(v.countedFloat);
    requireThat(
      pair && v.shiftName.length <= 35 && opening <= policy.floatLimit * 100,
      'Check station, shift name and opening float.',
    );
    requireThat(
      !active &&
        !drawers(c).some(
          (x) => x.data.till === pair[1] && ['Open', 'Offered'].includes(x.data.state),
        ),
      'Operator or till is already in custody.',
    );
    return save(
      c,
      'ReceptionDrawer',
      id,
      {
        station: pair[0],
        till: pair[1],
        shiftName: v.shiftName,
        opening: String(opening),
        operator: c.who,
        roster: await roster(c),
        state: 'Open',
        day: c.today,
        opened: new Date().toISOString(),
      },
      id,
    );
  }
  if (k === 'DrawerOut') {
    requireThat(active, 'Open your reception shift first.');
    await roster(c);
    const value = amount(v.total);
    requireThat(
      value > 0 &&
        value <= policy.dropLimit * 100 &&
        ['Safe drop', 'Payout'].includes(v.cashAction) &&
        /^[a-z0-9_-]{3,40}$/i.test(v.voucher),
      'Check the authorised voucher and movement limit.',
    );
    const code = v.voucher.toUpperCase();
    requireThat(!lookup(c, 'DrawerMovement', code), 'Voucher already recorded.');
    return save(
      c,
      'DrawerMovement',
      code,
      {
        operator: c.who,
        drawer: active.id,
        till: active.data.till,
        operation: v.cashAction,
        value: String(value),
        state: 'Pending',
      },
      id,
    );
  }
  if (k === 'ReviewOut') {
    const m = requests(c).find((x) => movementLabel(x) === v.movement);
    current(m);
    permit(m.data.operator !== c.who);
    const d = lookup(c, 'ReceptionDrawer', m.data.drawer);
    current(d?.data.state === 'Open');
    requireThat(['Confirm', 'Reject'].includes(v.outcomeCash), 'Choose a decision.');
    if (v.outcomeCash === 'Confirm')
      await entry(c, d, 'out/' + m.code, 'cash', -Number(m.data.value), m.code);
    return save(c, m.kind, m.code, { ...m.data, state: v.outcomeCash, reviewer: c.who }, id);
  }
  if (k === 'CloseDrawer') {
    current(active && label(active) === v.custody);
    requireThat(
      !requests(c).some((x) => x.data.drawer === active.id),
      'Review outstanding safe drops and payouts first.',
    );
    requireThat(receivers(c).includes(v.incoming), 'Select a different authorised operator.');
    const counts = await closeCounts(c, active, v);
    return save(
      c,
      active.kind,
      active.code,
      {
        ...active.data,
        ...counts,
        operatorOut: c.who,
        closed: new Date().toISOString(),
        state: 'Offered',
        incoming: v.incoming.split(' · ').at(-1)!,
        handover: v.handoverNote,
        batch: v.batchReference,
        due: new Date(Date.now() + rule(c, 'handover').dueMinutes * 60000).toISOString(),
      },
      id,
    );
  }
  const d = drawers(c).find((x) => label(x) === (v.custodyOffer || v.reviewShift));
  current(d);
  if (k === 'AcceptDrawer') {
    permit(d.data.incoming === c.who && d.data.operator !== c.who);
    current(d.data.state === 'Offered');
    return save(
      c,
      d.kind,
      d.code,
      {
        ...d.data,
        accepted: new Date().toISOString(),
        acceptedBy: c.who,
        state:
          d.data.difference === 'Yes' || +d.data.pendingCount || d.data.handover !== 'None'
            ? 'Review'
            : 'Accepted',
      },
      id,
    );
  }
  permit(k === 'ResolveDrawer' && d.data.operator !== c.who && d.data.incoming !== c.who);
  current(d.data.state === 'Review');
  requireThat(
    !(await pending(c, d)).length,
    'Resolve pending claims before clearing this handover.',
  );
  requireThat(/^[a-z0-9_-]{3,60}$/i.test(v.evidenceRef), 'Enter independent evidence.');
  return save(
    c,
    d.kind,
    d.code,
    {
      ...d.data,
      state: 'Resolved',
      reviewer: c.who,
      evidence: v.evidenceRef,
      resolved: new Date().toISOString(),
    },
    id,
  );
}

export function drawerForms(
  c: Ctx,
  visible: Record<string, { hint: string; fields: string }>,
  choices: Record<string, string[]>,
  day: string,
) {
  const policy = rule(c, 'shifts');
  const all = drawers(c),
    mine = open(c);
  const offers = all.filter((x) => x.data.incoming === c.who && x.data.state === 'Offered');
  const review = all.filter(
    (x) => x.data.state === 'Review' && ![x.data.operator, x.data.incoming].includes(c.who),
  );
  const pendingOut = requests(c).filter((x) => x.data.operator !== c.who);
  for (const key of [
    'OpenDrawer',
    'CloseDrawer',
    'AcceptDrawer',
    'DrawerOut',
    'ReviewOut',
    'ResolveDrawer',
  ]) {
    const f = visible[key];
    if (!f) continue;
    if (!policy.enabled) {
      delete visible[key];
      continue;
    }
    let hint = '';
    if (key === 'OpenDrawer')
      choices.stationTill = drawerPairs(policy.drawers).map((r) => r.join(' · '));
    if (key === 'DrawerOut') choices.cashAction = ['Safe drop', 'Payout'];
    if (key === 'ReviewOut') {
      choices.movement = pendingOut.map(movementLabel);
      choices.outcomeCash = ['Confirm', 'Reject'];
      hint = pendingOut.map((x) => x.data.till + ' · ' + movementLabel(x)).join(' | ');
    }
    if (key === 'CloseDrawer') {
      choices.custody = mine ? [label(mine)] : [];
      choices.incoming = receivers(c);
    }
    if (key === 'AcceptDrawer') choices.custodyOffer = offers.map(label);
    if (key === 'ResolveDrawer') choices.reviewShift = review.map(label);
    if (['ResolveDrawer', 'AcceptDrawer', 'CloseDrawer'].includes(key)) {
      const rows = all.filter(
        (x) =>
          x.data.state !== 'Open' &&
          (key === 'ResolveDrawer' ||
            (key === 'AcceptDrawer' ? x.data.incoming : x.data.operator) === c.who) &&
          (x.data.day === day || ['Offered', 'Review'].includes(x.data.state)),
      );
      hint = rows
        .map((x) => {
          const d = x.data;
          const owner = c.staff.find((s) => s.id === d.incoming)?.name || d.incoming;
          return [
            label(x),
            d.day,
            d.station,
            'Outgoing ' + (c.staff.find((s) => s.id === d.operator)?.name || d.operator),
            d.closed,
            d.accepted ? 'Accepted ' + d.accepted : 'Awaiting acknowledgement',
            d.state,
            d.priority,
            d.summary,
            'Batch ' + d.batch,
            d.handover,
            'Owner ' + owner,
            'Due ' + d.due,
            ['Offered', 'Review'].includes(d.state) && Date.parse(d.due) < Date.now()
              ? 'OVERDUE'
              : '',
            d.evidence,
          ]
            .filter(Boolean)
            .join(' · ');
        })
        .join(' | ');
    }
    visible[key] = { ...f, hint: f.hint + (hint ? ' | ' + hint : '') };
  }
}
