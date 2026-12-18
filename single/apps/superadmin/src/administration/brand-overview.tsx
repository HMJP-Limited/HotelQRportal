import { useState, type MouseEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  Check,
  Download,
  Globe2,
  Image,
  Layers3,
  Mail,
  MapPin,
  Palette,
  Phone,
  QrCode,
  RefreshCw,
  Type,
  Upload,
} from 'lucide-react';
import {
  BRAND_ASSET_GUIDE,
  BRAND_FONTS,
  type BrandAssetKind,
  type BrandSettings,
} from '@hotelqr/contracts';
import { AdminDialog } from './dialog.js';
import { BrandGuide } from './brand-guide.js';
import { staffConfigurationOrigin } from './configuration-data.js';
import type { OwnerSection } from './navigation-data.js';
const fontLicence = new URL(
  '../../../api/assets/qr/cormorant-garamond-license.txt',
  import.meta.url,
).href;
const fontFamily = (value: string) =>
  value === 'inter'
    ? "'Inter Variable', Inter, sans-serif"
    : "'Brand Kit Cormorant', Georgia, serif";
const colours: Record<string, string> = {
  primaryColor: 'Primary colour',
  primaryForegroundColor: 'Primary text',
  accentColor: 'Accent colour',
  surfaceColor: 'Page surface',
};
const categories = [
  ['all', 'All assets'],
  ['logos', 'Logos'],
  ['icons', 'Icons'],
  ['hero', 'Cover image'],
] as const;
const imagePath = (url: string) => {
  const parsed = new URL(url, location.origin);
  return parsed.pathname.startsWith('/api/v1/brand-assets/') ? parsed.pathname : url;
};
function website(value: string | null) {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function BrandOverview({
  brand,
  propertyId,
  staffOrigin,
  navigate,
  busy,
  refreshing,
  stale,
  refresh,
  downloading,
  downloadError,
  download,
  editor,
  assetEditor,
  qrPreview,
}: {
  brand: BrandSettings;
  propertyId: string;
  staffOrigin?: string;
  navigate?: (section: OwnerSection) => void;
  busy: boolean;
  refreshing: boolean;
  stale: boolean;
  refresh: () => void;
  downloading: boolean;
  downloadError: string;
  download: () => void;
  editor: (section: 'identity' | 'palette' | 'typography', label?: string) => ReactNode;
  assetEditor: (kind: BrandAssetKind) => ReactNode;
  qrPreview: (design: 'signature_evergreen' | 'ivory_editorial') => ReactNode;
}) {
  const [category, setCategory] = useState('all'),
    [guide, setGuide] = useState(false);
  const logo = brand.assets.find((a) => a.kind === 'logo'),
    origin = staffConfigurationOrigin(staffOrigin ?? ''),
    url = website(brand.identity.websiteUrl);
  const kinds = (Object.keys(BRAND_ASSET_GUIDE) as BrandAssetKind[]).filter(
    (kind) =>
      category === 'all' ||
      (category === 'logos' && ['logo', 'logo_dark'].includes(kind)) ||
      (category === 'icons' && ['icon', 'favicon'].includes(kind)) ||
      category === kind,
  );
  function link(section: OwnerSection, children: ReactNode) {
    const follow = (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        !navigate ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      navigate(section);
    };
    return (
      <a href={`/${section}?propertyId=${encodeURIComponent(propertyId)}`} onClick={follow}>
        {children}
      </a>
    );
  }
  return (
    <div className="brand-settings brand-studio">
      <div className="brand-toolbar">
        <span>
          <Layers3 aria-hidden="true" />
          One saved identity for this property
        </span>
        <div>
          <button
            type="button"
            className="brand-secondary"
            disabled={busy}
            onClick={() => setGuide(true)}
          >
            <BookOpen aria-hidden="true" />
            Usage guide
          </button>
          <button
            type="button"
            className="brand-refresh"
            aria-label="Refresh saved brand kit"
            disabled={busy || refreshing}
            onClick={refresh}
          >
            <RefreshCw aria-hidden="true" />
          </button>
          <button
            type="button"
            className="brand-download"
            disabled={busy || downloading}
            onClick={download}
          >
            <Download aria-hidden="true" />
            {downloading ? 'Preparing brand kit…' : 'Download brand kit (ZIP)'}
          </button>
        </div>
      </div>
      {downloadError && (
        <p className="brand-feedback is-error" role="alert">
          {downloadError}
        </p>
      )}
      {stale && (
        <p className="brand-feedback" role="alert">
          The saved brand kit could not refresh. The last loaded version is still shown. Try
          refreshing again.
        </p>
      )}
      <nav className="brand-section-tabs" aria-label="Brand kit sections">
        <a href="#brand-assets-heading">Asset library</a>
        <a href="#brand-colours-heading">Colours</a>
        <a href="#brand-type-heading">Typography</a>
        <a href="#brand-qr-heading">Print previews</a>
      </nav>
      <section className="brand-hero" aria-label="Saved brand identity">
        <div className="brand-hero-top">
          <div className="brand-hero-mark">
            {logo ? (
              <img src={imagePath(logo.url)} alt="Saved primary logo" />
            ) : (
              <Building2 aria-hidden="true" />
            )}
          </div>
          <div className="brand-hero-name">
            <span className="brand-eyebrow">HOTEL BRAND IDENTITY</span>
            <h2>{brand.identity.displayName}</h2>
            <p>{brand.identity.tagline || 'Add a tagline to complete your brand identity.'}</p>
          </div>
          {navigate ? (
            <button type="button" onClick={() => navigate('settings/hotel-information')}>
              Edit hotel information
            </button>
          ) : (
            editor('identity')
          )}
        </div>
        <div className="brand-contact-grid">
          {[
            [
              Globe2,
              'Website',
              url ? (
                <a href={url.href} target="_blank" rel="noopener noreferrer">
                  {url.hostname.replace(/^www\./, '')}
                  <ArrowUpRight aria-hidden="true" />
                </a>
              ) : (
                'Not set'
              ),
            ],
            [Mail, 'Business email', brand.identity.email || 'Not set'],
            [Phone, 'Business phone', brand.identity.phone || 'Not set'],
            [MapPin, 'Business address', brand.identity.address || 'Not set'],
          ].map(([Icon, title, value]) => {
            const ContactIcon = Icon as typeof Globe2;
            return (
              <div key={String(title)}>
                <ContactIcon aria-hidden="true" />
                <div>
                  <span>{title as string}</span>
                  <p>{value as ReactNode}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <div className="brand-snapshot" aria-label="Saved kit summary">
        <article>
          <Image aria-hidden="true" />
          <div>
            <span>Uploaded assets</span>
            <strong>
              {brand.assets.length}
              <small> / 5</small>
            </strong>
            <p>Add the assets your hotel uses.</p>
          </div>
        </article>
        <article>
          <Type aria-hidden="true" />
          <div>
            <span>Brand typography</span>
            <strong>{BRAND_FONTS[brand.identity.headingFont]}</strong>
            <p>Body: {BRAND_FONTS[brand.identity.bodyFont]}</p>
          </div>
        </article>
        <article>
          <Building2 aria-hidden="true" />
          <div>
            <span>Sign-in logo width</span>
            <strong>
              {brand.identity.authLogoWidth ?? 156}
              <small> px</small>
            </strong>
            <p>Fits smaller screens automatically.</p>
          </div>
        </article>
      </div>

      <section className="brand-section" aria-labelledby="brand-assets-heading">
        <header className="brand-section-heading">
          <div>
            <span className="brand-eyebrow">ASSET LIBRARY</span>
            <h2 id="brand-assets-heading">Logos & imagery</h2>
            <p>Upload once, then use your saved assets across the hotel experience.</p>
          </div>
          <span className="brand-file-types">PNG, JPEG or WebP · up to 5 MiB</span>
        </header>
        {brand.legacyLogoUrl && (
          <p className="brand-feedback">
            A linked logo exists in hotel settings. Upload the same logo here to embed it in printed
            QR artwork.
          </p>
        )}
        {!logo && (
          <p className="brand-asset-hint">
            <Upload aria-hidden="true" />
            Start with a primary logo for guest pages and printed QR cards. Other assets can be
            added as needed.
          </p>
        )}
        <div className="brand-asset-tabs" role="group" aria-label="Filter brand assets">
          {categories.map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="brand-asset-grid">
          {kinds.map((kind) => {
            const info = BRAND_ASSET_GUIDE[kind],
              asset = brand.assets.find((a) => a.kind === kind);
            return (
              <article className={`brand-asset-card is-${kind}`} key={kind}>
                <header>
                  <div>
                    <h3>{info.title}</h3>
                    <p>
                      {kind === 'logo'
                        ? 'For light backgrounds'
                        : kind === 'logo_dark'
                          ? 'For dark backgrounds'
                          : kind === 'icon'
                            ? 'A recognizable square mark'
                            : kind === 'favicon'
                              ? 'Your identity in browser tabs'
                              : 'A welcoming hotel photograph'}
                    </p>
                  </div>
                  <span className={`brand-asset-state ${asset ? 'is-saved' : ''}`}>
                    {asset ? (
                      <>
                        <Check aria-hidden="true" />
                        Uploaded
                      </>
                    ) : (
                      'Not uploaded'
                    )}
                  </span>
                </header>
                <div className={`brand-asset-preview ${kind === 'logo_dark' ? 'is-dark' : ''}`}>
                  {asset ? (
                    <img src={imagePath(asset.url)} alt={`Saved ${info.title.toLowerCase()}`} />
                  ) : (
                    <div className="brand-empty-asset">
                      <Image aria-hidden="true" />
                      <p>No image uploaded</p>
                    </div>
                  )}
                </div>
                <div className="brand-asset-meta">
                  <p>
                    Recommended: <strong>{info.size}</strong>
                  </p>
                  {asset ? (
                    <>
                      <p>
                        {asset.width} × {asset.height} px · {(asset.sizeBytes / 1024).toFixed(0)}{' '}
                        KiB
                      </p>
                      <p className="brand-file-name">{asset.fileName}</p>
                    </>
                  ) : (
                    <p>Still images up to 25 megapixels.</p>
                  )}
                </div>
                <details>
                  <summary>Asset requirements</summary>
                  <p>{info.advice}</p>
                  {asset &&
                    (kind === 'logo' || kind === 'logo_dark') &&
                    Math.max(asset.width, asset.height) < 1000 && (
                      <p>
                        This logo is small for print. A larger original will produce sharper cards.
                      </p>
                    )}
                </details>
                <div className="brand-asset-action">{assetEditor(kind)}</div>
              </article>
            );
          })}
        </div>
      </section>
      <div className="brand-style-grid">
        <section className="brand-section brand-colours" aria-labelledby="brand-colours-heading">
          <header className="brand-section-heading">
            <div>
              <span className="brand-eyebrow">COLOURS</span>
              <h2 id="brand-colours-heading">Saved colour palette</h2>
            </div>
            {editor('palette', 'Edit colours')}
          </header>
          <ul className="brand-swatches" aria-label="Saved brand colours">
            {Object.entries(brand.palette).map(([key, value]) => (
              <li key={key}>
                <span style={{ backgroundColor: value }} />
                <strong>{colours[key]}</strong>
                <code>{value}</code>
              </li>
            ))}
          </ul>
          <div
            className="brand-palette-sample"
            style={{
              backgroundColor: brand.palette.primaryColor,
              color: brand.palette.primaryForegroundColor,
            }}
          >
            <Palette aria-hidden="true" />
            <span>Primary colour & text pairing</span>
          </div>
          <p className="brand-section-note">
            Guest pages use your saved palette. QR card colours follow the selected card design.
          </p>
        </section>
        <section className="brand-section brand-typography" aria-labelledby="brand-type-heading">
          <header className="brand-section-heading">
            <div>
              <span className="brand-eyebrow">TYPOGRAPHY</span>
              <h2 id="brand-type-heading">Brand fonts</h2>
            </div>
            {editor('typography', 'Edit typography')}
          </header>
          <div className="brand-type-sample">
            <span>HEADINGS · {BRAND_FONTS[brand.identity.headingFont]}</span>
            <p
              className="brand-font-heading"
              style={{ fontFamily: fontFamily(brand.identity.headingFont) }}
            >
              {brand.identity.displayName}
            </p>
          </div>
          <div className="brand-type-sample">
            <span>BODY · {BRAND_FONTS[brand.identity.bodyFont]}</span>
            <p
              className="brand-font-body"
              style={{ fontFamily: fontFamily(brand.identity.bodyFont) }}
            >
              {brand.identity.tagline || 'A comfortable stay, thoughtfully presented.'}
            </p>
          </div>
          <p className="brand-section-note">
            Font files and licences are included in the ZIP.{' '}
            <a href={fontLicence} target="_blank" rel="noopener noreferrer">
              Cormorant Garamond licence
            </a>
          </p>
        </section>
      </div>
      <section className="brand-section" aria-labelledby="brand-qr-heading">
        <header className="brand-section-heading">
          <div>
            <span className="brand-eyebrow">PRINT & SHARE</span>
            <h2 id="brand-qr-heading">Saved logo on QR designs</h2>
            <p>Samples use saved branding. Download fresh artwork after a branding change.</p>
          </div>
          {origin && (
            <a className="brand-print-link" href={`${origin}/management/qr-cards`}>
              <QrCode aria-hidden="true" />
              Print QR cards
              <ArrowUpRight aria-hidden="true" />
            </a>
          )}
        </header>
        <div className="brand-qr-previews">
          {qrPreview('signature_evergreen')}
          {qrPreview('ivory_editorial')}
        </div>
        <div className="brand-print-note">
          <span>Already printed QR links remain valid. Printing opens in the Staff Portal.</span>
          {link(
            'settings/qr-designs',
            <>
              QR card designs
              <ArrowRight aria-hidden="true" />
            </>,
          )}
        </div>
      </section>
      <footer className="brand-archive-note">
        <Download aria-hidden="true" />
        <p>
          The brand ZIP includes uploaded assets, identity and colour settings, CSS variables,
          licensed fonts and an offline brand guide. Keep your original design masters separately.
        </p>
      </footer>
      {guide && (
        <AdminDialog title="Brand & print guide" drawer close={() => setGuide(false)}>
          <div className="brand-dialog-scroll">
            <p className="brand-guide-intro">
              Use these guidelines when preparing files, sharing your kit and printing guest QR
              cards.
            </p>
            <BrandGuide />
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
