import type { BreakfastPeriod, ExceptionsReport } from './breakfast-document.js';
import type { Board } from './breakfast.js';

export type BreakfastReport = Board | ExceptionsReport | (BreakfastPeriod & { title: string });
export function dailyRooms(data: Board) {
  const numbers = (matches: (room: Board['rooms'][number]) => boolean) =>
    [...new Set(data.rooms.filter(matches).map((room) => room.number))].sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    );
  return {
    confirmed: numbers((r) => !!r.people?.length),
    delivered: numbers(
      (r) =>
        !!r.people?.some(
          (p) => p.status === 'served' && p.mode === 'delivery' && p.decision !== 'rejected',
        ),
    ),
    unconfirmed: numbers((r) => !r.people),
    missed: numbers((r) => {
      const guests = r.people?.filter((p) => p.decision !== 'rejected');
      return !!guests?.length && guests.every((p) => p.status === 'missed');
    }),
  };
}
type DeliveryRow = { room: string; order: string; record?: string; status: string };
type Group = {
  title: string;
  lines: { text: string; strong: boolean; center: boolean }[];
  tiles?: [string, string | number][];
  deliveries?: DeliveryRow[];
};

function deliveryRows(data: Board): DeliveryRow[] {
  const bills = new Map(data.bills.map((b) => [b.id, b]));
  return data.rooms
    .flatMap((room) => {
      const orders = new Set(
        room.people
          ?.filter(
            (p) => p.status === 'served' && p.mode === 'delivery' && p.decision !== 'rejected',
          )
          .map((p) => p.orderId),
      );
      return Array.from(orders, (id) => {
        const bill = id && bills.get(id);
        if (!bill) return { room: room.number, order: 'Unavailable', status: 'CHECK' };
        const status = ['cancelled', 'voided', 'expired', 'refunded'].includes(bill.status)
          ? bill.status.toUpperCase()
          : bill.paymentState === 'owner'
            ? 'OWNER'
            : bill.paymentState === 'no_charge' || !bill.total
              ? 'NO CHARGE'
              : bill.due > 0
                ? 'NOT PAID'
                : 'PAID';
        return { room: room.number, order: bill.number, record: bill.dailyNumber, status };
      });
    })
    .sort(
      (a, b) =>
        a.room.localeCompare(b.room, 'en', { numeric: true }) || a.order.localeCompare(b.order),
    );
}

