import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCheck, Download, FileCheck2, MapPin, Printer, QrCode, RefreshCw } from 'lucide-react';
import {
  QR_CARD_DESIGNS,
  QR_PAPER_SIZES,
  getQrImageExport,
  getQrArtworkSize,
  QrPaperSizeSchema,
  QrDesignSettingsSchema,
  QrDesignPreviewSchema,
  GenerateQrBatchSchema,
  GenerateQrBatchResponseSchema,
  type GenerateQrBatchResponse,
  type QrPaperSize,
  type QrExportFormat,
} from '@hotelqr/contracts';
import { api, download } from '../../lib/api.js';
import { useWorkspace } from './context.js';
import {
  Empty,
  Panel,
  QueryNotice,
  SearchField,
  Summary,
  human,
  useList,
  useOnline,
} from '../operations/ui.js';
type Batch = { result: GenerateQrBatchResponse; context: string };
export function QrCardsPage() {
  const { propertyId, outletId, currentProperty, currentOutlet, rooms, tables, mutate } =
      useWorkspace(),
    online = useOnline();
  const [type, setType] = useState<'room' | 'table' | 'outlet'>(
      currentOutlet?.type === 'in_room_dining' ? 'room' : 'table',
    ),
    [placement, setPlacement] = useState(
      currentOutlet?.type === 'in_room_dining' ? 'nightstand' : 'table_tent',
    ),
    [mode, setMode] = useState('all'),
    [selected, setSelected] = useState<string[]>([]),
    [section, setSection] = useState('all'),
    [batch, setBatch] = useState<Batch | null>(null),
    [paperSize, setPaperSize] = useState<QrPaperSize>('a4'),
    [review, setReview] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [downloading, setDownloading] = useState(false);
  const transfer = useRef<AbortController | null>(null);
  useEffect(() => () => transfer.current?.abort(), []);
  useBlocker({ shouldBlockFn: () => downloading, enableBeforeUnload: downloading });
  const settings = useQuery({
    queryKey: ['qr-approved-design', propertyId],
    queryFn: async ({ signal }) =>
      QrDesignSettingsSchema.parse(
        await api(`/api/v1/admin/properties/${propertyId}/qr-design`, { signal }),
      ),
    refetchOnWindowFocus: true,
  });
  const design = QR_CARD_DESIGNS.find((d) => d.id === settings.data?.activeDesign);
  const imageExport = getQrImageExport(settings.data?.activeDesign ?? 'signature_evergreen');
  const preview = useQuery({
    queryKey: ['qr-approved-preview', propertyId, settings.data?.activeDesign, type],
    enabled: !!settings.data,
    queryFn: async ({ signal }) =>
      QrDesignPreviewSchema.parse(
        await api(
          `/api/v1/admin/properties/${propertyId}/qr-design/preview?design=${settings.data!.activeDesign}&type=${type === 'room' ? 'room' : 'table'}`,
          { signal },
        ),
      ),
    staleTime: 60000,
  });
  const query = type === 'room' ? rooms : tables,
    records =
      type === 'room'
        ? (rooms.data ?? []).map((r) => ({
            id: r.id,
            label: `Room ${r.number}`,
            section: r.section ?? '',
            detail: [r.floor ? `Floor ${r.floor}` : '', r.wing, r.directions]
              .filter(Boolean)
              .join(' · '),
          }))
        : (tables.data ?? []).map((t) => ({
            id: t.id,
            label: `Table ${t.label}`,
            section: t.section ?? '',
            detail: [t.seats ? `${t.seats} seats` : '', t.directions].filter(Boolean).join(' · '),
          }));
  const ids =
      type === 'outlet'
        ? []
        : mode === 'all'
          ? records.map((r) => r.id)
          : selected.filter((id) => records.some((r) => r.id === id)),
    count = type === 'outlet' ? 1 : ids.length,
    context = JSON.stringify([outletId, type, placement, [...ids].sort()]),
    currentBatch = batch?.context === context ? batch.result : null,
    token = JSON.stringify([
      context,
      currentBatch?.cards.map((c) => c.id),
      paperSize,
      settings.data?.revision,
      settings.data?.activeDesign,
    ]);
  const sections = [...new Set(records.map((r) => r.section).filter(Boolean))].sort(),
    list = useList(
      records,
      (r) => r.label + ' ' + r.section + ' ' + r.detail,
      (r) => section === 'all' || r.section === section,
      (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }),
    );
  const blocked =
    !online ||
    settings.isPending ||
    settings.isError ||
    mutate.isPending ||
    downloading ||
    (type !== 'outlet' && (query.isPending || query.isError)) ||
    currentOutlet?.status === 'inactive';
  const chooseType = (next: 'room' | 'table' | 'outlet') => {
    setType(next);
    setSelected([]);
    setSection('all');
    list.setSearch('');
    setError('');
    setNotice('');
    setReview('');
  };
  function prepare() {
    if (blocked || !count || count > 500) return;
    setError('');
    setNotice('');
    try {
      const body = GenerateQrBatchSchema.parse({
        outletId,
        type,
        placement,
        ...(type === 'outlet' ? {} : { targetIds: ids }),
      });
      mutate.mutate(
        { path: '/api/v1/admin/qr/generate', body },
        {
          onSuccess: (result) => {
            try {
              const parsed = GenerateQrBatchResponseSchema.parse(result);
              if (
                parsed.outletId !== outletId ||
                parsed.generated !== parsed.cards.length ||
                parsed.generated !== count ||
                new Set(parsed.cards.map((c) => c.id)).size !== parsed.cards.length ||
                parsed.cards.some((c) => c.type !== type)
              )
                throw new Error(
                  'The prepared card count or destination scope did not match. Refresh and prepare again.',
                );
              setBatch({ result: parsed, context });
              setReview('');
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Unable to verify the prepared cards.');
            }
          },
        },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check your print choices.');
    }
  }
  async function exportCards(format: QrExportFormat) {
    if (blocked || !currentBatch || review !== token || transfer.current) return;
    setDownloading(true);
    setError('');
    setNotice('');
    const controller = new AbortController();
    transfer.current = controller;
    try {
      const latest = await settings.refetch();
      if (latest.isError || !latest.data)
        throw new Error('The approved design could not be confirmed. Retry before printing.');
      if (
        latest.data.revision !== settings.data?.revision ||
        latest.data.activeDesign !== settings.data?.activeDesign
      ) {
        setReview('');
        setNotice(
          'The Super Admin changed the approved design. Review the updated artwork and confirm before downloading.',
        );
        return;
      }
      const params = new URLSearchParams({
        outletId,
        tokenIds: currentBatch.cards.map((c) => c.id).join(','),
        paperSize,
        ...(format === 'pdf' ? {} : { format }),
      });
      await download(`/api/v1/admin/qr/${format === 'pdf' ? 'pdf' : 'export'}?${params}`, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted)
        setNotice('Download prepared. Open the file and print at actual size / 100%.');
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error
            ? e.message
            : 'Download failed. Your prepared cards are retained for retry.',
        );
    } finally {
      if (transfer.current === controller) transfer.current = null;
      setDownloading(false);
    }
  }
  return (
    <>
      <Summary
        items={[
          {
            label: 'Approved design',
            value: design?.name ?? (settings.isError ? 'Unavailable' : 'Loading…'),
            detail: 'Selected by the Hotel Super Admin',
            icon: <QrCode />,
          },
          {
            label: 'Destinations selected',
            value: type !== 'outlet' && (query.isError || query.isPending) ? '—' : count,
            detail: currentOutlet?.nameI18n.en ?? 'Selected outlet',
            icon: <MapPin />,
          },
          {
            label: 'PDF paper',
            value: paperSize.toUpperCase(),
            detail: QR_PAPER_SIZES[paperSize].label,
            icon: <Printer />,
          },
          {
            label: 'Prepared cards',
            value: currentBatch?.generated ?? 0,
            detail: currentBatch ? 'Ready for print review' : 'Prepare a batch to download',
            icon: <FileCheck2 />,
          },
        ]}
      />
      <div className="ops-feedback">
        <QrCode aria-hidden="true" />
        <span>
          Card design and branding are managed in the Super Admin portal. This workspace prints the
          approved artwork.
        </span>
      </div>
      <QueryNotice query={settings} label="Approved QR design" />
      <div className="qr-print-layout">
        <div>
          <Panel
            title="1. Select print destinations"
            description="Print all locations or choose replacements. Room cards use this property’s rooms; table cards use this outlet’s tables."
          >
            <div className="ops-form">
              <label>
                Destination type
                <select
                  value={type}
                  disabled={mutate.isPending || downloading}
                  onChange={(e) => chooseType(e.target.value as typeof type)}
                >
                  <option value="room">Rooms</option>
                  <option value="table">Tables</option>
                  <option value="outlet">Generic outlet</option>
                </select>
              </label>
              <label>
                Print placement
                <select
                  value={placement}
                  disabled={mutate.isPending || downloading}
                  onChange={(e) => {
                    setPlacement(e.target.value);
                    setReview('');
                  }}
                >
                  {['nightstand', 'desk', 'bathroom', 'table_tent'].map((p) => (
                    <option key={p} value={p}>
                      {human(p)}
                    </option>
                  ))}
                </select>
              </label>
              {type !== 'outlet' && (
                <label>
                  Destination selection
                  <select
                    value={mode}
                    disabled={mutate.isPending || downloading}
                    onChange={(e) => {
                      setMode(e.target.value);
                      setReview('');
                    }}
                  >
                    <option value="all">All {type === 'room' ? 'rooms' : 'tables'}</option>
                    <option value="selected">Choose specific locations</option>
                  </select>
                </label>
              )}
            </div>
            {type !== 'outlet' ? (
              <>
                <QueryNotice query={query} label={type === 'room' ? 'Rooms' : 'Tables'} />
                {!query.isPending && mode === 'selected' && (
                  <>
                    <div className="ops-toolbar">
                      <SearchField
                        label="Search print destinations"
                        value={list.search}
                        onChange={list.setSearch}
                      />
                      <label>
                        Print section
                        <select
                          value={section}
                          onChange={(e) => {
                            setSection(e.target.value);
                            list.reset();
                          }}
                        >
                          <option value="all">All sections</option>
                          {sections.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="ops-actions">
                      <button
                        className="ops-button"
                        disabled={blocked || !list.rows.length}
                        onClick={() => {
                          setSelected((previous) =>
                            [...new Set([...previous, ...list.rows.map((r) => r.id)])].slice(
                              0,
                              500,
                            ),
                          );
                          setReview('');
                        }}
                      >
                        <CheckCheck aria-hidden="true" />
                        Select this page
                      </button>
                      <button
                        className="ops-button"
                        disabled={blocked || !selected.length}
                        onClick={() => {
                          setSelected([]);
                          setReview('');
                        }}
                      >
                        Clear selection
                      </button>
                      <span>{count} selected across all pages</span>
                    </div>
                    <div className="restaurant-table-picker qr-target-picker">
                      {list.rows.map((r) => (
                        <label key={r.id} className="restaurant-table-choice">
                          <input
                            type="checkbox"
                            checked={ids.includes(r.id)}
                            disabled={blocked || (!ids.includes(r.id) && ids.length >= 500)}
                            onChange={() => {
                              setSelected((previous) =>
                                previous.includes(r.id)
                                  ? previous.filter((id) => id !== r.id)
                                  : [...previous, r.id],
                              );
                              setReview('');
                            }}
                          />
                          <span>
                            <strong>{r.label}</strong>
                            <small>
                              {r.section || 'No section'}
                              {r.detail ? ` · ${r.detail}` : ''}
                            </small>
                          </span>
                        </label>
                      ))}
                    </div>
                    {list.pager}
                  </>
                )}
                {!records.length && !query.isPending && !query.isError && (
                  <Empty title={`No ${type === 'room' ? 'rooms' : 'tables'} available`}>
                    Add destinations before preparing their print cards.{' '}
                    <Link to="/management/destinations">Open Destinations</Link>.
                  </Empty>
                )}
              </>
            ) : (
              <p className="ops-help">
                One generic card opens guest ordering for this outlet without a room or table
                destination.
              </p>
            )}
            <p className="ops-help">
              {count} destination{count === 1 ? '' : 's'} selected · {human(placement)} ·{' '}
              {currentProperty.name}. Existing guest links remain stable when cards are prepared
              again.
            </p>
            {count > 500 && (
              <p className="ops-feedback is-warning">
                Exports support up to 500 locations per batch. Choose specific locations and print
                multiple batches.
              </p>
            )}
            {currentOutlet?.status === 'inactive' && (
              <p className="ops-feedback is-warning">
                This outlet is inactive. Prepare cards for an active outlet.
              </p>
            )}
            <button
              className="ops-button is-primary"
              disabled={blocked || count < 1 || count > 500}
              onClick={prepare}
            >
              <Printer aria-hidden="true" />
              {mutate.isPending ? 'Preparing cards…' : 'Prepare print batch'}
            </button>
          </Panel>
          <Panel
            title="2. Review & download"
            description="One upright, full-page card per location. Paper size changes the PDF only; image exports retain their full resolution."
          >
            {currentBatch ? (
              <>
                <div className="ops-feedback is-success" role="status">
                  <strong>{currentBatch.generated} cards ready</strong>
                </div>
                <label>
                  PDF paper size
                  <select
                    value={paperSize}
                    disabled={downloading}
                    onChange={(e) => {
                      setPaperSize(QrPaperSizeSchema.parse(e.target.value));
                      setReview('');
                    }}
                  >
                    {QrPaperSizeSchema.options.map((size) => (
                      <option key={size} value={size}>
                        {QR_PAPER_SIZES[size].label}
                      </option>
                    ))}
                  </select>
                </label>
                <details className="print-batch-manifest">
                  <summary>Prepared destination list · {currentBatch.generated}</summary>
                  <ul tabIndex={0} aria-label="Prepared destinations">
                    {currentBatch.cards.map((card) => (
                      <li key={card.id}>
                        {card.label} · {human(card.placement)}
                      </li>
                    ))}
                  </ul>
                </details>
                <label className="ops-review qr-print-review">
                  <input
                    type="checkbox"
                    checked={review === token}
                    disabled={blocked}
                    onChange={(e) => setReview(e.target.checked ? token : '')}
                  />
                  I checked the destinations, placement, paper size and approved design.
                </label>
                <div className="ops-actions">
                  <button
                    className="ops-button is-primary"
                    disabled={blocked || review !== token}
                    onClick={() => void exportCards('pdf')}
                  >
                    <Download aria-hidden="true" />
                    {downloading ? 'Preparing download…' : 'Download print-ready PDF'}
                  </button>
                  {downloading && (
                    <button className="ops-button" onClick={() => transfer.current?.abort()}>
                      Cancel download
                    </button>
                  )}
                </div>
                <details className="qr-image-exports">
                  <summary>Other print formats · PNG, JPEG and SVG</summary>
                  <p>
                    PNG and JPEG: {imageExport.width} × {imageExport.height} pixels at{' '}
                    {imageExport.dpi} dpi. JPEG uses maximum quality; SVG remains scalable. Files
                    are supplied as ZIP archives.
                  </p>
                  <div className="ops-actions">
                    {(['png', 'jpeg', 'svg'] as const).map((format) => (
                      <button
                        key={format}
                        className="ops-button"
                        disabled={blocked || review !== token}
                        onClick={() => void exportCards(format)}
                      >
                        Download {format.toUpperCase()} images (ZIP)
                      </button>
                    ))}
                  </div>
                </details>
                <p className="ops-help">
                  Downloads always use the Super Admin’s current approved design. Print at actual
                  size / 100%; use borderless printing to reach the paper edges. Table-tent cards
                  also use one upright design per PDF page.
                </p>
              </>
            ) : (
              <Empty title={batch ? 'Print choices changed' : 'No print batch prepared'}>
                {batch
                  ? 'Prepare again to use the current outlet and destination choices.'
                  : 'Select the locations and prepare their cards before downloading.'}
              </Empty>
            )}
            {error && (
              <p className="ops-feedback is-error" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="ops-feedback is-warning" role="status">
                {notice}
              </p>
            )}
          </Panel>
        </div>
        <aside>
          <Panel
            title="Approved artwork"
            description={
              design
                ? `${design.name} · managed by Super Admin`
                : 'The approved design appears when settings load.'
            }
          >
            <QueryNotice query={preview} label="Artwork preview" />
            {preview.data && !preview.isError && (
              <figure className="qr-approved-artwork">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.data.svg)}`}
                  width={420}
                  height={
                    getQrArtworkSize(settings.data?.activeDesign ?? 'signature_evergreen').height
                  }
                  alt={`${design?.name ?? 'Approved'} sample QR artwork`}
                />
                <figcaption>
                  Sample artwork only. Use the downloaded files, which contain each destination’s
                  live QR code.
                </figcaption>
              </figure>
            )}
            <p className="ops-help">
              For another design or logo, ask your Hotel Super Admin to open QR Code Printing in the
              QR Admin portal.
            </p>
            <button
              className="ops-button"
              disabled={!online || downloading || settings.isFetching}
              onClick={() => void settings.refetch()}
            >
              <RefreshCw aria-hidden="true" />
              Refresh approved design
            </button>
          </Panel>
        </aside>
      </div>
    </>
  );
}
