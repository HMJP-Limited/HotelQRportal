import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  GUEST_CARD_DESIGNS,
  type GuestCardSettings,
  type GuestCardPreview,
} from '@hotelqr/contracts';
import './style.css';

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Props = { propertyId: string; request: Request; fetchBlob: (path: string) => Promise<Blob> };
export function CardProof({ proof }: { proof: GuestCardPreview }) {
  return (
    <img
      className="guest-card-proof"
      alt={'Guest information card, page ' + proof.page + ' of ' + proof.pages}
      src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(proof.svg)}
    />
  );
}
export function GuestCardPrint({ propertyId, request, fetchBlob }: Props) {
  const [paper, setPaper] = useState('a5'),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const base = '/api/v1/admin/properties/' + propertyId + '/guest-information';
  const settings = useQuery({
    queryKey: ['guest-card-published', propertyId],
    queryFn: () => request<GuestCardSettings>(base),
  });
  const data = settings.data;
  const hasContent = !!data && (data.card.contacts.length > 0 || data.card.notices.length > 0);
  const query = '?paper=' + paper + '&page=' + page + '&revision=' + data?.revision;
  const proof = useQuery({
    queryKey: ['guest-card-proof', propertyId, paper, page, data?.revision],
    enabled: hasContent,
    queryFn: ({ signal }) => request<GuestCardPreview>(base + '/print' + query, { signal }),
    retry: false,
  });
  async function file(format: string, openForPrint = false) {
    const preview = openForPrint ? window.open('about:blank', '_blank') : null;
    if (preview) {
      preview.opener = null;
      preview.document.title = 'Guest information';
      preview.document.body.textContent = 'Preparing printable PDF…';
    }
    setError('');
    setBusy(format);
    try {
      const blob = await fetchBlob(base + '/print' + query + '&format=' + format);
      const url = URL.createObjectURL(blob);
      if (preview && !preview.closed) {
        preview.location.replace(url);
        const timer = window.setInterval(() => {
          if (preview.closed) {
            URL.revokeObjectURL(url);
            window.clearInterval(timer);
          }
        }, 5000);
        return;
      }
      const link = document.createElement('a');
      link.href = url;
      link.download =
        'guest-information-' +
        paper +
        (format === 'pdf' ? '' : '-p' + page) +
        '.' +
        (format === 'jpeg' ? 'jpg' : format);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      preview?.close();
      setError(e instanceof Error ? e.message : 'Download failed.');
    } finally {
      setBusy('');
    }
  }
  async function refresh() {
    setError('');
    setPage(1);
    const result = await settings.refetch();
    if (result.data?.revision === data?.revision && page === 1 && hasContent) await proof.refetch();
  }
  return (
    <section className="guest-card-ui guest-card-print">
      <div className="guest-card-panel">
        <header className="guest-card-export-heading">
          <h2>Print settings</h2>
          {data && (
            <p>
              {data.propertyName} · {GUEST_CARD_DESIGNS[data.card.design][0]}
            </p>
          )}
        </header>
        <label>
          Paper size
          <select
            value={paper}
            onChange={(e) => {
              setPaper(e.target.value);
              setPage(1);
            }}
          >
            <option value="a5">A5 · bedside card</option>
            <option value="a4">A4</option>
            <option value="letter">US Letter</option>
          </select>
        </label>
        {proof.data && proof.data.pages > 1 && (
          <label>
            Preview page
            <select value={page} onChange={(e) => setPage(Number(e.target.value))}>
              {Array.from({ length: proof.data.pages }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <h3>Download artwork</h3>
        <p>
          PDF includes every page at actual size. PNG and JPEG export the selected page at 300 dpi.
        </p>
        <div className="guest-card-actions guest-card-export-actions">
          <button
            className="guest-card-open-pdf"
            type="button"
            disabled={!proof.data || !!busy}
            onClick={() => void file('pdf', true)}
          >
            Open printable PDF
          </button>
          {['pdf', 'png', 'jpeg'].map((f) => (
            <button
              type="button"
              key={f}
              disabled={!proof.data || !!busy}
              onClick={() => void file(f)}
            >
              {busy === f ? 'Preparing…' : 'Download ' + f.toUpperCase()}
            </button>
          ))}
        </div>
        {(settings.error || proof.error || error) && (
          <p role="alert">{error || settings.error?.message || proof.error?.message}</p>
        )}
        <button className="guest-card-refresh" type="button" onClick={() => void refresh()}>
          Reload published card
        </button>
      </div>
      <div className="guest-card-panel guest-card-output">
        <header>
          <h2>Published preview</h2>
          {proof.data && (
            <span>
              Page {proof.data.page} of {proof.data.pages}
            </span>
          )}
        </header>
        <div className="guest-card-preview">
          {proof.data ? (
            <CardProof proof={proof.data} />
          ) : (
            <p role="status">
              {data && !hasContent
                ? 'No card has been published for this hotel.'
                : settings.isError || proof.isError
                  ? 'Preview unavailable.'
                  : 'Preparing the preview…'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
