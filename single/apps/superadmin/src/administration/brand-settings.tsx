import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useRasterPreview } from '@hotelqr/auth-ui/raster-preview';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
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
import { Check, Pencil, Upload, RefreshCw } from 'lucide-react';
import { BrandOverview } from './brand-overview.js';
import type { OwnerSection } from './navigation-data.js';
import './brand-settings.css';

type BrandMutationInput = { path: string; method?: string; body: unknown };
type BrandWorkspace = {
  propertyId: string;
  staffOrigin?: string;
  navigate?: (section: OwnerSection) => void;
  preparing: boolean;
  setPreparing: (value: boolean) => void;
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
  navigate,
}: {
  propertyId: string;
  staffOrigin?: string;
  navigate?: (section: OwnerSection) => void;
}) {
  const client = useQueryClient();
  const [preparing, setPreparing] = useState(false);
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
    <BrandContext.Provider
      value={{ propertyId, staffOrigin, navigate, mutate, preparing, setPreparing }}
    >
      <div className="owner-page brand-workspace">
        <header className="owner-page-header">
          <span className="owner-kicker">Settings</span>
          <h1>Logos &amp; Brand Kit</h1>
          <p>Manage one hotel identity across sign-in, guest pages and printed QR cards.</p>
        </header>
        {mutate.isSuccess && (
          <p className="brand-saved-notice" role="status">
            <Check aria-hidden="true" />
            Brand kit saved.
          </p>
        )}
        <BrandSettingsContent key={propertyId} />
      </div>
    </BrandContext.Provider>
  );
}
function Drawer({
  title,
  label,
  children,
}: {
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const { mutate, propertyId, preparing } = useWorkspace();
  const client = useQueryClient();
  // Capture the editor when opened. A background refresh must not replace an active draft.
  const [content, setContent] = useState<ReactNode>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState('');
  const busy = mutate.isPending || preparing || reloading;
  useEffect(() => {
    if (mutate.isSuccess) setContent(null);
  }, [mutate.isSuccess]);
  async function reload() {
    setReloading(true);
    setReloadError('');
    try {
      await client.fetchQuery({
        queryKey: ['brand-settings', propertyId],
        queryFn: () => api<BrandSettings>(`/api/v1/admin/properties/${propertyId}/brand`),
        staleTime: 0,
      });
      mutate.reset();
      setContent(null);
    } catch {
      setReloadError('The latest brand kit could not load. Your draft is still open. Try again.');
    } finally {
      setReloading(false);
    }
  }
  const Icon = title.startsWith('Edit') ? Pencil : Upload;
  return (
    <>
      <button
        type="button"
        className="brand-edit-button"
        disabled={busy}
        onClick={() => {
          mutate.reset();
          setReloadError('');
          setContent(children);
        }}
      >
        <Icon aria-hidden="true" />
        {label ?? title}
      </button>
      {content && (
        <AdminDialog title={title} drawer busy={busy} close={() => setContent(null)}>
          <div className="brand-dialog-scroll">
            {mutate.error && (
              <div className="brand-panel-error" role="alert">
                <p>{mutate.error.message}</p>
                {mutate.error instanceof OwnerApiError && mutate.error.status === 409 && (
                  <>
                    <p>
                      Reload the saved brand kit to start again. Your current draft stays open until
                      the reload succeeds.
                    </p>
                    <button type="button" disabled={busy} onClick={() => void reload()}>
                      <RefreshCw aria-hidden="true" />
                      {reloading ? 'Reloading…' : 'Reload latest brand kit'}
                    </button>
                  </>
                )}
                {reloadError && <p>{reloadError}</p>}
              </div>
            )}
            <fieldset className="brand-dialog-fields" disabled={busy}>
              {content}
            </fieldset>
          </div>
        </AdminDialog>
      )}
    </>
  );
}

function imagePath(url: string) {
  const parsed = new URL(url, window.location.origin);
  if (parsed.pathname.startsWith('/api/v1/brand-assets/')) return parsed.pathname;
  return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
}

function BrandSettingsContent() {
  const { propertyId, mutate, staffOrigin, navigate, preparing } = useWorkspace();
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
  if (settings.isPending) return <LoadingSkeleton label="Loading brand settings…" />;
  if (settings.isError && !settings.data)
    return (
      <div role="alert">
        <p>{settings.error.message}</p>
        <button onClick={() => void settings.refetch()}>Retry loading brand settings</button>
      </div>
    );
  const brand = settings.data!;
  return (
    <BrandOverview
      brand={brand}
      propertyId={propertyId}
      staffOrigin={staffOrigin}
      navigate={navigate}
      busy={mutate.isPending || preparing}
      refreshing={settings.isFetching}
      stale={settings.isError}
      refresh={() => void settings.refetch()}
      downloading={downloading}
      downloadError={downloadError}
      download={() => void downloadKit()}
      editor={(section, label) => (
        <Drawer title="Edit brand identity & colours" label={label}>
          <BrandIdentityForm brand={brand} initialSection={section} />
        </Drawer>
      )}
      assetEditor={(kind) => (
        <Drawer
          title={`${brand.assets.some((a) => a.kind === kind) ? 'Replace' : 'Upload'} ${BRAND_ASSET_GUIDE[kind].title.toLowerCase()}`}
        >
          <BrandAssetForm brand={brand} kind={kind} />
        </Drawer>
      )}
      qrPreview={(design) => (
        <BrandQrPreview
          key={`${brand.revision}-${design}`}
          propertyId={propertyId}
          design={design}
        />
      )}
    />
  );
}

const colourLabels: Record<string, string> = {
  primaryColor: 'Primary colour',
  primaryForegroundColor: 'Primary text colour',
  accentColor: 'Accent colour',
  surfaceColor: 'Page surface colour',
};

function BrandIdentityForm({
  brand,
  initialSection = 'identity',
}: {
  brand: BrandSettings;
  initialSection?: 'identity' | 'palette' | 'typography';
}) {
  const { propertyId, mutate } = useWorkspace();
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (initialSection === 'identity') return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(`brand-editor-${initialSection}`)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [initialSection]);
  const [identity, setIdentity] = useState(brand.identity),
    [palette, setPalette] = useState(brand.palette),
    [error, setError] = useState('');
  return (
    <form
      className="brand-identity-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (mutate.isPending) return;
        const result = UpdateBrandSettingsSchema.safeParse({
          expectedRevision: brand.revision,
          identity,
          palette,
        });
        if (!result.success) {
          setError(result.error.issues.map((issue) => issue.message).join(' '));
          requestAnimationFrame(() => errorRef.current?.focus());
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
      <section className="brand-editor-section">
        <h3>Hotel identity & contacts</h3>
        <p>Use the identity guests and your team recognize.</p>
        <div className="brand-editor-grid">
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
                    [key]:
                      event.target.value || (key === 'websiteUrl' || key === 'email' ? null : ''),
                  })
                }
              />
            </label>
          ))}
        </div>
      </section>
      <section className="brand-editor-section">
        <h3 id="brand-editor-typography" tabIndex={-1}>
          Typography & logo display
        </h3>
        <p>Choose the kit’s fonts and the sign-in logo size.</p>
        <div className="brand-editor-grid">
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
              64–400 px. Applies to all staff and super admin authentication designs. The logo keeps
              its proportions and fits smaller screens automatically.
            </small>
          </label>
          {(['headingFont', 'bodyFont'] as const).map((key) => (
            <label key={key}>
              {key === 'headingFont' ? 'Heading font' : 'Body font'}
              <select
                value={identity[key]}
                onChange={(event) =>
                  setIdentity({
                    ...identity,
                    [key]: event.target.value as typeof identity.headingFont,
                  })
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
        </div>
      </section>
      <section className="brand-editor-section">
        <h3 id="brand-editor-palette" tabIndex={-1}>
          Brand colours
        </h3>
        <p>Use the picker or enter a six-digit hex value.</p>
        <div className="brand-editor-grid">
          {Object.entries(palette).map(([key, value]) => (
            <div className="brand-colour-field" key={key}>
              <label htmlFor={`brand-hex-${key}`}>{colourLabels[key]}</label>
              <div>
                <input
                  type="color"
                  aria-label={colourLabels[key]}
                  value={
                    /^#[0-9a-f]{6}$/i.test(value)
                      ? value
                      : brand.palette[key as keyof typeof palette]
                  }
                  onChange={(event) => setPalette({ ...palette, [key]: event.target.value })}
                />
                <input
                  id={`brand-hex-${key}`}
                  aria-label={`${colourLabels[key]} hex`}
                  value={value}
                  maxLength={7}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setPalette({ ...palette, [key]: event.target.value })}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="span-2 form-guidance">
          Primary text must contrast with the primary colour at 4.5:1 or better. The page surface
          must contrast with dark body text at 4.5:1. QR template colours stay with the selected
          design.
        </p>
      </section>
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="form-error brand-form-error">
          {error}
        </p>
      )}
      <div className="brand-editor-save">
        <p>Changes apply after saving. Existing printed artwork stays as it was downloaded.</p>
        <button disabled={mutate.isPending}>Save brand settings</button>
      </div>
    </form>
  );
}

function BrandAssetForm({ brand, kind }: { brand: BrandSettings; kind: BrandAssetKind }) {
  const { propertyId, mutate, setPreparing } = useWorkspace();
  const [file, setFile] = useState<File | null>(null),
    [error, setError] = useState(''),
    [reading, setReading] = useState(false);
  const asset = brand.assets.find((value) => value.kind === kind),
    guide = BRAND_ASSET_GUIDE[kind];
  const preview = useRasterPreview(file);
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
    if (!file || reading || mutate.isPending) return;
    setReading(true);
    setPreparing(true);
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
      setPreparing(false);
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
    <figure aria-busy={preview.isFetching}>
      {preview.isPending ? (
        <LoadingSkeleton label="Loading QR preview…" />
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