export function reportSections(data: BreakfastReport, staff: string) {
  const day = 'day' in data ? data.day : data.from + ' to ' + data.through;
  const money = (v: number) =>
    (v / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const groups: Group[] = [{ title: '', lines: [] }];
  const section = (title: string) => groups.push({ title, lines: [] });
  const line = (text: string, strong = false, center = false) =>
    groups[groups.length - 1]!.lines.push({ text, strong, center });
  if ('events' in data) {
    line(data.propertyName, true, true);
    line('BREAKFAST EXCEPTIONS', true, true);
    line(day + ' · ' + data.zone, false, true);
    line('Prepared by ' + staff + ' · Internal use only');
    if (!data.events.length) line('No exceptions or approval activity.');
    for (const e of data.events) {
      section(e.day + ' · ' + (e.room ? 'Room ' + e.room : 'Service') + ' · ' + e.action);
      line(new Date(e.at).toLocaleTimeString('en-GB', { timeZone: data.zone }) + ' · ' + e.by);
      if (e.positions?.length) line('Guest ' + e.positions.join(', '));
      if (e.next || e.previous) line((e.previous || 'New') + ' to ' + (e.next || 'Cleared'));
      if (e.reason) line(e.reason);
    }
    return groups;
  }
  if ('totals' in data) {
    const t = data.totals;
    line(data.propertyName, true, true);
    line(data.title.toUpperCase() + ' BREAKFAST SUMMARY', true, true);
    line(day + ' · ' + data.zone, false, true);
    line('Prepared by ' + staff + ' · Internal use only');
    section('SERVICE TOTALS');
    line(data.days.length + ' of ' + data.calendarDays + ' days with records');
    line(t.occupied + ' occupied room-days · ' + t.vacant + ' vacant room-days');
    line(t.guests + ' guest entries · ' + t.served + ' served', true);
    line(t.dineIn + ' dine-in · ' + t.delivered + ' served in room');
    line(t.declined + ' declined · ' + t.missed + ' no-show');
    line(t.waiting + ' waiting · ' + t.pending + ' pending approval');
    line(t.requested + ' requested · ' + t.ready + ' ready');
    if (t.automatic || t.approved || t.rejected)
      line(
        'Extras · ' +
          (t.automatic ?? 0) +
          ' automatic · ' +
          (t.approved ?? 0) +
          ' approved · ' +
          (t.rejected ?? 0) +
          ' rejected',
      );
    section('MEALS SERVED');
    if (!data.meals.length) line('No meals served');
    for (const m of data.meals) line(m.count + ' x ' + m.name);
    if (data.financial !== false) {
      section('DELIVERY CHARGES · NGN');
      line(t.deliveries + ' bills · ' + t.units + ' charge units');
      for (const m of data.methods)
        line(
          (m.method === 'manual_pos'
            ? 'POS'
            : m.method === 'manual_transfer'
              ? 'Transfer'
              : m.method) +
            ' · billed ' +
            money(m.billed) +
            ' · due ' +
            money(m.due),
        );
      line('Billed · ' + money(t.billed), true);
      line('Current balance due · ' + money(t.due), true);
    }
    if (data.days.length) {
      section('DAILY BREAKDOWN');
      for (const d of data.days) {
        line(d.day + ' · ' + d.served + ' of ' + d.guests + ' served', true);
        line(
          d.dineIn +
            ' dine-in · ' +
            d.delivered +
            ' in room · ' +
            d.declined +
            ' declined · ' +
            d.missed +
            ' no-show',
        );
        if (data.financial !== false && d.billed)
          line('Billed ' + money(d.billed) + ' · due ' + money(d.due));
      }
    }
    line('Only recorded rooms are counted. Missing days are not counted as no-shows.');
    return groups;
  }
  const people = data.rooms.flatMap((r) => r.people ?? []);
  const rooms = dailyRooms(data);
  const bills = data.bills.filter((b) => !['voided', 'expired', 'cancelled'].includes(b.status));
  line(data.propertyName, true, true);
  line('BREAKFAST SUMMARY', true, true);
  line(data.day + ' · ' + data.zone, false, true);
  line('Prepared by ' + staff);
  line('Internal use only');
  const eligible = people.filter((p) => p.decision !== 'rejected');
  const served = eligible.filter((p) => p.status === 'served');
  const service: NonNullable<Group['tiles']> = [
    ['Confirmed', rooms.confirmed.length],
    ['Delivered', rooms.delivered.length],
    ['Unconfirmed', rooms.unconfirmed.length],
    ['No show', rooms.missed.length],
    ['Rooms', data.rooms.length],
    ['Vacant', data.rooms.filter((r) => r.people?.length === 0).length],
    ['Guests', people.length],
    ['Served', served.length],
    ['Dine-in', served.filter((p) => p.mode === 'restaurant').length],
    ['Served in room', served.filter((p) => p.mode === 'delivery').length],
    ['Declined', eligible.filter((p) => p.status === 'declined').length],
    ['Guest no-shows', eligible.filter((p) => p.status === 'missed').length],
  ];
  for (const [status, label] of Object.entries({
    waiting: 'Waiting',
    pending: 'Pending approval',
    requested: 'Requested',
    ready: 'Ready',
  })) {
    const count = eligible.filter((p) => p.status === status).length;
    if (count) service.push([label, count]);
  }
  for (const kind of ['approved', 'automatic', 'rejected']) {
    const count = people.filter((p) => p.decision === kind).length;
    if (count) service.push(['Extras ' + kind, count]);
  }
  groups.push({ title: 'ROOMS & SERVICE', tiles: service, lines: [] });
  section('MEALS SERVED');
  const meals = new Map<string, number>();
  for (const p of served) {
    const name = p.meal || 'Unspecified';
    meals.set(name, (meals.get(name) ?? 0) + 1);
  }
  if (!meals.size) line('No meals served');
  for (const [meal, n] of meals) line(n + ' x ' + meal);
  if (data.rights.financial) {
    const total = (key: 'total' | 'due' | 'quantity') => bills.reduce((n, b) => n + b[key], 0);
    const charges: NonNullable<Group['tiles']> = [
      ['Billed', money(total('total'))],
      ['Balance due', money(total('due'))],
      ['Deliveries', bills.length],
      ['Charge units', total('quantity')],
    ];
    if (bills.every((b) => b.collected)) {
      const labels = {
        pos: 'POS',
        cash: 'Cash',
        transfer: 'Transfer',
        online: 'Online',
        room: 'Room posting',
        credits: 'Credits',
      };
      for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
        const amount = bills.reduce((n, b) => n + b.collected![key], 0);
        if (amount || ['pos', 'cash', 'transfer', 'online'].includes(key))
          charges.push([labels[key], money(amount)]);
      }
    }
    groups.push({ title: 'DELIVERY CHARGES · NGN', tiles: charges, lines: [] });
  }
  const list = (numbers: string[]) => numbers.join(', ') || 'None';
  section('CONFIRMED ROOMS');
  line(list(rooms.confirmed));
  if (data.rights.financial && rooms.delivered.length) {
    groups.push({ title: 'ROOM DELIVERED TO', deliveries: deliveryRows(data), lines: [] });
  } else {
    section('ROOM DELIVERED TO');
    line(list(rooms.delivered));
  }
  section('UNCONFIRMED ROOMS (NO SHOW)');
  line(
    list(
      [...new Set([...rooms.unconfirmed, ...rooms.missed])].sort((a, b) =>
        a.localeCompare(b, 'en', { numeric: true }),
      ),
    ),
  );

  return groups;
}
