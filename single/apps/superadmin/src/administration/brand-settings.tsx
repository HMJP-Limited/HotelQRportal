import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BRAND_ASSET_GUIDE,
  BRAND_FONTS,
  BRAND_UPLOAD_MAX_BYTES,
  UpdateBrandSettingsSchema,
} from '@hotelqr/contracts';
import type { BrandAssetKind, BrandSettings } from '@hotelqr/contracts';
import { ownerApi as api, ownerBlob, OwnerApiError } from '../api.js';
import { AdminDialog } from './dialog.js';
import { Panel } from './ui.js';
import './brand-settings.css';

type BrandMutationInput = { path: string; method?: string; body: unknown };
type BrandWorkspace = {
  propertyId: string;
  staffOrigin?: string;
  mutate: ReturnType<typeof useMutation<BrandSettings, Error, BrandMutationInput>>;
};
const BrandContext = createContext<BrandWorkspace | null>(null);
function useWorkspace() {
  const value = useContext(BrandContext);
  if (!value) throw new Error('Brand settings are unavailable');
  return value;
}

export function BrandSettingsPage({
  propertyId,
  staffOrigin,
}: {
  propertyId: string;
  staffOrigin?: string;
}) {
  const client = useQueryClient();
  const mutate = useMutation<BrandSettings, Error, BrandMutationInput>({
    mutationFn: ({ path, method = 'POST', body }) =>
      api<BrandSettings>(path, { method, body: JSON.stringify(body) }),
    onSuccess: (brand) => {
      client.setQueryData(['brand-settings', propertyId], brand);
      void client.invalidateQueries({ queryKey: ['brand-preview', propertyId] });
      void client.invalidateQueries({ queryKey: ['public-hotel-brand'] });
      void client.invalidateQueries({ queryKey: ['owner-overview'] });
    },
  });
  if (!propertyId) return <p role="status">Select a hotel to manage its brand kit.</p>;
  return (
    <BrandContext.Provider value={{ propertyId, staffOrigin, mutate }}>
      <div className="owner-page">
        <header className="owner-page-header">
          <span className="owner-kicker">Settings</span>
          <h1>Logos &amp; Brand Kit</h1>
          <p>Manage one hotel identity across sign-in, guest pages and printed QR cards.</p>
        </header>
        {mutate.isSuccess && <p role="status">Brand kit saved.</p>}
        <BrandSettingsContent key={propertyId} />
      </div>
    </BrandContext.Provider>
  );
}
function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const { mutate, propertyId } = useWorkspace();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (mutate.isSuccess) setOpen(false);
  }, [mutate.isSuccess]);
  return (
    <>
      <button
        type="button"
        className="secondary"
        disabled={mutate.isPending}
        onClick={() => {
          mutate.reset();
          setOpen(true);
        }}
      >
        {title}
      </button>
      {open && (
        <AdminDialog title={title} drawer busy={mutate.isPending} close={() => setOpen(false)}>
          {mutate.error && (
            <div role="alert">
              <p>{mutate.error.message}</p>
              {mutate.error instanceof OwnerApiError && mutate.error.status === 409 && (
                <button
                  type="button"
                  onClick={async () => {
                    await client.invalidateQueries({ queryKey: ['brand-settings', propertyId] });
                    mutate.reset();
                    setOpen(false);
                  }}
                >
                  Reload latest brand kit
                </button>
              )}
            </div>
          )}
          {children}
        </AdminDialog>
      )}
    </>
  );
}

function imagePath(url: string) {
  const parsed = new URL(url, window.location.origin);
  return parsed.pathname.startsWith('/api/v1/brand-assets/') ? parsed.pathname : url;
}

