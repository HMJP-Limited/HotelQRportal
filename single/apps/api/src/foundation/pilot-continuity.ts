import { type Ctx, permit, requireThat, current } from './model.js';
import { policies } from './registration-gate.js';

function right(c: Ctx, operation: 'enable' | 'export') {
  return (
    c.access.owner ||
    c.repairs.some(
      (g) =>
        g.task === 'pilot.' + operation &&
        c.staff.some((s) => s.assignment === g.assignment && s.id === c.who && !s.outlet),
    )
  );
}
export async function continuity(c: Ctx) {
  const [state] = await c.tx.$queryRaw<
    { mode: string; changes: number; issues: number }[]
  >`select mode,
 (select count(*)::int from pilot_changes where property_id=${c.p}) changes,
 (select count(*)::int from pilot_opening where property_id=${c.p} and exception is not null) issues
 from pilot_writers where property_id=${c.p}`;
  return {
    pilot: { ...state, canExport: right(c, 'export'), canChange: right(c, 'enable') },
    staff: c.staff.filter((s) => !s.outlet).map((s) => ({ id: s.id, name: s.name })),
  };
}
export async function switchWriter(c: Ctx, value: unknown, revision: number) {
  permit(right(c, 'enable'));
  const q = policies.continuity.parse(value);
  requireThat(
    c.staff.some((s) => s.id === q.fallbackOwner && !s.outlet),
    'Assign a current property fallback owner.',
  );
  const { tx, p } = c;
  const [w] = await tx.$queryRaw<
    { mode: string; revision: number; exported: number }[]
  >`select mode,revision,exported from pilot_writers where property_id=${p} for update`;
  current(w && w.revision === revision);
  requireThat(
    q.writer !== 'existing' && (q.writer === 'paused' || w.mode === 'paused'),
    'Pause before changing lodging writers.',
  );
  if (q.writer === 'paused') {
    await tx.$queryRaw`select pilot_backfill(${p},${revision + 1}::int)`;
  } else {
    requireThat(w.exported === revision, 'Export the paused reconciliation register first.');
    const [drift] = await tx.$queryRaw<
      unknown[]
    >`select 1 from pilot_opening s full join pilot_baseline b on s.property_id=b.property_id and s.stable_id=b.stable_id and b.revision=${revision}
 where (s.property_id=${p} or (b.property_id=${p} and b.revision=${revision})) and to_jsonb(s) is distinct from b.item limit 1`;
    requireThat(!drift, 'Source records have changed. Reconcile the paused snapshot.');
    if (q.writer === 'reception') {
      const [unsafe] = await tx.$queryRaw<
        unknown[]
      >`select 1 from pilot_opening where property_id=${p} and exception is not null and kind<>'room' limit 1`;
      requireThat(
        !unsafe,
        'Clear unresolved stays, identities, funds and posting exceptions first.',
      );
    }
  }
  await tx.$executeRaw`update pilot_writers set mode=${q.writer},revision=revision+1 where property_id=${p}`;
}

export async function exportContinuity(c: Ctx, revision: number) {
  permit(right(c, 'export'));
  const { tx, p } = c;
  const [w] = await tx.$queryRaw<
    unknown[]
  >`select 1 from pilot_writers where property_id=${p} and revision=${revision} and mode='paused' for update`;
  requireThat(w, 'Refresh the paused property before exporting.');
  const mapping = await tx.$queryRaw<
    { item: unknown }[]
  >`select item||jsonb_build_object('kobo',item->>'kobo') as item from pilot_baseline where property_id=${p} and revision=${revision} order by stable_id`;
  const totals =
    await tx.$queryRaw`select item->>'kind' as kind,count(*)::int as records,sum((item->>'kobo')::numeric)::text as kobo,count(*) filter(where item->>'exception' is not null)::int as exceptions
 from pilot_baseline where property_id=${p} and revision=${revision} group by 1 order by 1`;
  const changes = await tx.$queryRaw<
    unknown[]
  >`select seq::text,revision,entity,operation,changed,prior,subsequent from pilot_changes c where property_id=${p} order by c.seq`;
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: c.who,
      targetType: 'GuestPolicy',
      targetId: 'continuity',
      action: 'pilot.export',
      reason: 'Paused writer reconciliation',
      after: { revision, records: mapping.length, changes: changes.length },
    },
  });
  await tx.$executeRaw`update pilot_writers set exported=${revision} where property_id=${p}`;
  return {
    property: p,
    revision,
    currency: c.currency,
    totals,
    mapping: mapping.map((x) => x.item),
    changes,
  };
}
