import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { pos } from '../../desktop/bridge.js';
import {
  browserDocument,
  printPosOrder,
  printableOrder,
} from '../assisted-orders/order-document.js';
import { version } from './bulk.js';
import { stationName, type Ticket, type TicketItem } from './types.js';
import type { Daily } from './daily.js';

export type Entry = { ticket: Ticket; items: TicketItem[] };
export const printActions = {
  selected: 'Print selected tickets',
  filtered: 'Print all filtered tickets',
  list: 'Print consolidated preparation list',
  repeat: 'Reprint selected tickets',
};
export type PrintBatch = { mode: keyof typeof printActions; rows: Entry[]; reason?: string };
export function needsReason({ mode, rows }: PrintBatch) {
  return (
    !!pos &&
    mode !== 'list' &&
    rows.some(({ ticket }) => ticket.route && ticket.route.printState !== 'pending')
  );
}
export function documents(items: TicketItem[]) {
  return [
    ...new Set(
      items
        .filter((i) => !i.menuItemSnapshot.serviceType)
        .map((i) => (i.outletMenuItem.kitchenStation === 'bar' ? 'bot' : 'kot')),
    ),
  ];
}

export function prepLines(rows: Entry[]) {
  const groups = new Map<string, { name: string; units: number; details: string[] }>();
  let total = 0;
  for (const { ticket, items } of rows) {
    for (const i of items) {
      if (['cancelled', 'voided', 'done'].includes(i.status) || i.menuItemSnapshot.serviceType)
        continue;
      const s = i.menuItemSnapshot;
      const station = i.outletMenuItem.kitchenStation;
      const key = JSON.stringify([station, i.outletMenuItemId, s.name]);
      const group = groups.get(key) ?? {
        name: (s.name || 'Item') + ' · ' + stationName(station),
        units: 0,
        details: [] as string[],
      };
      group.units += i.quantity;
      total += i.quantity;
      const alerts = [...(s.allergenTags ?? []), ...(s.allergenAcknowledgements ?? [])];
      group.details.push(
        '#' + ticket.number + ' · ' + i.quantity + ' units',
        ...(alerts.length ? ['ALLERGY · ' + [...new Set(alerts)].join(', ')] : []),
        ...(s.modifiers?.length
          ? ['Check options on the individual ticket before preparing.']
          : []),
        ...[ticket.notes, s.notes].filter((n): n is string => !!n).map((n) => 'Note · ' + n),
      );
      groups.set(key, group);
    }
  }
  if (!total) throw Error('No unfinished items in these tickets.');
  return [
    'Planning only. Check individual tickets before preparation.',
    'TOTAL OPEN UNITS   ' + total,
    ...[...groups.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((g) => ['TOTAL ' + g.units + ' × ' + g.name, ...g.details]),
    'I certify that I checked the outstanding quantities, instructions and allergies against the individual tickets.',
    'Kitchen staff __________________',
    'Signature _____________________',
    'Date / time ____________________',
  ];
}

export async function printBatch(
  { mode, rows, reason }: PrintBatch,
  outlet: string,
  operator: string,
  progress: (text: string) => void,
) {
  const check = () => {
    if (!navigator.onLine || currentUser()?.id !== operator)
      throw Error('Connection or operator changed.');
  };
  check();
  const live = await api<Ticket[]>('/api/v1/staff/outlet/' + outlet + '/kds?routed=1');
  const byId = new Map(live.map((t) => [t.id, t]));
  const stale = rows.filter(({ ticket: t }) => {
    const fresh = byId.get(t.id);
    return !fresh || version(fresh) !== version(t);
  });
  if (stale.length)
    throw Error(
      'Queue changed. Review ' +
        stale.map((r) => '#' + r.ticket.number).join(', ') +
        '. Nothing sent.',
    );
  check();
  if (mode === 'list') {
    const lines = prepLines(rows);
    const [{ documentPdf, rollPaper }, report] = await Promise.all([
      import('../../desktop/summary-document.js'),
      api<Daily>('/api/v1/staff/outlet/' + outlet + '/kds-daily'),
    ]);
    check();
    const bytes = await documentPdf(
      {
        ...report,
        operator: currentUser()!.name,
        kind: 'X',
        title: 'KITCHEN PREPARATION LIST',
        reportDate: report.day,
        stationLines: lines,
      },
      'main',
      rollPaper(report.paper),
    );
    check();
    const ref = 'Kitchen-preparation-' + report.day;
    if (!pos)
      return browserDocument(new Blob([bytes], { type: 'application/pdf' }), ref + '.pdf', true);
    const result = await pos.print(bytes, ref, outlet, operator, undefined, report.zone, {
      kind: 'summary',
      embedded: report.style?.copies,
    });
    if (!result?.startsWith('Submitted to Windows'))
      throw Error(result || 'Check the printer before retrying.');
    return result;
  }
  const jobs = rows.flatMap(({ ticket, items }) =>
    (ticket.route ? [ticket.route.section === 'food' ? 'kot' : 'bot'] : documents(items)).map(
      (kind) => ({ ticket, kind }),
    ),
  );
  if (!jobs.length) throw Error('No printable tickets.');
  const routed = jobs.filter((j) => j.ticket.route);
  if (needsReason({ mode, rows }) && (!reason || reason.trim().length < 5 || reason.length > 200))
    throw Error('Enter a reprint reason of 5–200 characters. Nothing sent.');
  const board = routed.length
    ? await api<{ tickets: import('../preparation.js').Ticket[] }>(
        '/api/v1/staff/pos-operations/' +
          routed[0]!.ticket.route!.property +
          '/tickets?receiver=' +
          encodeURIComponent(outlet),
      )
    : undefined;
  const bundle = pos ? null : await (await import('pdf-lib')).PDFDocument.create();
  const browserPdf = async (partial: boolean) => {
    if (!bundle) throw Error('Browser print unavailable.');
    const bytes = await bundle.save();
    if (currentUser()?.id !== operator) throw Error('Operator changed. Sign in again.');
    return browserDocument(
      new Blob([bytes.slice().buffer], { type: 'application/pdf' }),
      'Kitchen-' + mode + (partial ? '-partial' : '') + '.pdf',
      true,
    );
  };
  let sent = 0;
  for (const { ticket, kind } of jobs) {
    const label = '#' + ticket.number + ' ' + kind.toUpperCase();
    progress('Preparing ' + label + ' · ' + (sent + 1) + ' of ' + jobs.length);
    const options = 'document=' + kind + (mode === 'repeat' ? '&reprint=1' : '');
    try {
      check();
      if (ticket.route) {
        const t = board?.tickets.find(
          (r) =>
            r.id === ticket.id &&
            r.destination === outlet &&
            r.work &&
            !r.archived_at &&
            r.revision === ticket.revision,
        );
        if (
          !t ||
          t.print_state !== ticket.route.printState ||
          ticket.mixedStation ||
          t.lines.length !== ticket.items.length ||
          !['waiting', 'accepted', 'preparing'].includes(t.stage)
        )
          throw Error('Ticket changed or restricted. Refresh first.');
        const { renderPortion, printTicket } = await import('../preparation.js');
        check();
        if (bundle) {
          const { bytes } = await renderPortion(t, operator, true);
          const { PDFDocument } = await import('pdf-lib');
          const doc = await PDFDocument.load(bytes);
          for (const page of await bundle.copyPages(doc, doc.getPageIndices()))
            bundle.addPage(page);
        } else {
          const repeat = t.print_state !== 'pending';
          const path = '/api/v1/staff/pos-operations/' + ticket.route.property + '/tickets/' + t.id;
          const send = (action: string) =>
            api(path, {
              method: 'POST',
              body: JSON.stringify({
                action,
                revision: t.revision,
                reason: action === 'reprint' ? reason : undefined,
              }),
            });
          await send(repeat ? 'reprint' : 'claim');
          try {
            await printTicket(t, operator, repeat, false);
          } catch (e) {
            await send('failed');
            throw e;
          }
          await send('sent');
        }
      } else if (bundle) {
        const { blob, repeat } = await printableOrder(outlet, ticket.id, options);
        if (mode === 'repeat' && !repeat) throw Error('Reprint mark missing.');
        const { PDFDocument } = await import('pdf-lib');
        const doc = await PDFDocument.load(await blob.arrayBuffer());
        for (const page of await bundle.copyPages(doc, doc.getPageIndices())) bundle.addPage(page);
      } else {
        const result = await printPosOrder(outlet, ticket.id, options);
        if (!result.startsWith('Submitted to Windows')) throw Error(result);
      }
      sent++;
    } catch (error) {
      const partial = bundle && sent > 0 && currentUser()?.id === operator;
      if (partial) await browserPdf(true);
      throw Error(
        (bundle
          ? partial
            ? sent + ' of ' + jobs.length + ' documents in the partial PDF.'
            : 'No combined PDF issued.'
          : sent + ' of ' + jobs.length + ' submitted to Windows.') +
          ' Stopped at ' +
          label +
          '. ' +
          (error instanceof Error ? error.message : 'Check output.') +
          ' Check before retrying.',
      );
    }
  }
  if (bundle) return browserPdf(false);
  return sent + ' ticket documents submitted to Windows.';
}