function BrandSettingsContent() {
  const { propertyId, mutate, staffOrigin } = useWorkspace();
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const settings = useQuery({
    queryKey: ['brand-settings', propertyId],
    queryFn: () => api<BrandSettings>(`/api/v1/admin/properties/${propertyId}/brand`),
  });
  async function downloadKit() {
    setDownloading(true);
    setDownloadError('');
    try {
      const bytes = await ownerBlob(`/api/v1/admin/properties/${propertyId}/brand/kit`);
      const url = URL.createObjectURL(bytes),
        link = document.createElement('a');
      link.href = url;
      link.download = 'hotelqr-brand-kit.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(
        error instanceof Error ? error.message : 'Unable to download the brand kit.',
      );
    } finally {
      setDownloading(false);
    }
  }
  if (settings.isPending) return <p role="status">Loading brand settings…</p>;
  if (settings.isError)
    return (
      <div role="alert">
        <p>{settings.error.message}</p>
        <button onClick={() => void settings.refetch()}>Retry loading brand settings</button>
      </div>
    );
  const brand = settings.data;
  return (
    <div className="brand-settings" key={propertyId}>
      <Panel
        title="Your brand kit"
        subtitle="Your saved brand kit is shared by authentication pages, guest pages and QR artwork."
      >
        <div className="brand-kit-actions">
          <Drawer title="Edit brand identity & colours">
            <BrandIdentityForm key={brand.revision} brand={brand} />
          </Drawer>
          <button
            type="button"
            onClick={() => void downloadKit()}
            disabled={downloading || mutate.isPending}
          >
            {downloading ? 'Preparing brand kit…' : 'Download brand kit (ZIP)'}
          </button>
          {staffOrigin && (
            <a href={`${staffOrigin.replace(/\/$/, '')}/management/qr-cards`}>Print QR cards</a>
          )}
        </div>
        {downloadError && (
          <p role="alert" className="form-error">
            {downloadError}
          </p>
        )}
        <div className="brand-identity-summary">
          <h2>{brand.identity.displayName}</h2>
          <p>
            {brand.identity.tagline || 'Add a brand tagline from Edit brand identity & colours.'}
          </p>
          <p>
            {brand.identity.websiteUrl ?? 'Website not set'} ·{' '}
            {brand.identity.email ?? 'Email not set'}
          </p>
          <p>
            {brand.identity.phone || 'Phone not set'}
            <br />
            {brand.identity.address || 'Address not set'}
          </p>
          <p>
            Headings: {BRAND_FONTS[brand.identity.headingFont]} · Body:{' '}
            {BRAND_FONTS[brand.identity.bodyFont]}
          </p>
          <p>Authentication logo width: {brand.identity.authLogoWidth ?? 156} px</p>
          <ul className="brand-swatches" aria-label="Saved brand colours">
            {Object.entries(brand.palette).map(([key, value]) => (
              <li key={key}>
                <span style={{ backgroundColor: value }} />
                <strong>{key.replace(/([A-Z])/g, ' $1')}</strong>
                <code>{value}</code>
              </li>
            ))}
          </ul>
        </div>
        <p>
          The ZIP includes uploaded assets, your identity and colour settings, CSS colour variables,
          font files with licences, and an offline brand guide. Keep the original design masters
          separately.
        </p>
      </Panel>
      <Panel
        title="Logos & imagery"
        subtitle="Manage the logos for light and dark backgrounds, the app icon, favicon and cover image. New QR downloads use the latest saved branding; printed QR links stay valid."
      >
        {brand.legacyLogoUrl && (
          <p className="form-guidance">
            A linked logo exists in hotel settings. Upload the same logo below to embed it in print
            exports. QR rendering never downloads external image URLs.
          </p>
        )}
        {!brand.assets.some((asset) => asset.kind === 'logo') && (
          <p className="form-guidance">
            Upload a primary logo to brand your sign-in pages and QR cards. Until then, cards show
            the hotel name.
          </p>
        )}
        <div className="brand-asset-grid">
          {(Object.keys(BRAND_ASSET_GUIDE) as BrandAssetKind[]).map((kind) => {
            const guide = BRAND_ASSET_GUIDE[kind],
              asset = brand.assets.find((value) => value.kind === kind);
            return (
              <article key={kind} className="brand-asset-card">
                <h3>
                  {kind === 'logo'
                    ? 'Logo for light backgrounds'
                    : kind === 'logo_dark'
                      ? 'Logo for dark backgrounds'
                      : guide.title}
                </h3>
                <div className={`brand-asset-preview ${kind === 'logo_dark' ? 'is-dark' : ''}`}>
                  {asset ? (
                    <img src={imagePath(asset.url)} alt={`Saved ${guide.title.toLowerCase()}`} />
                  ) : (
                    <p>No image uploaded</p>
                  )}
                </div>
                <p>
                  <strong>Recommended: {guide.size}</strong>
                </p>
                <p>{guide.advice}</p>
                {asset && (
                  <p>
                    {asset.width} × {asset.height} px · {(asset.sizeBytes / 1024).toFixed(0)} KiB
                    <br />
                    <span>{asset.fileName}</span>
                  </p>
                )}
                {asset &&
                  (kind === 'logo' || kind === 'logo_dark') &&
                  Math.max(asset.width, asset.height) < 1000 && (
                    <p className="form-guidance">
                      This logo is small for print. Upload a larger original for a sharper A4 card;
                      a larger QR download cannot restore missing logo detail.
                    </p>
                  )}
                <Drawer title={`${asset ? 'Replace' : 'Upload'} ${guide.title.toLowerCase()}`}>
                  <BrandAssetForm key={`${brand.revision}-${kind}`} brand={brand} kind={kind} />
                </Drawer>
              </article>
            );
          })}
        </div>
      </Panel>
      <Panel
        title="How to prepare and use your branding"
        subtitle="Upload checklist and print instructions for the hotel team."
      >
        <ol className="brand-instructions">
          <li>
            <strong>Prepare the logo.</strong> Use a transparent PNG, ideally 3000 × 1000 pixels for
            a wide wordmark. A tightly framed square logo also works: it is fitted without cropping
            or stretching. For a clear A4 print, aim for at least 1200 pixels wide. Export SVG, AI,
            EPS or PDF masters to PNG before uploading.
          </li>
          <li>
            <strong>Choose the correct variation.</strong> Upload a dark/coloured primary logo for
            light designs and a white/light logo for dark designs. If a light logo is missing, the
            primary logo is placed on a white backing. A light logo is used only when a primary logo
            is present.
          </li>
          <li>
            <strong>Use supported files.</strong> PNG, JPEG and WebP are accepted, up to 5 MiB per
            file and 25 megapixels. Animated images and SVG uploads are not accepted. Logos and
            icons are stored as lossless PNG; cover photos use optimized WebP. Metadata is removed.
            Images are never enlarged, so a larger download cannot restore detail missing from the
            upload.
          </li>
          <li>
            <strong>Add the rest of the kit.</strong> Use a square 1024 × 1024 icon and a landscape
            2400 × 1600 cover photo. Add the display name, tagline, website, business contacts,
            colours and heading/body fonts. Text contrast is checked when saving colours. The guest
            menu uses the saved palette and cover image; QR cards retain the selected design's
            colour palette.
          </li>
          <li>
            <strong>Preview, then save.</strong> Choose Upload or Replace, inspect the image on the
            light/dark preview and select Save image. A file selection is only a preview until
            saved. Use the Remove image control to clear an asset. Identity and colours are saved
            separately. A concurrent admin update requires reloading before another save.
          </li>
          <li>
            <strong>Check the final card.</strong> Use the previews below, then open Print QR Cards
            and select the active design. Changing a logo does not change the active design or
            signed location links. Download fresh artwork after a branding change; already
            downloaded or printed artwork cannot update itself.
          </li>
          <li>
            <strong>Print correctly.</strong> Choose A4 or A5. Each sheet contains one full-page
            upright design and one location QR code, including table-tent placements. Print at
            actual size / 100%; borderless printing reaches the paper edge. PNG/JPEG exports are
            4961 × 6993 pixels at 600 dpi. Preserve the QR's white quiet zone and scan a printed
            sample before distributing the cards.
          </li>
          <li>
            <strong>Share the kit.</strong> Download the ZIP for your designer or printer. Keep the
            logo proportions, allow clear space of at least a quarter of its height, and avoid
            recolouring or placing the logo over busy photography.
          </li>
        </ol>
      </Panel>
      <Panel
        title="Saved logo on QR designs"
        subtitle="These samples use saved branding. Choose the active layout on Print QR Cards."
      >
        <div className="brand-qr-previews">
          {(['signature_evergreen', 'ivory_editorial'] as const).map((design) => (
            <BrandQrPreview
              key={`${brand.revision}-${design}`}
              propertyId={propertyId}
              design={design}
            />
          ))}
        </div>
      </Panel>
    </div>
  );
}

