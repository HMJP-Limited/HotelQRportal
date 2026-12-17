import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Info,
  Palette,
  Printer,
  RefreshCw,
  Ruler,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_RECEIPT_PRINT,
  RECEIPT_DESIGNS,
  RECEIPT_PAPERS,
  receiptPrintWidthMm,
  ReceiptPrintSettingsSchema,
  type ReceiptDesign,
  type ReceiptPaper,
  type ReceiptPrintSettings,
  type ReceiptPrintValues,
} from '@hotelqr/contracts';
import { ownerApi, ownerBlob } from './api.js';
import { StudioPage, StudioSaveBar, useSettingsGuard } from './administration/settings-studio.js';
import './receipt-printing.css';

const ReceiptPdfPreview = lazy(() =>
  import('./receipt-pdf-preview.js').then((module) => ({ default: module.ReceiptPdfPreview })),
);
const designName = (id: ReceiptDesign) => RECEIPT_DESIGNS.find((design) => design.id === id)!.name;
const equal = (a: ReceiptPrintValues, b: ReceiptPrintValues) =>
  (a.registration ?? '') === (b.registration ?? '') &&
  a.design === b.design &&
  a.paper === b.paper &&
  a.thermalMarginMm === b.thermalMarginMm;
const values = (settings: ReceiptPrintValues): ReceiptPrintValues => ({
  registration: settings.registration ?? '',
  design: settings.design,
  paper: settings.paper,
  thermalMarginMm: settings.thermalMarginMm,
});

/** An intentionally schematic design selector. The adjacent PDF is the actual print proof. */
function DesignIllustration({ design }: { design: ReceiptDesign }) {
  return (
    <span
      className={`receipt-studio__illustration receipt-studio__illustration--${design}`}
      aria-hidden="true"
    >
      <span className="receipt-studio__paper">
        <span className="receipt-studio__mock-brand">
          <span>H</span>
          <i />
          <i />
        </span>
        <span className="receipt-studio__mock-title" />
        <span className="receipt-studio__mock-meta">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="receipt-studio__mock-items">
          <i />
          <i />
          <i />
        </span>
        <span className="receipt-studio__mock-total" />
      </span>
    </span>
  );
}

