import { OrderNotes } from './order-notes.js';
import { EditUnpaid } from './edit-unpaid.js';
import { currentUser } from '../../lib/auth.js';
import { pos } from '../../desktop/bridge.js';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export function useEquipment(outletId: string) {
  const path = '/api/v1/staff/outlets/' + outletId + '/equipment';
  return useQuery({
    queryKey: [path],
    enabled: !!outletId,
    staleTime: 60000,
    retry: false,
    queryFn: () => api<{ counter: boolean; terminal: boolean }>(path),
  });
}
import { inApp, printPDF } from '../../lib/mobile.js';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { submitDocument, orderDocument, printPosOrder, printableOrder } from './order-document.js';

// Run only after financial confirmation, never on refresh, remount or an unconfirmed attempt.
export async function automaticReceipt(outletId: string, reference: string, eventId: string) {
  if (!pos || pos.practice) return '';
  try {
    if (
      !(
        await api<{ sales: boolean }>(
          '/api/v1/staff/assisted-orders/outlets/' + outletId + '/print-policy',
        )
      ).sales
    )
      return '';

    const operator = currentUser()?.id;
    if (!operator) throw Error();
    const { blob, name, copies, zone, rules } = await printableOrder(outletId, reference, '');
    if (!name?.startsWith('receipt-')) throw Error();
    return (
      ' ' +
      (await submitDocument(
        blob,
        name,
        outletId,
        operator,
        reference,
        'sales',
        eventId,
        false,
        zone,
        copies,
        undefined,
        rules,
      ))
    );
  } catch {
    return ' Receipt unconfirmed. Check printer before reprinting. Do not collect again.';
  }
}

function savePdf(options: string) {
  return new URLSearchParams(options).get('paper') === 'a4';
}

export function PrintOrder({
  outletId,
  reference,
  label = 'Print',
  options = '',
}: {
  outletId: string;
  reference: string;
  label?: string;
  options?: string;
}) {
  const devices = useEquipment(outletId);
  const [notice, tell] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fallback, setFallback] = useState('');
  useEffect(
    () => () => {
      if (fallback) URL.revokeObjectURL(fallback);
    },
    [fallback],
  );
  async function openDocument() {
    const preview = inApp() || pos ? null : window.open('about:blank', '_blank');
    if (preview) {
      preview.opener = null;
      preview.document.title = 'Preparing print preview';
      preview.document.body.textContent = 'Preparing order document…';
    }
    setBusy(true);
    tell('');
    setError('');
    setFallback('');
    try {
      if (pos) {
        tell(await printPosOrder(outletId, reference, options));
        return;
      }
      const { blob: pdf } = await orderDocument(
        outletId,
        reference,
        savePdf(options) ? options : [options, 'print=1'].filter(Boolean).join('&'),
      );
      if (inApp()) return await printPDF(pdf);
      const url = URL.createObjectURL(pdf);
      if (preview && !preview.closed) {
        preview.location.replace(url);
        const timer = window.setInterval(() => {
          if (preview.closed) {
            URL.revokeObjectURL(url);
            window.clearInterval(timer);
          }
        }, 5000);
      } else setFallback(url);
    } catch (e) {
      preview?.close();
      setError(e instanceof Error ? e.message : 'Could not prepare the order document.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="order-print-action">
      <button
        className="ops-button order-action action-print"
        type="button"
        disabled={busy || !outletId || !reference.trim()}
        onClick={() => void openDocument()}
      >
        <Printer size={16} aria-hidden />
        {busy ? (pos ? 'Printing…' : 'Preparing document…') : label}
      </button>
      {!options && devices.data?.counter && (
        <button
          className="ops-button"
          type="button"
          disabled={busy || !reference.trim()}
          onClick={async () => {
            setBusy(true);
            setError('');
            tell('');
            try {
              await api('/api/v1/staff/outlets/' + outletId + '/equipment/receipt', {
                method: 'POST',
                body: JSON.stringify({ reference, requestId: crypto.randomUUID() }),
              });
              tell('Sent to the outlet printer.');
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Check the counter printer.');
            } finally {
              setBusy(false);
            }
          }}
        >
          Print at counter
        </button>
      )}
      {notice && <span role="status">{notice}</span>}
      {fallback && (
        <a href={fallback} target="_blank" rel="noopener noreferrer">
          Open printable PDF
        </a>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export function PrintLookup({ outletId }: { outletId: string }) {
  const [number, setNumber] = useState('');
  const [document, choose] = useState('');
  const [copy, setCopy] = useState(false);
  const canReview = currentUser()?.roles.some(
    (r) =>
      ['group_admin', 'manager', 'property_admin'].includes(r.role) &&
      (!r.outletId || r.outletId === outletId),
  );
  const options = [document, !pos && copy ? 'reprint=1' : ''].filter(Boolean).join('&');
  const save = document.includes('paper=a4');

  return (
    <section className="assisted-panel cashier-reprint">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Printer aria-hidden size={21} />
        </span>
        <h2>Print an order document</h2>
      </header>
      <p>
        {pos
          ? 'Enter the order number to print a bill or receipt.'
          : 'Enter the order number to open its guest bill or payment receipt. Use the PDF viewer to print.'}
      </p>
      <div className="document-choice">
        <OrderNotes outletId={outletId} reference={number.trim().toUpperCase()} />
        <EditUnpaid outletId={outletId} reference={number.trim().toUpperCase()} />
        <label>
          Order number
          <input value={number} maxLength={80} onChange={(e) => setNumber(e.target.value)} />
        </label>
        <label>
          Document
          <select value={document} onChange={(e) => choose(e.target.value)}>
            <option value="">Automatic</option>
            <option value="document=check">Guest check</option>
            <option value="document=sales">Sales receipt</option>
            <option value="document=vat">VAT invoice</option>
            <option value="document=vat&paper=a4">VAT invoice · A4</option>
            <option value="document=digital&paper=a4">Digital receipt · A4</option>
            <option value="document=refund">Refund receipt</option>
            <option value="document=refund&paper=a4">Refund · A4</option>
            {canReview && (
              <>
                <option value="document=kot">Kitchen ticket</option>
                <option value="document=bot">Bar ticket</option>
                <option value="document=reconciliation&paper=a4">Reconciliation · A4</option>
              </>
            )}
          </select>
        </label>
        {!pos && (
          <label className="document-copy">
            <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
            Reprint
          </label>
        )}
      </div>
      <PrintOrder
        key={number + options}
        outletId={outletId}
        reference={number}
        options={options}
        label={options ? (save ? (pos ? 'Save PDF' : 'Open PDF') : 'Print') : undefined}
      />
    </section>
  );
}
