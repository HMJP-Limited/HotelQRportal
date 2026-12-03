import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  Expand,
  FileArchive,
  FileImage,
  FileText,
  Image,
  Layers3,
  Palette,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  QR_CARD_DESIGNS,
  QR_CLASSIC_CARD_DESIGNS,
  QR_PAPER_SIZES,
  getQrArtworkSize,
  getQrImageExport,
  QrDesignSettingsSchema,
  QrDesignPreviewSchema,
  type QrCardDesign,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';
import { AdminDialog } from './administration/dialog.js';
import { PolicyCard } from './administration/policy-ui.js';
import { StudioPage, StudioSaveBar, useSettingsGuard } from './administration/settings-studio.js';
import { staffConfigurationOrigin } from './administration/configuration-data.js';
import type { OwnerSection } from './administration/navigation-data.js';
import './administration/qr-printing.css';

type Destination = 'room' | 'table';
type Tab = 'design' | 'printing';
type Filter = 'all' | 'active' | 'selected';
type Collection = 'all' | 'original' | 'classic';
const classicDesignIds = new Set<QrCardDesign>(QR_CLASSIC_CARD_DESIGNS.map((design) => design.id));
function previewQuery(propertyId: string, design: QrCardDesign, type: Destination) {
  return {
    queryKey: ['qr-design-preview', propertyId, design, type],
    staleTime: 60000,
    retry: 1,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const result = QrDesignPreviewSchema.parse(
        await ownerApi(
          `/api/v1/admin/properties/${propertyId}/qr-design/preview?design=${design}&type=${type}`,
          { signal },
        ),
      );
      if (result.design !== design)
        throw new Error('The preview did not match the selected design.');
      return result;
    },
  };
}
const imageSource = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Load actual artwork as it enters the gallery; the main preview shares this cache. */
function DesignArtwork({ propertyId, design }: { propertyId: string; design: QrCardDesign }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '80px' },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const preview = useQuery({ ...previewQuery(propertyId, design, 'room'), enabled: visible });
  return (
    <span className="qr-printing__thumbnail" ref={ref} aria-hidden="true">
      {preview.data ? (
        <img
          src={imageSource(preview.data.svg)}
          width="420"
          height={getQrArtworkSize(design).height}
          alt=""
          decoding="async"
        />
      ) : (
        <span className="qr-printing__thumbnail-placeholder">
          <QrCode />
          <span>{preview.isError ? 'Select to preview' : 'Loading artwork…'}</span>
        </span>
      )}
    </span>
  );
}

