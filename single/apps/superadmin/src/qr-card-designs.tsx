import { useRef, useState, type MouseEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Expand, Palette, QrCode, Search } from 'lucide-react';
import {
  QR_CARD_DESIGNS,
  QrDesignSettingsSchema,
  QrDesignPreviewSchema,
  type QrCardDesign,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';
import { AdminDialog } from './administration/dialog.js';
import { PolicyCard } from './administration/policy-ui.js';
import {
  StudioPage,
  StudioSummary,
  StudioSaveBar,
  useSettingsGuard,
} from './administration/settings-studio.js';
import { staffConfigurationOrigin } from './administration/configuration-data.js';
import type { OwnerSection } from './administration/navigation-data.js';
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
    [type, setType] = useState('room'),
    [query, setQuery] = useState(''),
    [expanded, setExpanded] = useState(false),
    [notice, setNotice] = useState('');
  const submitting = useRef(false);
  const selected = draft?.design ?? settings.data?.activeDesign ?? 'signature_evergreen';
  const dirty = Boolean(draft && draft.design !== draft.base);
  const conflict = dirty && draft?.revision !== settings.data?.revision;
  const active = QR_CARD_DESIGNS.find((design) => design.id === settings.data?.activeDesign),
    chosen = QR_CARD_DESIGNS.find((design) => design.id === selected)!;
  const preview = useQuery({
    queryKey: ['qr-design-preview', propertyId, selected, type],
    enabled: Boolean(settings.data),
    staleTime: 60000,
    queryFn: async ({ signal }) =>
      QrDesignPreviewSchema.parse(
        await ownerApi(
          `/api/v1/admin/properties/${propertyId}/qr-design/preview?design=${selected}&type=${type}`,
          { signal },
        ),
      ),
  });
  const save = useMutation({
    mutationFn: async () =>
      QrDesignSettingsSchema.parse(
        await ownerApi(`/api/v1/admin/properties/${propertyId}/qr-design`, {
          method: 'POST',
          body: JSON.stringify({
            design: selected,
            expectedRevision: draft?.revision ?? settings.data!.revision,
          }),
        }),
      ),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      setDraft(null);
      setNotice('Active QR design saved. New image and PDF downloads use this design.');
    },
    onError: () => {
      void settings.refetch();
    },
  });
  useSettingsGuard(dirty, save.isPending);
  async function apply() {
    if (
      submitting.current ||
      save.isPending ||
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
      /* Preserve the selected design for retry. */
    } finally {
      submitting.current = false;
    }
  }
  function reset() {
    setDraft(null);
    save.reset();
    setNotice('');
  }
  const visible = QR_CARD_DESIGNS.filter((design) =>
    `${design.name} ${design.description}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const image = preview.data ? (
    <img
      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.data.svg)}`}
      width="420"
      height="592"
      alt={`${chosen.name} ${type} card preview`}
    />
  ) : null;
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
  return (
    <StudioPage
      title="QR Code Printing"
      description="Only the Hotel Super Admin selects the active design. Review room and table previews here; staff print the approved design from Print QR Cards."
    >
      <div className="studio-summary-grid">
        <StudioSummary
          icon={QrCode}
          eyebrow="ACTIVE QR CARD DESIGN"
          title={active?.name ?? (settings.isError ? 'Unavailable' : 'Loading…')}
          description={propertyName}
        />
        <StudioSummary
          icon={Palette}
          eyebrow="DESIGN LIBRARY"
          title={`${QR_CARD_DESIGNS.length} card designs`}
          description="Room and table cards · existing printed links stay valid"
        />
      </div>
      <div className="studio-link-row">
        <button
          type="button"
          className="policy-secondary"
          disabled={!preview.data || preview.isFetching || preview.isError}
          onClick={() => setExpanded(true)}
        >
          <Expand aria-hidden="true" />
          Preview selected card
        </button>
        <a
          href={`/settings/brand?propertyId=${encodeURIComponent(propertyId)}`}
          onClick={brandLink}
        >
          Logos & Brand Kit
          <ArrowUpRight aria-hidden="true" />
        </a>
        <a
          href={`${staffConfigurationOrigin(staffOrigin ?? '')}/management/qr-cards?propertyId=${encodeURIComponent(propertyId)}`}
        >
          Print QR cards
          <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      {settings.isPending && (
        <p className="studio-availability" role="status">
          Loading QR design…
        </p>
      )}
      {settings.isError && (
        <div className="studio-availability" role="alert">
          <p>{settings.error.message}</p>
          <button type="button" onClick={() => void settings.refetch()}>
            Retry design settings
          </button>
        </div>
      )}
      {settings.data && (
        <section
          className="qr-design-panel studio-qr-workspace"
          aria-label="QR card design settings"
        >
          <div className="studio-qr-layout">
            <PolicyCard
              title="Choose a card design"
              description="The active design is saved separately from your current selection."
              icon={Palette}
            >
              <label className="policy-search studio-library-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Find a QR card design"
                  placeholder="Find a design…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <fieldset className="studio-qr-grid" disabled={save.isPending || settings.isError}>
                <legend className="policy-sr-only">Card design</legend>
                {visible.map((design) => (
                  <label
                    className={`qr-design-choice studio-qr-choice${selected === design.id ? ' is-selected' : ''}`}
                    key={design.id}
                  >
                    <input
                      type="radio"
                      name={`qr-design-${propertyId}`}
                      checked={selected === design.id}
                      onChange={() => {
                        setDraft(
                          design.id === settings.data.activeDesign
                            ? null
                            : {
                                design: design.id,
                                base: draft?.base ?? settings.data.activeDesign,
                                revision: draft?.revision ?? settings.data.revision,
                              },
                        );
                        save.reset();
                        setNotice('');
                      }}
                    />
                    <span
                      className="studio-qr-colour"
                      style={{ backgroundColor: design.colour }}
                      aria-hidden="true"
                    >
                      <QrCode />
                    </span>
                    <span>
                      <strong>
                        {QR_CARD_DESIGNS.indexOf(design) + 1}. {design.name}
                      </strong>
                      <small>{design.description}</small>
                      {settings.data.activeDesign === design.id && <em>Active</em>}
                    </span>
                  </label>
                ))}
              </fieldset>
              {!visible.length && (
                <div className="policy-empty">
                  <Search aria-hidden="true" />
                  <h3>No matching designs</h3>
                  <button type="button" className="policy-secondary" onClick={() => setQuery('')}>
                    Clear design search
                  </button>
                </div>
              )}
            </PolicyCard>
            <aside className="studio-qr-preview">
              <PolicyCard
                title="Card preview"
                description={`${dirty ? 'Unsaved selection' : 'Saved design'} · ${chosen.name}`}
                icon={QrCode}
                actions={
                  <button
                    type="button"
                    className="policy-secondary"
                    disabled={!preview.data || preview.isFetching || preview.isError}
                    onClick={() => setExpanded(true)}
                    aria-label="Enlarge card preview"
                  >
                    <Expand aria-hidden="true" />
                  </button>
                }
              >
                <label className="studio-field">
                  Preview destination
                  <select
                    aria-label="Preview destination"
                    value={type}
                    onChange={(event) => setType(event.target.value)}
                  >
                    <option value="room">Room</option>
                    <option value="table">Table</option>
                  </select>
                </label>
                <figure className="studio-card-artwork" aria-busy={preview.isFetching}>
                  {preview.isPending && <p role="status">Preparing preview…</p>}
                  {preview.isError && (
                    <div role="alert">
                      <p>Preview could not be loaded.</p>
                      <button
                        type="button"
                        className="policy-secondary"
                        onClick={() => void preview.refetch()}
                      >
                        Retry preview
                      </button>
                    </div>
                  )}
                  {!preview.isError && image}
                  <figcaption>
                    Sample location. Downloads contain each location’s own QR code. Each PDF page
                    contains one full-page card design.
                  </figcaption>
                </figure>
              </PolicyCard>
            </aside>
          </div>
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
            disabled={conflict || settings.isError}
            detail={dirty ? `Selected: ${chosen.name}` : `Active: ${active?.name}`}
            onSave={() => void apply()}
          />
        </section>
      )}
      {expanded && preview.data && (
        <AdminDialog title={`${chosen.name} card preview`} drawer close={() => setExpanded(false)}>
          <div
            className="policy-dialog-body studio-enlarged-preview"
            tabIndex={0}
            role="region"
            aria-label="Scrollable card preview"
          >
            {image}
            <p>Preview only · {type} card. Print-ready cards use each destination’s QR code.</p>
          </div>
        </AdminDialog>
      )}
    </StudioPage>
  );
}
