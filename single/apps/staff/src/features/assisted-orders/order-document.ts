import { pos } from '../../desktop/bridge.js';
import { currentUser } from '../../lib/auth.js';
import { fetchPrintPdf } from '../../lib/api.js';

export function orderDocument(outletId: string, reference: string, options = '') {
  return fetchPrintPdf(
    '/api/v1/staff/assisted-orders/outlets/' +
      encodeURIComponent(outletId) +
      '/print/' +
      encodeURIComponent(reference.trim()) +
      (options ? '?' + options : ''),
  );
}

export async function printPosOrder(outletId: string, reference: string, options = '') {
  const operator = currentUser()?.id;
  if (!pos || !operator) throw Error('Sign in before printing.');
  const { blob, name } = await orderDocument(outletId, reference, options);
  const params = new URLSearchParams(options);
  if (
    params.get('paper') === 'a4' ||
    ['digital', 'reconciliation'].includes(params.get('document') ?? '')
  )
    return pos.saveSummary(await blob.arrayBuffer(), 'pdf', operator, name);
  return pos.print(await blob.arrayBuffer(), name ?? reference, outletId, operator);
}
