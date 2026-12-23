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
export function reportSections(data: BreakfastReport, staff: string) {
  const day = 'day' in data ? data.day : data.from + ' to ' + data.through;
  const money = (v: number) =>
    (v / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  type Line = { text: string; strong: boolean; center: boolean };
  const groups: { title: string; lines: Line[] }[] = [{ title: '', lines: [] }];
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
  const occupied = data.rooms.filter((r) => r.people?.length);
  const bills = data.bills.filter((b) => !['voided', 'expired', 'cancelled'].includes(b.status));
  line(data.propertyName, true, true);
  line('BREAKFAST SUMMARY', true, true);
  line(data.day + ' · ' + data.zone, false, true);
  line('Prepared by ' + staff);
  line('Internal use only');
  section('ROOMS & SERVICE');
  line(
    occupied.length +
      ' occupied · ' +
      data.rooms.filter((r) => r.people?.length === 0).length +
      ' vacant · ' +
      data.rooms.filter((r) => !r.people).length +
      ' unconfirmed',
  );
  line(
    people.length +
      ' guests · ' +
      people.filter((p) => p.status === 'served' && p.mode === 'restaurant').length +
      ' dine-in · ' +
      people.filter((p) => p.status === 'served' && p.mode === 'delivery').length +
      ' served in room',
  );
  for (const [key, name] of Object.entries({
    waiting: 'Waiting',
    pending: 'Pending approval',
    requested: 'Requested',
    ready: 'Ready',
    served: 'Served',
    declined: 'Declined',
    missed: 'No-show',
  })) {
    const n = people.filter((p) => p.status === key && p.decision !== 'rejected').length;
    if (n) line(name + ' · ' + n);
  }
  for (const kind of ['approved', 'automatic', 'rejected']) {
    const n = people.filter((p) => p.decision === kind).length;
    if (n) line('Extras ' + kind + ' · ' + n);
  }
  section('MEALS SERVED');
  const meals = new Map<string, number>();
  for (const p of people)
    if (p.status === 'served') {
      const name = p.meal || 'Unspecified';
      meals.set(name, (meals.get(name) ?? 0) + 1);
    }
  if (!meals.size) line('No meals served');
  for (const [meal, n] of meals) line(n + ' x ' + meal);
  if (data.rights.financial) {
    section('DELIVERY CHARGES · NGN');
    line(
      bills.length + ' deliveries · ' + bills.reduce((s, b) => s + b.quantity, 0) + ' charge units',
    );
    for (const method of new Set(bills.map((b) => b.method))) {
      const rows = bills.filter((b) => b.method === method);
      line(
        (method === 'manual_pos' ? 'POS' : method === 'manual_transfer' ? 'Transfer' : method) +
          ' · ' +
          money(rows.reduce((s, b) => s + b.total, 0)) +
          ' billed',
      );
    }
    line('Billed · ' + money(bills.reduce((s, b) => s + b.total, 0)), true);
    line('Balance due · ' + money(bills.reduce((s, b) => s + b.due, 0)), true);
  }
  const rooms = dailyRooms(data);
  const list = (numbers: string[]) => numbers.join(', ') || 'None';
  section('CONFIRMED ROOMS');
  line(list(rooms.confirmed));
  section('ROOM DELIVERED TO');
  line(list(rooms.delivered));
  section('UNCONFIRMED ROOMS (NO SHOW)');
  line('Unconfirmed: ' + list(rooms.unconfirmed));
  line('No show: ' + list(rooms.missed));
  return groups;
}
