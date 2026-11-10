import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ImageIcon, Search, Utensils, Store } from 'lucide-react';
import { GUEST_DESIGNS, GuestExperienceConfigSchema } from '@hotelqr/contracts';
import { GuestExperienceForm } from '../../staff/src/components/guest-experience-form.js';
import { ownerApi } from './api.js';
import { AdminDialog } from './administration/dialog.js';
import { PolicyCard } from './administration/policy-ui.js';
import { StudioPage, StudioSummary, useSettingsGuard } from './administration/settings-studio.js';
type Item = {
  id: string;
  sku: string;
  baseNameI18n: Record<string, string>;
  imageUrl?: string | null;
};
type GuestProperty = {
  id: string;
  name: string;
  locale: string;
  updatedAt: string;
  branding: unknown;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
};
export function GuestOrderingSettings({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const property = useQuery({
    queryKey: ['owner-guest-property', propertyId],
    queryFn: () => ownerApi<GuestProperty>(`/api/v1/admin/properties/${propertyId}`),
  });
  const menu = useQuery({
    queryKey: ['owner-guest-menu', propertyId],
    queryFn: () => ownerApi<Item[]>(`/api/v1/admin/menu-items?propertyId=${propertyId}`),
  });
  const [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(0),
    [photo, setPhoto] = useState<Item | null>(null);
  useSettingsGuard(dirty, busy);
  const config = GuestExperienceConfigSchema.safeParse(
    property.data?.branding &&
      typeof property.data.branding === 'object' &&
      'guestExperience' in property.data.branding
      ? property.data.branding.guestExperience
      : undefined,
  );
  const presentation = config.success ? config.data : GuestExperienceConfigSchema.parse({});
  const items = menu.data ?? [],
    visible = items.filter((item) =>
      `${item.baseNameI18n[property.data?.locale ?? 'en'] ?? item.baseNameI18n.en ?? item.sku} ${item.sku}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ),
    pages = Math.max(1, Math.ceil(visible.length / 9)),
    currentPage = Math.min(page, pages - 1);
  async function guestRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const result = await ownerApi<T>(path, init);
    if (init?.method === 'PUT' && path.endsWith('/guest-experience'))
      client.setQueryData(['owner-guest-property', propertyId], result);
    return result;
  }
  const name = (item: Item) =>
    item.baseNameI18n[property.data?.locale ?? 'en'] ??
    item.baseNameI18n.en ??
    Object.values(item.baseNameI18n)[0] ??
    item.sku;
  return (
    <StudioPage
      title="Guest Ordering"
      description="Shape the guest menu, customise each outlet and keep your dish photography up to date."
    >
      {property.isPending && (
        <p className="studio-availability" role="status">
          Loading customer ordering settings…
        </p>
      )}
      {property.isError && (
        <div className="studio-availability" role="alert">
          <p>
            {property.error.message}
            {property.data ? ' Your editor remains available.' : ''}
          </p>
          <button type="button" onClick={() => void property.refetch()}>
            Retry guest settings
          </button>
        </div>
      )}
      {property.data && (
        <>
          <div className="studio-summary-grid">
            <StudioSummary
              icon={Utensils}
              eyebrow="SAVED HOTEL DEFAULT"
              title={GUEST_DESIGNS[presentation.default.design].name}
              description={property.data.name}
            />
            <StudioSummary
              icon={Store}
              eyebrow="OUTLET PRESENTATION"
              title={`${Object.keys(presentation.outletOverrides).length} customised outlets`}
              description={`${property.data.outlets.length} outlets · others inherit the hotel default`}
            />
          </div>
          {menu.isError && (
            <div className="policy-feedback" role="alert">
              <div>
                <strong>Dish catalog could not refresh</strong>
                <p>{menu.error.message} The design editor remains available.</p>
                <button
                  type="button"
                  className="policy-text-button"
                  onClick={() => void menu.refetch()}
                >
                  Retry dish catalog
                </button>
              </div>
            </div>
          )}
          {menu.isPending && <p role="status">Loading dishes for previews…</p>}
          <GuestExperienceForm
            studio
            property={property.data}
            outlets={property.data.outlets}
            items={items}
            request={guestRequest}
            onDirtyChange={setDirty}
            onBusyChange={setBusy}
            onSaved={async () => {
              await Promise.all([
                client.invalidateQueries({ queryKey: ['owner-guest-property', propertyId] }),
                client.invalidateQueries({ queryKey: ['owner-overview'] }),
              ]);
            }}
          />
          <section className="studio-photos" aria-label="Dish photo library">
            <PolicyCard
              title="Dish photo library"
              description={`${items.filter((item) => item.imageUrl).length} of ${items.length} dishes have a photo URL configured.`}
              icon={Camera}
            >
              <label className="policy-search studio-library-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Find a dish photo"
                  placeholder="Find a dish or SKU…"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(0);
                  }}
                />
              </label>
              <div className="studio-photo-grid">
                {visible.slice(currentPage * 9, currentPage * 9 + 9).map((item) => (
                  <article className="studio-photo-card" key={item.id}>
                    <div className="studio-photo-thumb">
                      <ImageIcon aria-hidden="true" />
                      {item.imageUrl && (
                        <img
                          key={item.imageUrl}
                          src={item.imageUrl}
                          alt=""
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                        />
                      )}
                    </div>
                    <div>
                      <h3>{name(item)}</h3>
                      <p>
                        {item.sku} · {item.imageUrl ? 'Photo URL saved' : 'No photo configured'}
                      </p>
                      <button
                        type="button"
                        className="policy-secondary"
                        onClick={() => setPhoto(item)}
                        aria-label={`Edit photo for ${name(item)}`}
                      >
                        Edit photo
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {!visible.length && (
                <div className="policy-empty">
                  <ImageIcon aria-hidden="true" />
                  <h3>{items.length ? 'No matching dishes' : 'No dishes available'}</h3>
                  <p>
                    {items.length
                      ? 'Try another dish name or SKU.'
                      : 'Add dishes to the library to manage their photos here.'}
                  </p>
                </div>
              )}
              {pages > 1 && (
                <div className="archive-pagination">
                  <span>
                    Page {currentPage + 1} of {pages}
                  </span>
                  <div>
                    <button
                      type="button"
                      className="policy-secondary"
                      disabled={currentPage === 0}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      Previous photos
                    </button>
                    <button
                      type="button"
                      className="policy-secondary"
                      disabled={currentPage >= pages - 1}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      Next photos
                    </button>
                  </div>
                </div>
              )}
            </PolicyCard>
          </section>
        </>
      )}
      {photo && (
        <DishPhotoDrawer
          item={photo}
          name={name(photo)}
          propertyId={propertyId}
          close={() => setPhoto(null)}
        />
      )}
    </StudioPage>
  );
}
function DishPhotoDrawer({
  item,
  name,
  propertyId,
  close,
}: {
  item: Item;
  name: string;
  propertyId: string;
  close: () => void;
}) {
  const client = useQueryClient();
  const [url, setUrl] = useState(item.imageUrl ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const inFlight = useRef(false);
  useSettingsGuard(false, busy);
  async function save() {
    if (inFlight.current || busy) return;
    const next = url.trim();
    try {
      if (next && !['http:', 'https:'].includes(new URL(next).protocol)) throw new Error();
    } catch {
      setError('Enter a complete HTTP or HTTPS photo URL, or clear it to remove the saved photo.');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await ownerApi(`/api/v1/admin/menu-items/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ imageUrl: next || null }),
      });
      client.setQueryData<Item[]>(['owner-guest-menu', propertyId], (previous) =>
        (previous ?? []).map((record) =>
          record.id === item.id ? { ...record, imageUrl: next || null } : record,
        ),
      );
      void client.invalidateQueries({ queryKey: ['owner-guest-menu', propertyId] });
      close();
    } catch (reason) {
      setError(
        `${reason instanceof Error ? reason.message : 'Unable to save the photo.'} Your URL has been kept for retry.`,
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <AdminDialog title="Edit dish photo" drawer busy={busy} close={close}>
      <div className="policy-dialog-body">
        <h3>{name}</h3>
        <p>{item.sku}</p>
        <form
          className="studio-photo-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          noValidate
        >
          <label className="studio-field">
            Photo URL for {name}
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={url}
              disabled={busy}
              onChange={(event) => {
                setUrl(event.target.value);
                setError('');
              }}
              placeholder="https://…"
            />
          </label>
          <p>Use an HTTPS photo of the actual dish. Clear the URL to remove its saved photo.</p>
          {error && (
            <p className="policy-dialog-error" role="alert">
              {error}
            </p>
          )}
          <div className="policy-dialog-actions">
            <button type="button" className="policy-secondary" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" disabled={busy || url.trim() === (item.imageUrl ?? '')}>
              {busy ? 'Saving photo…' : 'Save photo'}
            </button>
          </div>
        </form>
      </div>
    </AdminDialog>
  );
}
