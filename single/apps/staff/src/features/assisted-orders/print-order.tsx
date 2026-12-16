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
import { fetchPrintPdf } from '../../lib/api.js';

export function PrintOrder({
  outletId,
  reference,
  label = 'Print bill or receipt',
}: {
  outletId: string;
  reference: string;
  label?: string;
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
    const preview = inApp() ? null : window.open('about:blank', '_blank');
    if (preview) {
      preview.opener = null;
      preview.document.title = 'Preparing print preview';
      preview.document.body.textContent = 'Preparing order document…';
    }
    setBusy(true);
    setError('');
    setFallback('');
    try {
      const pdf = await fetchPrintPdf(
        '/api/v1/staff/assisted-orders/outlets/' +
          encodeURIComponent(outletId) +
          '/print/' +
          encodeURIComponent(reference.trim()),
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
        className="ops-button"
        type="button"
        disabled={busy || !outletId || !reference.trim()}
        onClick={() => void openDocument()}
      >
        <Printer size={16} aria-hidden />
        {busy ? 'Preparing document…' : label}
      </button>
      {devices.data?.counter && (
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
  return (
    <section className="assisted-panel cashier-reprint">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Printer aria-hidden size={21} />
        </span>
        <h2>Print an order document</h2>
      </header>
      <p>
        Enter the order number to open its guest bill or payment receipt. Use the PDF viewer to
        print.
      </p>
      <label>
        Order number
        <input value={number} maxLength={80} onChange={(e) => setNumber(e.target.value)} />
      </label>
      <PrintOrder key={number} outletId={outletId} reference={number} />
    </section>
  );
}
