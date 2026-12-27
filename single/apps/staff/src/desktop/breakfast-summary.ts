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
type DeliveryRow = {
  room: string;
  order: string;
  record?: string;
  status: string;
  quantity?: number;
};
type Group = {
  title: string;
  lines: { text: string; strong: boolean; center: boolean }[];
  columns?: 2 | 3;
  tiles?: [string, string | number][];
  deliveries?: DeliveryRow[];
};

function deliveryRows(
  data: Board,
  service: 'delivery' | 'breakfast' | 'protein' = 'delivery',
): DeliveryRow[] {
  const bills = new Map(data.bills.map((b) => [b.id, b]));
  return data.rooms
    .flatMap((room) => {
      const orders = new Set<string | undefined>();
      for (const person of room.people ?? []) {
        if (person.decision === 'rejected') continue;
        if (service === 'delivery') {
          if (person.status === 'served' && person.mode === 'delivery') orders.add(person.orderId);
        } else {
          if (person.orderId) orders.add(person.orderId);
          for (const id of person.extraOrderIds ?? []) orders.add(id);
        }
      }
      return Array.from(orders).flatMap((id): DeliveryRow[] => {
        const bill = id && bills.get(id);
        if (!bill)
          return service === 'delivery'
            ? [{ room: room.number, order: 'Unavailable', status: 'CHECK' }]
            : [];
        const qty = bill.lines?.reduce((n, l) => n + (l.service === service ? l.quantity : 0), 0);
        if (service !== 'delivery' && !qty) return [];
        const status = ['cancelled', 'voided', 'expired', 'refunded'].includes(bill.status)
          ? bill.status.toUpperCase()
          : bill.paymentState === 'owner' || bill.method === 'owner_internal'
            ? 'EXECUTIVE'
            : bill.paymentState === 'no_charge' || !bill.total
              ? 'NO CHARGE'
              : bill.due > 0
                ? 'NOT PAID'
                : 'PAID';
        return [
          {
            room: room.number,
            order: bill.number,
            record: bill.dailyNumber,
            status,
            ...(service !== 'delivery' && qty ? { quantity: qty } : {}),
          },
        ];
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
    if (data.financial !== false) {
      line('Extra Complimentary Breakfast · ' + (t.extraBreakfast ?? 0));
      line('Extra Breakfast Protein · ' + (t.extraProtein ?? 0));
    }
    section('MEALS SERVED');
    if (!data.meals.length) line('No meals served');
    for (const m of data.meals) line(m.count + ' x ' + m.name);
    if (data.financial !== false) {
      section('PAYMENTS REPORT · NGN');
      if (t.executiveOrders)
        line('Executive orders · ' + t.executiveOrders + ' · ' + money(t.executiveMinor ?? 0));
      if (t.extraBreakfast || t.extraProtein) {
        line('Room delivery · ' + t.units + ' × · ' + money(t.deliveryMinor ?? 0));
        line(
          'Extra Complimentary Breakfast · ' +
            (t.extraBreakfast ?? 0) +
            ' · ' +
            money(t.breakfastMinor ?? 0),
        );
        line(
          'Extra Breakfast Protein · ' + (t.extraProtein ?? 0) + ' · ' + money(t.proteinMinor ?? 0),
        );
      } else line(t.deliveries + ' bills · ' + t.units + ' charge units');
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
  line('BREAKFAST DAILY SUMMARY', true, true);
  line(data.day + ' · ' + data.zone, false, true);
  line('Prepared by ' + staff);
  line('Internal use only');
  const eligible = people.filter((p) => p.decision !== 'rejected');
  const served = eligible.filter((p) => p.status === 'served');
  const service: NonNullable<Group['tiles']> = [
    ['Rooms', data.rooms.length],
    ['Confirmed', rooms.confirmed.length],
    ['Unconfirmed', rooms.unconfirmed.length],
    ['Vacant', data.rooms.filter((r) => r.people?.length === 0).length],
    ['No show', rooms.missed.length],
    ['Delivered', rooms.delivered.length],
    ['Guests', eligible.length],
    ['Served', served.length],
    ['Dine-in', served.filter((p) => p.mode === 'restaurant').length],
  ];
  const extras = [
    ['breakfast', 'Extra Complimentary Breakfast'],
    ['protein', 'Extra Breakfast Protein'],
  ] as const;
  const items = bills.flatMap((b) =>
    (b.lines ?? []).map((l) => ({ ...l, total: b.method === 'owner_internal' ? 0 : l.total })),
  );
  if (data.rights.financial) {
    for (const [key, label] of extras)
      service.push([label, items.reduce((n, l) => n + (l.service === key ? l.quantity : 0), 0)]);
    service.push(['Delivery units', bills.reduce((n, b) => n + b.quantity, 0)]);
  }
  groups.push({ title: 'ROOMS & SERVICE', columns: 3, tiles: service, lines: [] });
  section('MEALS SERVED');
  const meals = new Map<string, number>();
  for (const p of served) {
    const name = p.meal || 'Unspecified';
    meals.set(name, (meals.get(name) ?? 0) + 1);
  }
  if (!meals.size) line('No meals served');
  for (const [meal, n] of meals) line(n + ' x ' + meal);
  if (data.rights.financial) {
    const commercial = bills.filter((b) => b.method !== 'owner_internal');
    const total = (key: 'total' | 'due') => commercial.reduce((n, b) => n + b[key], 0);
    let largest = Math.max(Math.abs(total('total')), Math.abs(total('due')));
    const charges: NonNullable<Group['tiles']> = [
      ['Billed', money(total('total'))],
      ['Balance due', money(total('due'))],
    ];
    if (commercial.length !== bills.length)
      charges.push([
        'Executive',
        money(bills.filter((b) => b.method === 'owner_internal').reduce((s, b) => s + b.total, 0)),
      ]);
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
        largest = Math.max(largest, Math.abs(amount));
        if (amount || ['pos', 'cash', 'transfer', 'online'].includes(key))
          charges.push([labels[key], money(amount)]);
      }
    }
    for (const [key, label] of [['delivery', 'Room delivery'], ...extras] as const) {
      const value = items.reduce((n, l) => n + (l.service === key ? l.total : 0), 0);
      largest = Math.max(largest, Math.abs(value));
      charges.push([label, money(value)]);
    }
    groups.push({
      title: 'DAILY PAYMENTS REPORT · NGN',
      columns: largest < 99_999_900 ? 3 : 2,
      tiles: charges,
      lines: [],
    });
  }
  const list = (numbers: string[]) => numbers.join(', ') || 'None';
  section('CONFIRMED ROOMS');
  line(list(rooms.confirmed));
  if (data.rights.financial && rooms.delivered.length) {
    groups.push({ title: 'ROOMS DELIVERED TO', deliveries: deliveryRows(data), lines: [] });
  } else {
    section('ROOMS DELIVERED TO');
    line(list(rooms.delivered));
  }
  if (data.rights.financial) {
    for (const [key, label] of extras) {
      const rows = deliveryRows(data, key);
      const title = label.toUpperCase();
      if (rows.length) groups.push({ title, deliveries: rows, lines: [] });
      else {
        section(title);
        line('None');
      }
    }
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
