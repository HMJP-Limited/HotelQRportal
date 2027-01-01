import { pos, receiptPrinter } from '../../desktop/bridge.js';
import { route, loadRules } from '../../desktop/print-rules.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { browserDocument } from '../assisted-orders/order-document.js';
import type { Daily } from './daily.js';
export type Notice = {
  id: string;
  action: string;
  created: string;
  state?: string;
  name?: string;
  detail: { number: string; note: string };
};
export const endpoint = (site: string) => '/api/v1/staff/outlet/' + site + '/kitchen-operations';
export const save = (site: string, input: object) =>
  api(endpoint(site), {
    method: 'POST',
    body: JSON.stringify({ request: crypto.randomUUID(), ...input }),
  });
export async function preflight(site: string) {
  if (!pos) throw Error('Open Desktop');
  const [rows, devices] = await Promise.all([loadRules(site), pos.printers()]);
  const rules = await route(site, 'preflight', { kind: 'kot', rules: rows }, devices);
  if (rules.original?.copies === 0) throw Error('Printing disabled');
  const name = rules.original?.printer || receiptPrinter();
  if (!devices.includes(name)) throw Error('Printer unavailable');
  return rows;
}
export async function output(
  site: string,
  title: string,
  lines: string[],
  mode: string,
  notice?: Notice,
) {
  const user = currentUser()!;
  const d = await api<Daily>('/api/v1/staff/outlet/' + site + '/kds-daily');
  const { documentPdf, rollPaper } = await import('../../desktop/summary-document.js');
  const thermal = mode === 'POS';
  const bytes = await documentPdf(
    { ...d, operator: user.name, kind: 'X', title, reportDate: d.day, stationLines: lines },
    'main',
    thermal ? rollPaper(d.paper) : 'a4',
  );
  const ref = 'Kitchen-' + (notice?.id ?? d.day);
  if (!pos || mode === 'PDF')
    return browserDocument(
      new Blob([bytes], { type: 'application/pdf' }),
      ref + '.pdf',
      mode !== 'PDF',
    );
  if (notice) {
    await preflight(site);
    await save(site, { action: 'printing', subject: notice.id });
  }
  let ok = false;
  try {
    const result = await pos.print(
      bytes,
      ref,
      site,
      user.id,
      notice ? 'change:' + notice.id : undefined,
      d.zone,
      { kind: notice ? 'kot' : 'summary', a4: !thermal, embedded: notice ? 1 : d.style?.copies },
    );
    ok = !!result?.startsWith('Submitted to Windows');
    return result ?? 'Check the printer.';
  } finally {
    if (notice) await save(site, { action: ok ? 'printed' : 'uncertain', subject: notice.id });
  }
}
export function change(site: string, n: Notice) {
  return output(
    site,
    n.action === 'cancel' ? 'CANCEL TICKET' : 'AMENDED TICKET',
    [
      '#' + n.detail.number,
      n.created,
      n.detail.note,
      'Review the live ticket before preparation.',
      'Kitchen staff ____________________',
    ],
    'POS',
    n,
  );
}