export function QrCardDesignsPage({
  propertyId,
  propertyName,
  staffOrigin,
  navigate,
}: {
  propertyId: string;
  propertyName: string;
  staffOrigin?: string;
  navigate: (section: OwnerSection) => void;
}) {
  const client = useQueryClient(),
    key = ['qr-design', propertyId];
  const settings = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      QrDesignSettingsSchema.parse(
        await ownerApi(`/api/v1/admin/properties/${propertyId}/qr-design`, { signal }),
      ),
  });
  const [draft, setDraft] = useState<{
      design: QrCardDesign;
      base: QrCardDesign;
      revision: number;
    } | null>(null),
    [type, setType] = useState<Destination>('room'),
    [tab, setTab] = useState<Tab>('design'),
    [filter, setFilter] = useState<Filter>('all'),
    [collection, setCollection] = useState<Collection>('all'),
    [query, setQuery] = useState(''),
    [expanded, setExpanded] = useState(false),
    [notice, setNotice] = useState(''),
    [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const submitting = useRef(false);
  const selected = draft?.design ?? settings.data?.activeDesign ?? 'signature_evergreen';
  const dirty = Boolean(draft && draft.design !== draft.base);
  const conflict = dirty && draft?.revision !== settings.data?.revision;
  const active = QR_CARD_DESIGNS.find((design) => design.id === settings.data?.activeDesign),
    chosen = QR_CARD_DESIGNS.find((design) => design.id === selected)!;
  const imageExport = getQrImageExport(settings.data?.activeDesign ?? selected);
  const preview = useQuery({
    ...previewQuery(propertyId, selected, type),
    enabled: Boolean(settings.data),
  });
  const save = useMutation({
    networkMode: 'always',
    retry: 0,
    mutationFn: async () => {
      if (!navigator.onLine)
        throw new Error('You are offline. Reconnect before saving your design.');
      return QrDesignSettingsSchema.parse(
        await ownerApi(`/api/v1/admin/properties/${propertyId}/qr-design`, {
          method: 'POST',
          body: JSON.stringify({
            design: selected,
            expectedRevision: draft?.revision ?? settings.data!.revision,
          }),
        }),
      );
    },
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      setDraft(null);
      setNotice('Active QR design saved. New image and PDF downloads use this design.');
    },
    onError: () => {
      if (navigator.onLine) void settings.refetch();
    },
  });
  useSettingsGuard(dirty, save.isPending);
  async function apply() {
    if (
      submitting.current ||
      save.isPending ||
      !online ||
      !dirty ||
      conflict ||
      !settings.data ||
      settings.isError
    )
      return;
    submitting.current = true;
    try {
      await save.mutateAsync();
    } catch {
      /* Retain the draft so the administrator can retry. */
    } finally {
      submitting.current = false;
    }
  }
  function reset() {
    setDraft(null);
    save.reset();
    setNotice('');
  }
  function selectDesign(design: QrCardDesign) {
    if (!settings.data || save.isPending || settings.isError) return;
    setDraft(
      design === settings.data.activeDesign
        ? null
        : {
            design,
            base: draft?.base ?? settings.data.activeDesign,
            revision: draft?.revision ?? settings.data.revision,
          },
    );
    save.reset();
    setNotice('');
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: Tab =
      event.key === 'Home'
        ? 'design'
        : event.key === 'End'
          ? 'printing'
          : tab === 'design'
            ? 'printing'
            : 'design';
    setTab(next);
    document.getElementById(`qr-print-tab-${next}`)?.focus();
  }
  const visible = QR_CARD_DESIGNS.filter(
    (design) =>
      (collection === 'all' || classicDesignIds.has(design.id) === (collection === 'classic')) &&
      (filter === 'all' ||
        design.id === (filter === 'active' ? settings.data?.activeDesign : selected)) &&
      `${design.name} ${design.description}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const image =
    preview.data && !preview.isError ? (
      <img
        src={imageSource(preview.data.svg)}
        width="420"
        height={getQrArtworkSize(selected).height}
        alt={`${chosen.name} ${type} card preview`}
      />
    ) : null;
  const printLink = `${staffConfigurationOrigin(staffOrigin ?? '')}/management/qr-cards?propertyId=${encodeURIComponent(propertyId)}`;
  const brandLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      event.preventDefault();
      navigate('settings/brand');
    }
  };
  const previewButton = (
    <button
      type="button"
      className="policy-secondary"
      disabled={!preview.data || preview.isFetching || preview.isError}
      onClick={() => setExpanded(true)}
      aria-label="Enlarge card preview"
    >
      <Expand aria-hidden="true" /> Enlarge
    </button>
  );
  return (
    <StudioPage
      title="QR Code Printing"
      eyebrow="Guest touchpoints"
      className="qr-printing-page"
      description="Create a consistent first impression. Choose your hotel’s card design, then prepare print-ready cards for every destination."
    >
      <div className="qr-printing__scope">
        <span>
          <ShieldCheck aria-hidden="true" /> Design settings for <strong>{propertyName}</strong>
        </span>
        <a
          href={`/settings/brand?propertyId=${encodeURIComponent(propertyId)}`}
          onClick={brandLink}
        >
          <Palette aria-hidden="true" /> Logos & Brand Kit <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      {!online && (
        <p className="qr-printing__feedback" role="status">
          <WifiOff aria-hidden="true" /> You are offline. Your selection is kept; reconnect before
          saving or printing.
        </p>
      )}
      {settings.isPending && <LoadingSkeleton label="Loading QR design settings…" />}
      {settings.isError && (
        <div className="studio-availability" role="alert">
          <strong>Design settings are unavailable</strong>
          <p>{settings.error.message}</p>
          {settings.data && (
            <p>The last loaded design is shown below. Reload settings before saving a change.</p>
          )}
          <button
            type="button"
            className="policy-secondary"
            disabled={!online || settings.isFetching}
            onClick={() => void settings.refetch()}
          >
            <RefreshCw aria-hidden="true" /> Retry design settings
          </button>
        </div>
      )}
      {settings.data && (
        <>
          <section className="qr-printing__overview" aria-label="Saved QR printing setup">
            <div className="qr-printing__active">
              <span className="qr-printing__active-icon">
                <QrCode aria-hidden="true" />
              </span>
              <div>
                <span className="qr-printing__eyebrow">Active card design</span>
                <h2>{active?.name}</h2>
                <p>
                  <CircleCheck aria-hidden="true" /> Used for new print downloads
                </p>
              </div>
              <span className="qr-printing__badge">
                <Check aria-hidden="true" /> Active
              </span>
            </div>
            <dl className="qr-printing__facts">
              <div>
                <dt>
                  <Layers3 aria-hidden="true" /> Design library
                </dt>
                <dd>
                  {QR_CARD_DESIGNS.length}
                  <span>card designs</span>
                </dd>
              </div>
              <div>
                <dt>
                  <FileText aria-hidden="true" /> Paper sizes
                </dt>
                <dd>
                  3<span>A4 · A5 · A6</span>
                </dd>
              </div>
              <div>
                <dt>
                  <FileArchive aria-hidden="true" /> Export formats
                </dt>
                <dd>
                  4<span>PDF + image files</span>
                </dd>
              </div>
            </dl>
          </section>
          <div className="qr-printing__navigation">
            <div role="tablist" aria-label="QR printing sections" className="qr-printing__tabs">
              {(
                [
                  ['design', 'Design library', Palette],
                  ['printing', 'Print & export', Printer],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`qr-print-tab-${id}`}
                  aria-controls={`qr-print-panel-${id}`}
                  aria-selected={tab === id}
                  tabIndex={tab === id ? 0 : -1}
                  onKeyDown={tabKey}
                  onClick={() => setTab(id)}
                >
                  <Icon aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
            <a className="qr-printing__print-link" href={printLink}>
              Print QR cards <ArrowUpRight aria-hidden="true" />
            </a>
          </div>
          <section
            role="tabpanel"
            id="qr-print-panel-design"
            aria-labelledby="qr-print-tab-design"
            hidden={tab !== 'design'}
            tabIndex={0}
          >
            <div className="qr-printing__layout">
              <div className="qr-printing__library">
                <header className="qr-printing__section-heading">
                  <div>
                    <span className="qr-printing__eyebrow">01 / Design</span>
                    <h2>Find your hotel’s look</h2>
                    <p>
                      Explore 15 original designs and 10 classic additions. Preview your choice
                      before activating it.
                    </p>
                  </div>
                </header>
                <div className="qr-printing__toolbar">
                  <div className="qr-printing__search-row">
                    <label className="policy-search studio-library-search">
                      <Search aria-hidden="true" />
                      <input
                        type="search"
                        aria-label="Find a QR card design"
                        placeholder="Search designs or colours…"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </label>
                    <label className="qr-printing__collection studio-field">
                      Collection
                      <select
                        aria-label="Design collection"
                        value={collection}
                        onChange={(event) => setCollection(event.target.value as Collection)}
                      >
                        <option value="all">All collections · 25</option>
                        <option value="original">Original designs · 1–15</option>
                        <option value="classic">Classic collection · 16–25</option>
                      </select>
                    </label>
                  </div>
                  <div
                    className="qr-printing__filters"
                    role="group"
                    aria-label="Filter card designs"
                  >
                    {(
                      [
                        ['all', 'All designs'],
                        ['active', 'Active design'],
                        ['selected', 'My selection'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={filter === id}
                        onClick={() => setFilter(id)}
                      >
                        {label}
                        {id === 'all' && <span>{QR_CARD_DESIGNS.length}</span>}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="qr-printing__results" role="status">
                  {visible.length} {visible.length === 1 ? 'design' : 'designs'}
                  {query.trim()
                    ? ` matching “${query.trim()}”`
                    : filter === 'all'
                      ? ' to explore'
                      : ''}
                </p>
                <fieldset
                  className="qr-printing__grid"
                  disabled={save.isPending || settings.isError}
                >
                  <legend className="policy-sr-only">Card design</legend>
                  {visible.map((design) => (
                    <label
                      className={`qr-design-choice qr-printing__choice${selected === design.id ? ' is-selected' : ''}`}
                      key={design.id}
                    >
                      <input
                        type="radio"
                        name={`qr-design-${propertyId}`}
                        checked={selected === design.id}
                        onChange={() => selectDesign(design.id)}
                      />
                      <span className="qr-printing__choice-number" aria-hidden="true">
                        {String(QR_CARD_DESIGNS.indexOf(design) + 1).padStart(2, '0')}
                      </span>
                      <DesignArtwork propertyId={propertyId} design={design.id} />
                      <span className="qr-printing__choice-copy">
                        <strong>
                          {QR_CARD_DESIGNS.indexOf(design) + 1}. {design.name}
                        </strong>
                        <small>{design.description}</small>
                        <span className="qr-printing__choice-state">
                          <i style={{ backgroundColor: design.colour }} aria-hidden="true" />
                          {settings.data.activeDesign === design.id ? (
                            <em>
                              <Check aria-hidden="true" /> Active design
                            </em>
                          ) : selected === design.id ? (
                            <em>Selected · not saved</em>
                          ) : (
                            <span>View design</span>
                          )}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {!visible.length && (
                  <div className="policy-empty">
                    <Search aria-hidden="true" />
                    <h3>No matching designs</h3>
                    <p>Try another name or show the complete library.</p>
                    <button
                      type="button"
                      className="policy-secondary"
                      onClick={() => {
                        setQuery('');
                        setFilter('all');
                        setCollection('all');
                      }}
                    >
                      Clear design search
                    </button>
                  </div>
                )}
              </div>
              <aside
                className="qr-printing__preview studio-qr-preview"
                aria-label="Selected card preview"
              >
                <header className="qr-printing__section-heading">
                  <div>
                    <span className="qr-printing__eyebrow">02 / Preview</span>
                    <h2>Card preview</h2>
                  </div>
                  {previewButton}
                </header>
                <div className="qr-printing__preview-body">
                  <div className="qr-printing__preview-controls">
                    <div className="qr-printing__selection">
                      <span className={`qr-printing__badge${dirty ? ' is-draft' : ''}`}>
                        {dirty ? 'Unsaved selection' : 'Saved design'}
                      </span>
                      <h3>{chosen.name}</h3>
                      <p>
                        {dirty
                          ? `Currently active: ${active?.name}`
                          : 'Ready for your next print batch'}
                      </p>
                    </div>
                    <label className="studio-field">
                      Preview destination
                      <select
                        aria-label="Preview destination"
                        value={type}
                        onChange={(event) => setType(event.target.value as Destination)}
                      >
                        <option value="room">Room</option>
                        <option value="table">Table</option>
                      </select>
                    </label>
                  </div>
                  <figure className="qr-printing__artwork" aria-busy={preview.isFetching}>
                    <div className="qr-printing__canvas">
                      {preview.isPending && <p role="status">Preparing preview…</p>}
                      {preview.isError && (
                        <div role="alert">
                          <QrCode aria-hidden="true" />
                          <p>Preview could not be loaded.</p>
                          <button
                            type="button"
                            className="policy-secondary"
                            disabled={!online || preview.isFetching}
                            onClick={() => void preview.refetch()}
                          >
                            Retry preview
                          </button>
                        </div>
                      )}
                      {image}
                    </div>
                    <figcaption>
                      Sample artwork only. Printed cards contain each destination’s own QR code.
                    </figcaption>
                  </figure>
                </div>
                <div className="qr-printing__preview-note">
                  <ShieldCheck aria-hidden="true" />
                  <p>
                    Changing the design updates new QR downloads. Existing printed links stay valid.
                    Staff ID cards and reports keep their own settings.
                  </p>
                </div>
              </aside>
            </div>
          </section>
          <section
            role="tabpanel"
            id="qr-print-panel-printing"
            aria-labelledby="qr-print-tab-printing"
            hidden={tab !== 'printing'}
            tabIndex={0}
          >
            <div className="qr-printing__print-layout">
              <div className="qr-printing__print-main">
                <PolicyCard
                  title="From approved design to printed card"
                  description="Prepare each batch in the staff portal’s Print QR Cards workspace."
                  icon={Printer}
                >
                  <ol className="qr-printing__steps">
                    <li>
                      <span>1</span>
                      <div>
                        <h3>Choose your destinations</h3>
                        <p>
                          Select the outlet, room or table cards, and print placement. Prepare all
                          locations or just the replacements you need.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span>2</span>
                      <div>
                        <h3>Review the print batch</h3>
                        <p>
                          Check the destination list and approved artwork. Choose A4, A5 or A6 paper
                          and confirm the batch before downloading.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span>3</span>
                      <div>
                        <h3>Download and print</h3>
                        <p>
                          Use PDF for direct printing or download image files for your print
                          supplier. Print at actual size / 100%.
                        </p>
                      </div>
                    </li>
                  </ol>
                  <div className="qr-printing__handoff">
                    <p>
                      <strong>{active?.name}</strong> is the design used for printing.
                      {dirty && ' Your unsaved selection has not been activated.'}
                    </p>
                    <a className="qr-printing__print-link" href={printLink}>
                      Open print workspace <ArrowUpRight aria-hidden="true" />
                    </a>
                  </div>
                </PolicyCard>
                <PolicyCard
                  title="Paper & layout"
                  description="Choose the PDF paper size for each download in the print workspace."
                  icon={FileText}
                >
                  <div className="qr-printing__papers">
                    {Object.entries(QR_PAPER_SIZES).map(([id, paper]) => (
                      <article key={id}>
                        <FileText aria-hidden="true" />
                        <h3>{id.toUpperCase()}</h3>
                        <p>
                          {paper.widthMm} × {paper.heightMm} mm
                        </p>
                        <span>Portrait PDF</span>
                      </article>
                    ))}
                  </div>
                  <p className="qr-printing__supporting">
                    One upright, full-page card per destination. Paper size changes the PDF; image
                    exports keep their full resolution.
                  </p>
                </PolicyCard>
              </div>
              <aside
                className="qr-printing__print-aside"
                aria-label="Export formats and printing guidance"
              >
                <PolicyCard
                  title="Export formats"
                  description="All formats use the approved card artwork."
                  icon={FileArchive}
                >
                  <dl className="qr-printing__formats">
                    {[
                      ['PDF', 'Print-ready document', FileText],
                      ['PNG', 'High-resolution images in a ZIP', FileImage],
                      ['JPEG', 'High-resolution images in a ZIP', Image],
                      ['SVG', 'Scalable vector artwork in a ZIP', QrCode],
                    ].map(([label, detail, Icon]) => (
                      <div key={String(label)}>
                        <Icon aria-hidden="true" />
                        <dt>{String(label)}</dt>
                        <dd>{String(detail)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="qr-printing__supporting">
                    PNG and JPEG: {imageExport.width.toLocaleString('en')} ×{' '}
                    {imageExport.height.toLocaleString('en')} px at {imageExport.dpi} dpi.
                  </p>
                </PolicyCard>
                <div className="qr-printing__checklist">
                  <CircleCheck aria-hidden="true" />
                  <h2>Before a full print run</h2>
                  <ul>
                    <li>Confirm the hotel logo and approved design.</li>
                    <li>Check that every room or table label is correct.</li>
                    <li>Print one card and test its QR code on a phone.</li>
                  </ul>
                  <button
                    type="button"
                    className="policy-secondary"
                    onClick={() => {
                      setTab('design');
                      document.getElementById('qr-print-tab-design')?.focus();
                    }}
                  >
                    Review card design <ArrowRight aria-hidden="true" />
                  </button>
                </div>
              </aside>
            </div>
          </section>
          {conflict && (
            <div className="policy-feedback" role="alert">
              <div>
                <strong>The active design has changed</strong>
                <p>
                  Your selection is preserved. Discard it to load the latest saved design before
                  making another change.
                </p>
              </div>
            </div>
          )}
          {notice && (
            <p className="studio-success" role="status">
              {notice}
            </p>
          )}
          <StudioSaveBar
            dirty={dirty}
            busy={save.isPending}
            saved={Boolean(notice)}
            error={save.error?.message}
            reset={reset}
            label="Use selected design"
            disabled={conflict || settings.isError || !online}
            detail={
              dirty
                ? `Selected: ${chosen.name} · Active: ${active?.name}`
                : `Active: ${active?.name}`
            }
            onSave={() => void apply()}
          />
        </>
      )}
      {expanded && (
        <AdminDialog title={`${chosen.name} card preview`} drawer close={() => setExpanded(false)}>
          <div
            className="policy-dialog-body studio-enlarged-preview qr-printing__expanded"
            tabIndex={0}
            role="region"
            aria-label="Scrollable card preview"
          >
            <span className={`qr-printing__badge${dirty ? ' is-draft' : ''}`}>
              {dirty ? 'Unsaved selection' : 'Saved design'}
            </span>
            {preview.isFetching && <p role="status">Preparing preview…</p>}
            {image}
            {preview.isError && (
              <p role="alert">Preview could not be loaded. Close this panel and retry.</p>
            )}
            <p>Preview only · {type} card. Print-ready cards use each destination’s QR code.</p>
          </div>
        </AdminDialog>
      )}
    </StudioPage>
  );
}
