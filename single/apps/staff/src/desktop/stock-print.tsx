import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { pos } from './bridge.js';
import type { StockSheet, WorksheetKind } from './stock-worksheet.js';
import { browserDocument } from '../features/assisted-orders/order-document.js';
import './stock-print.css';

export function StockPrint({
  propertyId,
  userId,
  outlet,
  notify,
}: {
  propertyId: string;
  userId: string;
  outlet: string;
  notify: (message: string) => void;
}) {
  const path = '/api/v1/staff/assisted-orders/stock-worksheet/' + propertyId;
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, pick] = useState(''),
    [kind, setKind] = useState<WorksheetKind>('sales'),
    [busy, setBusy] = useState(false),
    [error, warn] = useState('');
  const { data } = useQuery({
    queryKey: ['stock-worksheet', propertyId, userId],
    queryFn: () => api<{ outlets: StockSheet['outlet'][] }>(path),
  });
  const sites = data?.outlets ?? [];
  const selected = sites.find((s) => s.id === choice);
  async function print(a4: boolean) {
    if (!selected || busy) return;
    setBusy(true);
    warn('');
    try {
      const sheet = await api<StockSheet>(path + '?outletId=' + selected.id);
      const { stockWorksheetPdf } = await import('./stock-worksheet.js');
      const paper = a4 ? 'a4' : sheet.paper;
      let pdf = await stockWorksheetPdf(sheet, paper, kind);
      let copies = a4 ? 1 : (sheet.style?.copies ?? 1);
      if (!pos && !a4) {
        const { route } = await import('./print-rules.js');
        const rule = (await route(selected.id, undefined, { kind: 'stockWorksheet' })).original;
        copies = rule?.copies ?? copies;
      }
      if (!copies) throw Error('Printing disabled for this outlet.');
      if (copies > 1) {
        const { PDFDocument } = await import('pdf-lib');
        const src = await PDFDocument.load(pdf),
          doc = await PDFDocument.create();
        for (let n = 0; n < copies; n++)
          for (const p of await doc.copyPages(src, src.getPageIndices())) doc.addPage(p);
        pdf = (await doc.save()).slice().buffer;
      }
      if (currentUser()?.id !== userId || sheet.outlet.id !== selected.id)
        throw Error('Sign in again before printing.');
      const ref =
        (kind === 'receipts' ? 'Stock-taking-II-' : 'Stock-taking-') +
        sheet.day +
        '-' +
        sheet.outlet.id +
        '-' +
        paper;
      let result;
      if (pos)
        result = a4
          ? await pos.saveSummary(pdf, 'pdf', userId, ref)
          : await pos.print(pdf, ref, selected.id, userId, undefined, sheet.zone, {
              kind: 'stockWorksheet',
              embedded: copies,
            });
      else {
        result = browserDocument(new Blob([pdf], { type: 'application/pdf' }), ref + '.pdf', true);
      }
      dialog.current?.close();
      notify(result ?? 'Check the printer.');
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not prepare the worksheet.');
    } finally {
      setBusy(false);
    }
  }
  if (!sites.length || (outlet && !sites.some((s) => s.id === outlet))) return null;
  return (
    <>
      <button
        className="ops-button"
        onClick={() => {
          setKind('sales');
          pick(outlet || (sites.length === 1 ? sites[0]!.id : ''));
          warn('');
          dialog.current?.showModal();
        }}
      >
        <Printer size={16} />
        Print stock worksheet
      </button>
      {createPortal(
        <dialog
          className="stock-print"
          ref={dialog}
          aria-label="Stock taking worksheet"
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <h2>Stock taking worksheet</h2>
          <label>
            Bar
            <select value={choice} disabled={busy} onChange={(e) => pick(e.target.value)}>
              <option value="">Choose a bar</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Worksheet
            <select
              disabled={busy}
              value={kind}
              onChange={(e) => setKind(e.target.value === 'receipts' ? 'receipts' : 'sales')}
            >
              <option value="sales">I — Sold and physical count</option>
              <option value="receipts">II — Opening count and stock added</option>
            </select>
          </label>
          <p>
            {kind === 'receipts'
              ? 'Write yesterday’s starting count under Opening. Under Added, enter only the extra units received that day.'
              : 'Write yesterday’s units sold and the physical count for each drink.'}{' '}
            Use 0 for none. Printing leaves system stock unchanged.
          </p>
          {error && <p role="alert">{error}</p>}
          <div>
            <button disabled={busy} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            {pos && (
              <button disabled={!selected || busy} onClick={() => void print(true)}>
                Save A4 PDF
              </button>
            )}
            <button disabled={!selected || busy} onClick={() => void print(false)}>
              {busy ? 'Preparing…' : 'Print worksheet'}
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
