import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { pos } from '../../desktop/bridge.js';
import { PrintLookup } from './print-order.js';
import { recentPdf } from './order-document.js';
import './print-centre.css';

export function PrintCentre({
  operator,
  sites,
}: {
  operator: string;
  sites: { id: string; name: string }[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState('');
  const outlet = sites.find((s) => s.id === selected) ?? sites[0];
  const [open, show] = useState(false);
  const [jobs, load] = useState<{ at: number; ref: string; state: string }[]>([]);
  const [notice, set] = useState('');
  useEffect(() => {
    if (!open || !outlet) return;
    ref.current?.showModal();
    let active = true;
    const refresh = async () => {
      try {
        const history = pos ? await pos.jobs(operator) : recentPdf(operator, outlet.id);
        if (active) load(history);
      } catch {
        if (active) set('History unavailable. Check the original document before retrying.');
      }
    };
    void refresh();
    window.addEventListener('hotelqr-document', refresh);
    return () => {
      active = false;
      window.removeEventListener('hotelqr-document', refresh);
    };
  }, [open, operator, outlet?.id]);
  if (!outlet) return null;
  return (
    <>
      <button type="button" className="ops-button" onClick={() => show(true)}>
        <Printer size={16} /> Print centre
      </button>
      {open &&
        createPortal(
          <dialog
            className="staff-print-centre"
            ref={ref}
            aria-label="Print centre"
            onClose={() => {
              show(false);
              load([]);
              set('');
            }}
          >
            <div>
              <h2>Print centre</h2>
              <button
                className="ops-button"
                aria-label="Close"
                onClick={() => ref.current?.close()}
              >
                <X size={18} />
              </button>
            </div>
            <label>
              Service outlet
              <select
                value={outlet.id}
                onChange={(e) => {
                  load([]);
                  select(e.target.value);
                }}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <PrintLookup key={outlet.id} outletId={outlet.id} />
            <h3>
              {pos ? 'My recent print jobs on this computer' : 'My recent PDFs for this outlet'}
            </h3>
            <p>
              {pos
                ? 'Check the paper before issuing a copy. Use POS terminal to resolve uncertain jobs.'
                : 'This tab records document requests. Printing is controlled by the browser.'}
            </p>
            {notice && <p role="status">{notice}</p>}
            {!jobs.length && !notice && <p>No recent documents.</p>}
            {jobs.map((j, i) => (
              <article key={i}>
                <strong>{j.ref}</strong>
                <span>{j.state}</span>
                <time>{new Date(j.at).toLocaleString()}</time>
              </article>
            ))}
          </dialog>,
          document.body,
        )}
    </>
  );
}
