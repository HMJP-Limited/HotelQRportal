import { cashierAccess } from '@hotelqr/contracts';
import { api } from '../../lib/api.js';
import { pos } from '../../desktop/bridge.js';
import { currentUser } from '../../lib/auth.js';
import { fetchPrintPdf } from '../../lib/api.js';

export async function orderDocument(outletId: string, reference: string, options = '') {
  const id = currentUser()?.id;
  const kind = new URLSearchParams(options).get('document');
  const cashier = currentUser()?.roles.some(
    (r) => cashierAccess(r) && (!r.outletId || r.outletId === outletId),
  );
  if (id && cashier && (!kind || kind === 'check')) {
    // A plain check is still printable when the pool is unavailable.
    await api(
      '/api/v1/staff/outlets/' + encodeURIComponent(outletId) + '/collections/prepare-check',
      { method: 'POST', body: JSON.stringify({ reference: reference.trim() }) },
    ).catch(() => undefined);
    if (currentUser()?.id !== id) throw Error('Sign in before printing.');
  }
  const pdf = fetchPrintPdf(
    '/api/v1/staff/assisted-orders/outlets/' +
      encodeURIComponent(outletId) +
      '/print/' +
      encodeURIComponent(reference.trim()) +
      '?' +
      [options, pos ? 'output=desktop' : 'output=web'].filter(Boolean).join('&'),
  );
  return pdf.then((file) => {
    if (id && !pos && currentUser()?.id === id) {
      try {
        const rows = recentPdf(id, outletId);
        const row = {
          ref: reference,
          at: Date.now(),
          state: new URLSearchParams(options).get('document') || 'Bill or receipt',
        };
        sessionStorage.setItem(
          'hotelqr.pdf.' + id + '.' + outletId,
          JSON.stringify([row, ...rows].slice(0, 50)),
        );
        window.dispatchEvent(new Event('hotelqr-document'));
      } catch {
        /* Printing remains available when session storage is disabled. */
      }
    }
    return file;
  });
}

export async function submitDocument(
  blob: Blob,
  name: string,
  outletId: string,
  operator: string,
  reference: string,
  kind: string,
  eventId?: string,
  reprint = false,
  zone?: string,
  embedded = 1,
  source = kind,
  rules?: import('@hotelqr/contracts').OutletRule[],
) {
  if (!pos || currentUser()?.id !== operator) throw Error('Sign in before printing.');
  const log = (submitted: boolean, repeat: boolean) => {
    if (currentUser()?.id === operator)
      void api('/api/v1/staff/assisted-orders/outlets/' + outletId + '/print-result', {
        method: 'POST',
        body: JSON.stringify({ kind, reference, submitted, reprint: repeat }),
      }).catch(() => undefined);
  };
  try {
    const bytes = await blob.arrayBuffer();
    let result = await pos.print(bytes, name, outletId, operator, eventId, zone, {
      kind: source,
      rules,
      embedded,
      repeat: reprint,
    });
    if (result === null) {
      // Use the same authorized outlet clock as staff activity. An original never needs this lookup.
      const { zone } = await api<{ zone: string }>(
        '/api/v1/staff/mobile/activity/' + encodeURIComponent(outletId),
      );
      if (!zone) throw Error('Could not confirm the hotel time zone. Retry the reprint.');
      if (currentUser()?.id !== operator) throw Error('Sign in before printing.');
      result = await pos.print(bytes, name, outletId, operator, eventId, zone, {
        kind: source,
        rules,
        embedded,
        repeat: reprint,
      });
      if (result === null) throw Error('Could not confirm the hotel time zone. Retry the reprint.');
    }
    if (result.startsWith('Submitted to Windows')) log(true, reprint || result.includes('reprint'));
    return result;
  } catch (error) {
    log(false, reprint);
    throw error;
  }
}
// Resolve this job's routing during PDF generation, without persisting settings across jobs.
// A failed lookup is retried by the normal bridge before anything reaches the spooler.
export async function printableOrder(
  outletId: string,
  reference: string,
  options: string,
  preflightRules?: import('@hotelqr/contracts').OutletRule[],
) {
  const params = new URLSearchParams(options);
  const save =
    params.get('paper') === 'a4' ||
    ['digital', 'reconciliation'].includes(params.get('document') ?? '');
  const [file, rules] = await Promise.all([
    orderDocument(outletId, reference, [options, 'print=1'].filter(Boolean).join('&')),
    preflightRules ??
      (pos && !pos.practice && !save
        ? import('../../desktop/print-rules.js')
            .then((m) => m.loadRules(outletId))
            .catch(() => undefined)
        : undefined),
  ]);
  return { ...file, rules, save };
}
export async function printPosOrder(
  outletId: string,
  reference: string,
  options = '',
  rules?: import('@hotelqr/contracts').OutletRule[],
) {
  const operator = currentUser()?.id;
  if (!operator) throw Error('Sign in before printing.');
  const {
    blob,
    name,
    zone,
    repeat,
    copies,
    rules: resolved,
    save,
  } = await printableOrder(outletId, reference, options, rules);
  const params = new URLSearchParams(options);
  if (params.has('autoKitchen') && (!pos || repeat))
    throw Error(
      'Original already issued or station unavailable. Check the printer before reprinting.',
    );
  if (!pos) return browserDocument(blob, name ?? reference + '.pdf', true);
  if (save) return pos.saveSummary(await blob.arrayBuffer(), 'pdf', operator, name);
  try {
    const message = await submitDocument(
      blob,
      name ?? reference,
      outletId,
      operator,
      reference,
      params.get('document') || (name?.startsWith('receipt-') ? 'sales' : 'check'),
      params.has('autoKitchen') ? 'kot:' + reference : undefined,
      repeat || params.get('reprint') === '1',
      zone,
      copies,
      undefined,
      resolved,
    );
    return message;
  } finally {
    window.dispatchEvent(new Event('hotelqr-document'));
  }
}

export function browserDocument(blob: Blob, name: string, print: boolean) {
  const href = URL.createObjectURL(blob);
  const download = () => {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
  };
  if (!print) download();
  else {
    const viewer = window.open('about:blank', '_blank');
    if (viewer) {
      viewer.opener = null;
      viewer.location.replace(href);
    } else download();
  }
  window.setTimeout(() => URL.revokeObjectURL(href), 120000);
  return print ? 'Use Print in the opened or downloaded PDF.' : 'Download requested.';
}

export function recentPdf(
  user: string,
  outlet: string,
): { ref: string; at: number; state: string }[] {
  return JSON.parse(sessionStorage.getItem('hotelqr.pdf.' + user + '.' + outlet) ?? '[]');
}
