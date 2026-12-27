import { scope, type Outlet, type User } from './policy';

export function accessKey(user: User, o: Outlet) {
  return JSON.stringify([
    user.id,
    !!user.supervisor,
    scope(user, o).tasks,
    o.propertyId,
    o.id,
    scope(user, o)
      .roles.map((r) => [r.role, r.outletId, r.propertyId])
      .sort(),
  ]);
}
export function cacheKind(user: User, o: Outlet, path: string) {
  const { pages } = scope(user, o);
  const allow = (p: string) => pages.some((v) => v.to === p);
  if (
    [
      '/staff/assisted-orders/outlets/' + o.id,
      '/staff/assisted-orders/outlets/' + o.id + '?posMenus=1',
    ].includes(path) &&
    allow('/assisted-orders')
  )
    return 'menu';
  if (path === '/staff/outlet/' + o.id + '/ready-queue' && allow('/runner')) return 'delivery';
  if (path === '/staff/outlet/' + o.id + '/kds' && allow('/kds')) return 'kitchen';
  if (path === '/staff/outlets/' + o.id + '/checks' && allow('/assisted-orders/table-checks'))
    return 'checks';
}
export function deliveryMatch(a: any, rows: any[], actor: string) {
  const t = rows.find((v) => v.id === a.ticket);
  if (
    !t ||
    !Number.isInteger(t.revision) ||
    a.revision !== t.revision ||
    a.before !== t.status ||
    a.method !== 'POST' ||
    Object.keys(a.body ?? {}).length
  )
    return false;
  const root = '/staff/orders/' + t.id + '/';
  if (a.path === root + 'claim') return t.status === 'ready' && !t.claimedByStaff;
  return (
    t.claimedByStaff === actor &&
    ((a.path === root + 'out' && ['ready', 'partial_void'].includes(t.status)) ||
      (a.path === root + 'delivered' && t.status === 'out_for_delivery'))
  );
}
export function billHtml(
  table: string,
  rounds: any[],
  currency: string,
  locale: string,
  at: number,
) {
  rounds = rounds.filter((r) => !['cancelled', 'voided', 'expired'].includes(r.status));
  if (!rounds.length) throw Error('No rounds for this table');
  const escape = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const money = (n: number) => {
    if (!Number.isSafeInteger(n)) throw Error('Check table amounts');
    return escape(new Intl.NumberFormat(locale, { style: 'currency', currency }).format(n / 100));
  };
  const sum = (key: string) => rounds.reduce((n, r) => n + Number(r[key]), 0);
  const total = (key: string) => money(sum(key));
  const balance = sum('totalMinor') - sum('dueMinor');
  return (
    '<!doctype html><meta charset="utf-8"><style>body{font:18px sans-serif;color:#142c24}section{break-inside:avoid;border-top:1px dashed;padding:12px 0}div{margin:6px 0}strong{float:right}small{color:#444}</style>' +
    '<h2>' +
    escape(table) +
    '</h2><b>Combined guest bill</b><p>Statement only · ' +
    escape(new Date(at).toLocaleString(locale)) +
    '</p>' +
    rounds
      .map(
        (r) =>
          '<section><b>' +
          escape(r.number) +
          '</b>' +
          r.lines
            .map(
              (l: any) =>
                '<div><strong>' +
                money(Number(l.amountMinor)) +
                '</strong>' +
                escape(l.quantity) +
                ' × ' +
                escape(l.name) +
                '</div>',
            )
            .join('') +
          '<div>Round total <strong>' +
          money(Number(r.totalMinor)) +
          '</strong></div></section>',
      )
      .join('') +
    '<section>Total <strong>' +
    total('totalMinor') +
    '</strong><div>Payments &amp; credits <strong>' +
    money(balance) +
    '</strong></div><b>Balance due <strong>' +
    total('dueMinor') +
    '</strong></b></section><small>Check the latest balance before accepting payment. This statement is not proof of payment.</small>'
  );
}