export function ReceiptPrintingPage({
  propertyId,
  propertyName,
}: {
  propertyId: string;
  propertyName: string;
}) {
  const client = useQueryClient();
  const key = ['receipt-printing', propertyId];
  const endpoint = `/api/v1/admin/properties/${propertyId}/receipt-printing`;
  const settings = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      ReceiptPrintSettingsSchema.parse(await ownerApi(endpoint, { signal })),
    retry: 1,
  });
  const [draft, setDraft] = useState<{
    selected: ReceiptPrintValues;
    base: ReceiptPrintValues;
    revision: number;
  } | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [notice, setNotice] = useState('');
  const saving = useRef(false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const selected = draft?.selected ?? settings.data ?? DEFAULT_RECEIPT_PRINT;
  const dirty = Boolean(draft && !equal(draft.selected, draft.base));
  const conflict = Boolean(dirty && settings.data && draft?.revision !== settings.data.revision);
  const paper = RECEIPT_PAPERS[selected.paper];
  const printWidthMm = receiptPrintWidthMm(selected.paper);
  const preview = useQuery({
    queryKey: [
      'receipt-print-preview',
      propertyId,
      selected.design,
      selected.paper,
      selected.thermalMarginMm,
    ],
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({
        design: selected.design,
        paper: selected.paper,
        thermalMarginMm: String(selected.thermalMarginMm),
      });
      const blob = await ownerBlob(`${endpoint}/preview.pdf?${query}`, { signal });
      if (!blob.type.toLowerCase().includes('application/pdf'))
        throw new Error('The receipt preview could not be opened. Please try again.');
      return blob;
    },
    enabled: Boolean(settings.data) && online,
    retry: 1,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const [pdfUrl, setPdfUrl] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!preview.data) {
      setPdfUrl(null);
      return;
    }
    const url = URL.createObjectURL(preview.data);
    setPdfUrl({ blob: preview.data, url });
    return () => URL.revokeObjectURL(url);
  }, [preview.data]);
  const currentPdfUrl = preview.data && pdfUrl?.blob === preview.data ? pdfUrl.url : null;
  const save = useMutation({
    networkMode: 'always',
    retry: 0,
    mutationFn: async () => {
      if (!navigator.onLine)
        throw new Error('Reconnect before saving receipt settings. Your selection is kept here.');
      if (!settings.data || !draft) throw new Error('Load receipt settings before saving.');
      return ReceiptPrintSettingsSchema.parse(
        await ownerApi(endpoint, {
          method: 'PUT',
          body: JSON.stringify({ ...values(selected), expectedRevision: draft.revision }),
        }),
      );
    },
    onSuccess: async (data: ReceiptPrintSettings) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      setDraft(null);
      setNotice(
        `${designName(data.design)} is now active. Default paper: ${RECEIPT_PAPERS[data.paper].label}.`,
      );
    },
    onError: () => {
      if (navigator.onLine) void settings.refetch();
    },
  });
  useSettingsGuard(dirty, save.isPending);
  function change(patch: Partial<ReceiptPrintValues>) {
    if (!settings.data || save.isPending) return;
    setNotice('');
    save.reset();
    setDraft((current) => {
      const next = { ...values(current?.selected ?? settings.data!), ...patch };
      const base = current?.base ?? values(settings.data!);
      return equal(next, base)
        ? null
        : {
            selected: next,
            base,
            revision: current?.revision ?? settings.data!.revision,
          };
    });
  }
  function reset() {
    setDraft(null);
    setNotice('');
    save.reset();
  }
  async function apply() {
    if (
      saving.current ||
      save.isPending ||
      !online ||
      !dirty ||
      conflict ||
      !settings.data ||
      settings.isError
    )
      return;
    saving.current = true;
    try {
      await save.mutateAsync();
    } catch {
      /* Keep the draft and show the request error. */
    } finally {
      saving.current = false;
    }
  }
  return (
    <StudioPage
      title="Receipt Printing"
      description="Choose your hotel’s receipt style, set the default paper, and check a print proof before saving."
      className="receipt-studio"
    >
      {!online && (
        <p className="receipt-studio__notice" role="status">
          <WifiOff aria-hidden="true" />
          You are offline. Your selection is kept here; reconnect to preview or save.
        </p>
      )}
      {settings.isPending && <LoadingSkeleton label="Loading receipt settings…" />}
      {settings.isError && (
        <div className="studio-availability" role="alert">
          <p>Receipt settings could not be loaded. {settings.error.message}</p>
          <button
            type="button"
            className="policy-secondary"
            onClick={() => void settings.refetch()}
            disabled={!online || settings.isFetching}
          >
            <RefreshCw aria-hidden="true" />
            Try again
          </button>
        </div>
      )}
      {settings.data && (
        <>
          <section className="receipt-studio__active" aria-label="Active receipt settings">
            <span className="receipt-studio__icon">
              <Printer aria-hidden="true" />
            </span>
            <div className="receipt-studio__active-title">
              <span className="receipt-studio__eyebrow">Currently active · {propertyName}</span>
              <h2>{designName(settings.data.design)}</h2>
              <p>
                <CheckCircle2 aria-hidden="true" />
                Saved receipt design
              </p>
            </div>
            <dl>
              <div>
                <dt>Default paper</dt>
                <dd>{RECEIPT_PAPERS[settings.data.paper].label}</dd>
              </div>
              <div>
                <dt>Roll edge margins</dt>
                <dd>{settings.data.thermalMarginMm} mm per side</dd>
              </div>
            </dl>
          </section>
          {notice && (
            <p className="receipt-studio__notice" role="status">
              <CheckCircle2 aria-hidden="true" />
              {notice}
            </p>
          )}
          {conflict && (
            <section className="receipt-studio__conflict" role="alert">
              <h2>Receipt settings changed elsewhere</h2>
              <p>
                The latest saved settings use {designName(settings.data.design)} on{' '}
                {RECEIPT_PAPERS[settings.data.paper].label}, with {settings.data.thermalMarginMm} mm
                roll margins. Your unsaved selection is still shown below.
              </p>
              <div>
                <button type="button" className="policy-secondary" onClick={reset}>
                  Use latest settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          base: values(settings.data!),
                          revision: settings.data!.revision,
                        },
                    );
                    save.reset();
                  }}
                >
                  Keep my selection for review
                </button>
              </div>
            </section>
          )}
          <div className="receipt-studio__workspace">
            <div className="receipt-studio__controls">
              <section className="receipt-studio__panel">
                <label style={{ display: 'grid', gap: 8 }}>
                  Business registration number
                  <input
                    maxLength={64}
                    disabled={save.isPending}
                    value={selected.registration ?? ''}
                    onChange={(event) => change({ registration: event.target.value })}
                    placeholder="RC or BN number"
                  />
                </label>
                <p>
                  Required for VAT invoices. Set your registered address in branding and supplier
                  TIN in FIRS eInvoicing.
                </p>
              </section>
              <section className="receipt-studio__panel">
                <header className="receipt-studio__section-heading">
                  <span className="receipt-studio__step">01</span>
                  <div>
                    <h2>Choose a receipt design</h2>
                    <p>Six styles, available on every supported paper size.</p>
                  </div>
                  <Palette aria-hidden="true" />
                </header>
                <fieldset className="receipt-studio__designs" disabled={save.isPending}>
                  <legend className="receipt-studio__sr-only">Receipt design</legend>
                  {RECEIPT_DESIGNS.map((design) => (
                    <label
                      className={`receipt-studio__choice${selected.design === design.id ? ' is-selected' : ''}`}
                      key={design.id}
                    >
                      <input
                        type="radio"
                        name="receipt-design"
                        value={design.id}
                        checked={selected.design === design.id}
                        onChange={() => change({ design: design.id })}
                        aria-describedby={`receipt-design-${design.id}-description`}
                      />
                      <DesignIllustration design={design.id} />
                      <span className="receipt-studio__choice-title">
                        <strong>{design.name}</strong>
                        <span className="receipt-studio__radio-mark">
                          <Check aria-hidden="true" />
                        </span>
                      </span>
                      <span
                        className="receipt-studio__choice-description"
                        id={`receipt-design-${design.id}-description`}
                      >
                        {design.description}
                      </span>
                      {settings.data.design === design.id && (
                        <span className="receipt-studio__badge">Active design</span>
                      )}
                    </label>
                  ))}
                </fieldset>
                <p className="receipt-studio__help">
                  Cards are layout illustrations. The print proof shows your hotel’s actual PDF
                  artwork.
                </p>
              </section>
              <section className="receipt-studio__panel">
                <header className="receipt-studio__section-heading">
                  <span className="receipt-studio__step">02</span>
                  <div>
                    <h2>Paper & printer setup</h2>
                    <p>Match the paper loaded in your receipt printer.</p>
                  </div>
                  <Ruler aria-hidden="true" />
                </header>
                <div className="receipt-studio__fields">
                  <label className="studio-field">
                    Default paper size
                    <select
                      value={selected.paper}
                      onChange={(event) => change({ paper: event.target.value as ReceiptPaper })}
                      disabled={save.isPending}
                    >
                      {Object.entries(RECEIPT_PAPERS).map(([id, option]) => (
                        <option value={id} key={id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="studio-field">
                    Roll edge margins
                    <select
                      value={selected.thermalMarginMm}
                      onChange={(event) => change({ thermalMarginMm: Number(event.target.value) })}
                      disabled={save.isPending || !paper.thermal}
                      aria-describedby="receipt-margin-help"
                    >
                      {[2, 3, 4, 5, 6].map((margin) => (
                        <option value={margin} key={margin}>
                          {margin} mm per side{margin === 3 ? ' · standard' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="receipt-studio__help" id="receipt-margin-help">
                  {paper.thermal
                    ? `${printWidthMm - selected.thermalMarginMm * 2} mm of content width on a ${paper.widthMm} mm roll. Margins apply inside the ${printWidthMm} mm print area.`
                    : 'Sheet formats use balanced page margins. Roll margins are saved for 58, 76 and 80 mm printing.'}
                </p>
                <div className="receipt-studio__print-note">
                  <Info aria-hidden="true" />
                  <div>
                    <strong>Print at actual size · 100%</strong>
                    <p>
                      Select the matching paper in your printer settings, disable browser headers
                      and footers, and test one sample before service. Roll receipts use the space
                      needed for the order; long orders continue onto additional pages.
                    </p>
                  </div>
                </div>
              </section>
            </div>
            <aside className="receipt-studio__preview" aria-label="Receipt print proof">
              <header>
                <div>
                  <span className="receipt-studio__eyebrow">Print proof</span>
                  <h2>{designName(selected.design)}</h2>
                  <p>{paper.label}</p>
                </div>
                <span className="receipt-studio__badge">
                  {dirty ? 'Unsaved selection' : 'Saved settings'}
                </span>
              </header>
              <div className="receipt-studio__proof-area" aria-busy={preview.isFetching}>
                {preview.isError ? (
                  <div className="receipt-studio__proof-state" role="alert">
                    <FileText aria-hidden="true" />
                    <h3>Preview unavailable</h3>
                    <p>{preview.error.message}</p>
                    <button
                      type="button"
                      className="policy-secondary"
                      onClick={() => void preview.refetch()}
                      disabled={!online || preview.isFetching}
                    >
                      <RefreshCw aria-hidden="true" />
                      Retry preview
                    </button>
                  </div>
                ) : preview.data ? (
                  <Suspense
                    fallback={
                      <div className="receipt-studio__proof-state" role="status">
                        <FileText aria-hidden="true" />
                        <p>Opening print proof…</p>
                      </div>
                    }
                  >
                    <ReceiptPdfPreview
                      blob={preview.data}
                      label={`${designName(selected.design)} receipt on ${paper.label}`}
                    />
                  </Suspense>
                ) : (
                  <div className="receipt-studio__proof-state" role="status">
                    <FileText aria-hidden="true" />
                    <p>
                      {online ? 'Preparing your print proof…' : 'Reconnect to load a print proof.'}
                    </p>
                  </div>
                )}
              </div>
              <div className="receipt-studio__proof-actions">
                {currentPdfUrl ? (
                  <>
                    <a
                      href={currentPdfUrl}
                      download={`receipt-${selected.design}-${selected.paper}-SAMPLE.pdf`}
                    >
                      <Download aria-hidden="true" />
                      Download sample PDF
                    </a>
                    <a
                      href={currentPdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="receipt-studio__secondary-link"
                    >
                      <ExternalLink aria-hidden="true" />
                      Open PDF
                    </a>
                  </>
                ) : (
                  <button type="button" disabled>
                    <Download aria-hidden="true" />
                    Preparing sample…
                  </button>
                )}
              </div>
              <p className="receipt-studio__sample-note">
                Sample order · not valid for payment. Your saved hotel identity is used. Previewing
                a design does not activate it.
              </p>
            </aside>
          </div>
          <StudioSaveBar
            dirty={dirty}
            busy={save.isPending}
            saved={Boolean(notice)}
            error={save.error?.message}
            reset={reset}
            label="Save receipt settings"
            disabled={!online || conflict || settings.isError}
            detail={
              dirty
                ? 'Review the print proof, then save to use this design and paper for new receipt downloads.'
                : 'Receipt downloads use the saved design. Guests can choose another supported paper size.'
            }
            onSave={() => void apply()}
          />
        </>
      )}
    </StudioPage>
  );
}
