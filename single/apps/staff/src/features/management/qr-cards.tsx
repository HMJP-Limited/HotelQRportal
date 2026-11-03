import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { QR_PAPER_SIZES, QR_IMAGE_EXPORT, QrPaperSizeSchema } from '@hotelqr/contracts';
import type { GenerateQrBatchResponse, QrPaperSize, QrExportFormat } from '@hotelqr/contracts';
import { api, download } from '../../lib/api.js';
import { QrDesignSettings } from '@hotelqr/qr-ui';
import { useWorkspace } from './context.js';
import { Panel } from './ui.js';

export function QrCardsPage() {
  const { propertyId, outletId, currentOutlet, rooms, tables, mutate, submit } = useWorkspace();
  const [type, setType] = useState(currentOutlet?.type === 'in_room_dining' ? 'room' : 'table');
  const [batch, setBatch] = useState<GenerateQrBatchResponse | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [paperSize, setPaperSize] = useState<QrPaperSize>('a4');
  async function downloadExport(format: QrExportFormat) {
    if (!batch || downloading) return;
    setDownloading(true);
    setDownloadError('');
    const [path, query] = batch.pdfPath.split('?');
    const params = new URLSearchParams(query);
    params.set('paperSize', paperSize);
    if (format !== 'pdf') params.set('format', format);
    try {
      await download(
        `${format === 'pdf' ? path : path!.replace('/qr/pdf', '/qr/export')}?${params}`,
      );
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Download failed. Try again.');
    } finally {
      setDownloading(false);
    }
  }
  const count =
    type === 'room' ? (rooms.data?.length ?? 0) : type === 'table' ? (tables.data?.length ?? 0) : 1;
  return (
    <>
      <p className="form-guidance">
        Cards use your saved logo.{' '}
        <Link to="/management/brand">Upload or replace logos in Brand Settings</Link>. Download
        fresh artwork after updating the brand kit.
      </p>
      <QrDesignSettings propertyId={propertyId} request={api} />
      <Panel
        title="Generate printable cards"
        subtitle="Printed links remain valid after server-side QR rotation."
      >
        <form
          className="compact-form settings-form"
          onSubmit={submit((form) => {
            setBatch(null);
            setDownloadError('');
            mutate.mutate(
              {
                path: '/api/v1/admin/qr/generate',
                body: { outletId, type, placement: form.get('placement') },
              },
              { onSuccess: (result) => setBatch(result as GenerateQrBatchResponse) },
            );
          })}
        >
          <label>
            Destination type
            <select
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setBatch(null);
              }}
              disabled={mutate.isPending}
            >
              <option value="room">Every room</option>
              <option value="table">Every table</option>
              <option value="outlet">Generic outlet</option>
            </select>
          </label>
          <label>
            Print placement
            <select
              name="placement"
              defaultValue={currentOutlet?.type === 'in_room_dining' ? 'nightstand' : 'table_tent'}
            >
              <option value="nightstand">Nightstand</option>
              <option value="desk">Desk</option>
              <option value="bathroom">Bathroom</option>
              <option value="table_tent">Table tent</option>
            </select>
          </label>
          <p className="span-2 form-guidance">
            {count
              ? `${count} destination${count === 1 ? '' : 's'} selected for ${currentOutlet?.nameI18n.en ?? 'this outlet'}.`
              : 'Add destinations before generating these cards.'}
          </p>
          <button disabled={mutate.isPending || !count || currentOutlet?.status === 'inactive'}>
            {mutate.isPending ? 'Generating cards…' : 'Generate batch'}
          </button>
        </form>
        {batch && (
          <div className="qr-result">
            <p role="status">
              <strong>{batch.generated} cards ready</strong>
            </p>
            <label>
              PDF paper size
              <select
                value={paperSize}
                disabled={downloading}
                onChange={(event) => setPaperSize(event.target.value as QrPaperSize)}
              >
                {QrPaperSizeSchema.options.map((size) => (
                  <option key={size} value={size}>
                    {QR_PAPER_SIZES[size].label}
                  </option>
                ))}
              </select>
            </label>
            <p>
              One full-page design per location for every placement. Print at actual size / 100%;
              use borderless printing to reach the paper edges.
            </p>
            <button disabled={downloading} onClick={() => void downloadExport('pdf')}>
              {downloading ? 'Downloading…' : 'Download print-ready PDF'}
            </button>
            {(['png', 'jpeg', 'svg'] as const).map((format) => (
              <button
                type="button"
                key={format}
                disabled={downloading}
                onClick={() => void downloadExport(format)}
              >
                Download {format.toUpperCase()} images (ZIP)
              </button>
            ))}
            <p>
              Downloads use the currently active property design. Each PDF page contains one upright
              QR design, including table-tent locations.
            </p>
            <p>
              PNG and JPEG: {QR_IMAGE_EXPORT.width} × {QR_IMAGE_EXPORT.height} pixels at{' '}
              {QR_IMAGE_EXPORT.dpi} dpi, independent of PDF paper size. JPEG uses maximum quality.
              SVG remains scalable for larger prints.
            </p>
          </div>
        )}
        {downloadError && (
          <p className="form-error" role="alert">
            {downloadError}
          </p>
        )}
      </Panel>
    </>
  );
}