const colourLabels: Record<string, string> = {
  primaryColor: 'Primary colour',
  primaryForegroundColor: 'Primary text colour',
  accentColor: 'Accent colour',
  surfaceColor: 'Page surface colour',
};

function BrandIdentityForm({ brand }: { brand: BrandSettings }) {
  const { propertyId, mutate } = useWorkspace();
  const [identity, setIdentity] = useState(brand.identity),
    [palette, setPalette] = useState(brand.palette),
    [error, setError] = useState('');
  return (
    <form
      className="catalog-form settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        const result = UpdateBrandSettingsSchema.safeParse({
          expectedRevision: brand.revision,
          identity,
          palette,
        });
        if (!result.success) {
          setError(result.error.issues.map((issue) => issue.message).join(' '));
          return;
        }
        setError('');
        mutate.mutate({
          path: `/api/v1/admin/properties/${propertyId}/brand`,
          method: 'PUT',
          body: result.data,
        });
      }}
    >
      {(
        [
          ['displayName', 'Brand display name'],
          ['tagline', 'Tagline'],
          ['websiteUrl', 'Website (HTTPS)'],
          ['email', 'Business email'],
          ['phone', 'Business phone'],
          ['address', 'Business address'],
        ] as const
      ).map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            name={key}
            type={key === 'email' ? 'email' : key === 'websiteUrl' ? 'url' : 'text'}
            value={identity[key] ?? ''}
            required={key === 'displayName'}
            maxLength={
              key === 'address'
                ? 500
                : key === 'email'
                  ? 254
                  : key === 'phone'
                    ? 80
                    : key === 'websiteUrl'
                      ? 2048
                      : 160
            }
            onChange={(event) =>
              setIdentity({
                ...identity,
                [key]: event.target.value || (key === 'websiteUrl' || key === 'email' ? null : ''),
              })
            }
          />
        </label>
      ))}
      <label className="span-2">
        Authentication logo width (px)
        <input
          name="authLogoWidth"
          type="number"
          min={64}
          max={400}
          step={1}
          required
          value={Number.isNaN(identity.authLogoWidth) ? '' : identity.authLogoWidth}
          onChange={(event) =>
            setIdentity({ ...identity, authLogoWidth: event.target.valueAsNumber })
          }
          aria-describedby="auth-logo-width-help"
        />
        <small id="auth-logo-width-help">
          64–400 px. Applies to all staff and super admin authentication designs. The logo keeps its
          proportions and fits smaller screens automatically.
        </small>
      </label>
      {(['headingFont', 'bodyFont'] as const).map((key) => (
        <label key={key}>
          {key === 'headingFont' ? 'Heading font' : 'Body font'}
          <select
            value={identity[key]}
            onChange={(event) =>
              setIdentity({ ...identity, [key]: event.target.value as typeof identity.headingFont })
            }
          >
            {Object.entries(BRAND_FONTS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {Object.entries(palette).map(([key, value]) => (
        <label key={key}>
          {
            {
              primaryColor: 'Primary colour',
              primaryForegroundColor: 'Primary text colour',
              accentColor: 'Accent colour',
              surfaceColor: 'Page surface colour',
            }[key]
          }
          <input
            type="color"
            aria-label={colourLabels[key]}
            value={value}
            onChange={(event) => setPalette({ ...palette, [key]: event.target.value })}
          />
          <code>{value}</code>
        </label>
      ))}
      <p className="span-2 form-guidance">
        Primary text must contrast with the primary colour at 4.5:1 or better. The page surface must
        contrast with dark body text at 4.5:1. QR template colours stay with the selected design.
      </p>
      {error && (
        <p role="alert" className="form-error span-2">
          {error}
        </p>
      )}
      <button disabled={mutate.isPending}>Save brand settings</button>
    </form>
  );
}

function BrandAssetForm({ brand, kind }: { brand: BrandSettings; kind: BrandAssetKind }) {
  const { propertyId, mutate } = useWorkspace();
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [error, setError] = useState(''),
    [reading, setReading] = useState(false);
  const asset = brand.assets.find((value) => value.kind === kind),
    guide = BRAND_ASSET_GUIDE[kind];
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function select(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    setError('');
    if (
      next &&
      (!['image/png', 'image/jpeg', 'image/webp'].includes(next.type) ||
        next.size > BRAND_UPLOAD_MAX_BYTES)
    ) {
      setFile(null);
      setError('Choose a PNG, JPEG or WebP up to 5 MiB.');
      return;
    }
    setFile(next);
  }
  async function save() {
    if (!file || reading) return;
    setReading(true);
    setError('');
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]!);
        reader.onerror = () =>
          reject(new Error('Unable to read the image. Choose the file again.'));
        reader.readAsDataURL(file);
      });
      mutate.mutate({
        path: `/api/v1/admin/properties/${propertyId}/brand/assets/${kind}`,
        body: { expectedRevision: brand.revision, fileName: file.name, data },
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to read the file.');
    } finally {
      setReading(false);
    }
  }
  return (
    <form
      className="brand-asset-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p>
        <strong>Recommended: {guide.size}</strong>. {guide.advice}
      </p>
      <p>PNG, JPEG or WebP · up to 5 MiB · still images up to 25 megapixels.</p>
      <label>
        Choose {guide.title.toLowerCase()}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={select}
          disabled={reading || mutate.isPending}
        />
      </label>
      {(preview || asset) && (
        <div className={`brand-asset-preview ${kind === 'logo_dark' ? 'is-dark' : ''}`}>
          <img src={preview || imagePath(asset!.url)} alt={`${guide.title} preview`} />
        </div>
      )}
      {file && (
        <p role="status">
          Selected: {file.name} · {(file.size / 1024).toFixed(0)} KiB. Select Save image to apply
          it.
        </p>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <button disabled={!file || reading || mutate.isPending}>
        {reading ? 'Reading image…' : 'Save image'}
      </button>
      {asset && (
        <button
          type="button"
          className="secondary"
          disabled={reading || mutate.isPending}
          onClick={() => {
            if (window.confirm(`Remove the ${guide.title.toLowerCase()} from the brand kit?`))
              mutate.mutate({
                path: `/api/v1/admin/properties/${propertyId}/brand/assets/${kind}`,
                method: 'DELETE',
                body: { expectedRevision: brand.revision },
              });
          }}
        >
          Remove image
        </button>
      )}
    </form>
  );
}

function BrandQrPreview({
  propertyId,
  design,
}: {
  propertyId: string;
  design: 'signature_evergreen' | 'ivory_editorial';
}) {
  const preview = useQuery({
    queryKey: ['brand-preview', propertyId, design],
    queryFn: () =>
      api<{ svg: string }>(
        `/api/v1/admin/properties/${propertyId}/qr-design/preview?design=${design}&type=table`,
      ),
  });
  return (
    <figure>
      {preview.isPending ? (
        <p role="status">Loading QR preview…</p>
      ) : preview.isError ? (
        <p role="alert">
          Unable to load the QR preview.{' '}
          <button onClick={() => void preview.refetch()}>Retry preview</button>
        </p>
      ) : (
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.data.svg)}`}
          alt={`${design === 'signature_evergreen' ? 'Dark' : 'Light'} QR card with saved branding`}
        />
      )}
      <figcaption>
        {design === 'signature_evergreen'
          ? 'Dark design · light logo or primary logo on white'
          : 'Light design · primary logo'}
      </figcaption>
    </figure>
  );
}
