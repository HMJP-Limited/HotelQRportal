import type { Metadata } from 'next';
import type { Viewport } from 'next';
import type { CSSProperties } from 'react';
import { cookies } from 'next/headers';
import { GUEST_DESIGNS, GuestDesignSchema, GuestPresentationSchema } from '@hotelqr/contracts';
import { textDirection } from '@hotelqr/contracts';
import type { GuestPropertyContext } from '@hotelqr/contracts';
import './globals.css';
import { WebVitalsReporter } from './web-vitals-reporter';
import { guestPropertyContext } from './lib/api';
import { guestBrandContext } from './lib/brand-context';
import { guestPublicBrandFor } from './lib/public-branding';
import { PwaRegistrar } from './pwa-registrar';
import './guest-designs.css';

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
  const presentation = context?.presentation ?? GuestPresentationSchema.parse({});
  const palette =
    presentation.colourMode === 'preset' ? GUEST_DESIGNS[presentation.design] : context?.branding;
  const style = palette
    ? ({
        '--brand': palette.primaryColor,
        '--brand-dark': darken(palette.primaryColor),
        '--brand-foreground': palette.primaryForegroundColor,
        '--gold': palette.accentColor,
        '--surface': palette.surfaceColor,
        '--guest-image-fit': presentation.imageFit,
        '--brand-heading-font':
          context?.branding.brandKit?.headingFont === 'inter'
            ? '"Brand Inter", system-ui, sans-serif'
            : context?.branding.brandKit?.headingFont
              ? '"Brand Cormorant Garamond", Georgia, serif'
              : undefined,
        '--brand-body-font':
          context?.branding.brandKit?.bodyFont === 'cormorant_garamond'
            ? '"Brand Cormorant Garamond", Georgia, serif'
            : context?.branding.brandKit?.bodyFont
              ? '"Brand Inter", system-ui, sans-serif'
              : undefined,
      } as CSSProperties)
    : undefined;
  return (
    <html
      lang={context?.locale ?? 'en'}
      dir={textDirection(context?.locale ?? 'en')}
      style={style}
      data-guest-design={context ? presentation.design : undefined}
      data-guest-density={presentation.density}
      data-guest-image-aspect={presentation.imageAspect}
    >
      <body>
        <PwaRegistrar />
        {context && preview.success ? (
          <aside className="guest-preview-banner" aria-label="Design preview">
            <span>Preview: {GUEST_DESIGNS[preview.data].name}</span>
            <a href="/designs">All 10 designs</a>
            <a href="/designs/hotel">Use hotel design</a>
          </aside>
        ) : null}
        {children}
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
