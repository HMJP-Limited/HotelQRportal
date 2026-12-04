import { useEffect, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { MenuItem } from './types.js';
import { productDocument } from './product-document.js';
import { printProductDocument } from './print-product-document.js';
import { useWorkspace } from './context.js';

export function ProductExport({
  items,
  scope,
  outletId,
  single = false,
  disabled = false,
}: {
  items: MenuItem[];
  scope: string;
  outletId?: string;
  single?: boolean;
  disabled?: boolean;
}) {
  const { currentProperty, outlets } = useWorkspace();
  const [detailed, setDetailed] = useState(single);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const active = useRef<Worker | null>(null);
  useEffect(
    () => () => {
      active.current?.terminate();
      active.current = null;
    },
    [],
  );
  const unavailable = disabled || busy || !items.length || !outlets.isSuccess || outlets.isError;
  function generate(print: boolean) {
    if (unavailable || active.current) return;
    const finish = () => {
      active.current?.terminate();
      active.current = null;
      setBusy(false);
    };
    const fail = () => {
      setError('Could not prepare the PDF. Please retry.');
      finish();
    };
    try {
      setError('');
      const report = productDocument(
        items,
        currentProperty,
        outlets.data ?? [],
        scope,
        detailed,
        outletId,
      );
      if (print) {
        printProductDocument(report);
        return;
      }
      setBusy(true);
      const worker = new Worker(new URL('./product-pdf.worker.ts', import.meta.url), {
        type: 'module',
      });
      active.current = worker;
      worker.onerror = fail;
      worker.onmessage = (
        event: MessageEvent<{ pdf?: Blob; unavailable?: number; logoUnavailable?: boolean }>,
      ) => {
        if (!event.data.pdf) {
          fail();
          return;
        }
        const url = URL.createObjectURL(event.data.pdf);
        const anchor = document.createElement('a');
        anchor.href = url;
        const name = (single ? items[0].sku : scope)
          .replace(/[^\p{L}\p{N}]+/gu, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 100);
        anchor.download = (name || 'catalogue') + '-' + (detailed ? 'details' : 'list') + '.pdf';
        anchor.click();
        const warnings = [];
        if (event.data.logoUnavailable) warnings.push('The hotel logo could not be loaded.');
        if (event.data.unavailable) warnings.push(`Photos unavailable: ${event.data.unavailable}.`);
        if (warnings.length)
          setError('PDF downloaded. ' + warnings.join(' ') + ' Retry to refresh the images.');
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        finish();
      };
      worker.postMessage(report);
    } catch (cause) {
      finish();
      setError(
        cause instanceof Error ? cause.message : 'Could not prepare the document. Please retry.',
      );
    }
  }
  return (
    <details className="catalogue-export">
      <summary>
        <Printer size={16} aria-hidden /> Print / export PDF
      </summary>
      <div className="catalogue-export__body">
        {!single && (
          <label>
            PDF layout
            <select
              value={detailed ? 'details' : 'list'}
              onChange={(e) => setDetailed(e.target.value === 'details')}
              disabled={busy}
            >
              <option value="list">Product list</option>
              <option value="details">Product details</option>
            </select>
          </label>
        )}
        <span>
          {single
            ? 'Saved product details'
            : items.length + ' matching ' + (items.length === 1 ? 'product' : 'products')}
        </span>
        <button
          type="button"
          className="ops-button"
          disabled={unavailable}
          onClick={() => generate(false)}
        >
          <Download size={16} aria-hidden /> Download PDF
        </button>
        <button
          type="button"
          className="ops-button"
          disabled={unavailable}
          onClick={() => generate(true)}
        >
          <Printer size={16} aria-hidden /> Print
        </button>
        {busy && <span role="status">Preparing PDF…</span>}
        {error && <span role="alert">{error}</span>}
      </div>
    </details>
  );
}
