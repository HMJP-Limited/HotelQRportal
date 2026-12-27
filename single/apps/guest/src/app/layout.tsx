import type { Metadata } from 'next';
import type { Viewport } from 'next';
import type { CSSProperties } from 'react';
import { cookies } from 'next/headers';
import { GUEST_DESIGNS, GuestDesignSchema, GuestPresentationSchema } from '@hotelqr/contracts';
import { textDirection } from '@hotelqr/contracts';
import type { GuestPropertyContext } from '@hotelqr/contracts';
import '@fontsource-variable/inter/index.css';
import './globals.css';
import { WebVitalsReporter } from './web-vitals-reporter';
import { guestPropertyContext } from './lib/api';
import { guestBrandContext } from './lib/brand-context';
import { guestPublicBrandFor, guestPublicAppearance } from './lib/public-branding';
import { GuestOrderSounds } from './components/guest-order-sounds';
import { PwaRegistrar } from './pwa-registrar';
import './guest-designs.css';
import './guest-entry.css';
import './guest-menu.css';
import './guest-item.css';
import './guest-cart.css';
import './guest-checkout.css';
import './guest-actions.css';

export async function generateMetadata(): Promise<Metadata> {
  const context = await guestBrandContext();
  const publicBrand = await guestPublicBrandFor(context);
  const identity = context?.branding.brandKit;
  const title =
    identity?.displayName ?? context?.propertyName ?? publicBrand?.hotelName ?? 'Hotel QR Ordering';
  const icon =
    publicBrand?.faviconUrl ??
    context?.branding.faviconUrl ??
    publicBrand?.iconUrl ??
    context?.branding.iconUrl;
  const apple = publicBrand?.iconUrl ?? context?.branding.iconUrl ?? icon;
  return {
    title,
    description: identity?.tagline || 'Scan. Order. Enjoy.',
    manifest: '/brand-manifest',
    appleWebApp: { capable: true, title, statusBarStyle: 'black-translucent' },
    ...(icon ? { icons: { icon, apple: apple ?? icon } } : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const sid = cookieStore.get('sid')?.value;
  const preview = GuestDesignSchema.safeParse(cookieStore.get('hotelqr-design-preview')?.value);
  let context: GuestPropertyContext | null = null;
  if (sid) {
    try {
      context = await guestPropertyContext(sid);
    } catch {
      // An expired session is handled by the destination page; retain the safe default theme here.
    }
  }
  const appearance = context ? null : await guestPublicAppearance();
  let presentation =
    context?.presentation ??
    GuestPresentationSchema.parse({
      design: appearance?.design,
      colourMode: appearance?.colourMode,
      density: appearance?.density,
    });
  if (preview.success)
    presentation = { ...presentation, design: preview.data, colourMode: 'preset' };
  const headingFont = context?.branding.brandKit?.headingFont ?? appearance?.headingFont;
  const bodyFont = context?.branding.brandKit?.bodyFont ?? appearance?.bodyFont;
  const palette =
    presentation.colourMode === 'preset'
      ? GUEST_DESIGNS[presentation.design]
      : (context?.branding ?? appearance?.palette);
  const style = palette
    ? ({
        '--brand': palette.primaryColor,
        '--brand-dark': darken(palette.primaryColor),
        '--brand-foreground': palette.primaryForegroundColor,
        '--gold': palette.accentColor,
        '--surface': palette.surfaceColor,
        '--guest-image-fit': presentation.imageFit,
        '--brand-heading-font':
          headingFont === 'inter'
            ? '"Inter Variable", system-ui, sans-serif'
            : headingFont
              ? '"Brand Cormorant Garamond", Georgia, serif'
              : undefined,
        '--brand-body-font':
          bodyFont === 'cormorant_garamond'
            ? '"Brand Cormorant Garamond", Georgia, serif'
            : bodyFont
              ? '"Inter Variable", system-ui, sans-serif'
              : undefined,
      } as CSSProperties)
    : undefined;
  return (
    <html
      lang={context?.locale ?? appearance?.locale ?? 'en'}
      dir={textDirection(context?.locale ?? appearance?.locale ?? 'en')}
      style={style}
      data-guest-design={presentation.design}
      data-guest-density={presentation.density}
      data-guest-image-aspect={presentation.imageAspect}
    >
      <body>
        <PwaRegistrar />
        {(context || appearance) && preview.success ? (
          <aside className="guest-preview-banner" aria-label="Design preview">
            <span>Preview: {GUEST_DESIGNS[preview.data].name}</span>
            <a href="/designs">All 10 designs</a>
            <a href="/designs/hotel">Use hotel design</a>
          </aside>
        ) : null}
        <GuestOrderSounds language={context?.locale ?? appearance?.locale ?? 'en'}>
          {children}
        </GuestOrderSounds>
        <WebVitalsReporter />
      </body>
    </html>
  );
}

function darken(hex: string) {
  const channels = [1, 3, 5].map((offset) =>
    Math.round(Number.parseInt(hex.slice(offset, offset + 2), 16) * 0.78),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
