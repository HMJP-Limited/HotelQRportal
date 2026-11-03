import type { Metadata } from 'next';
import type { Viewport } from 'next';
import type { CSSProperties } from 'react';
import { textDirection } from '@hotelqr/contracts';
import './globals.css';
import { WebVitalsReporter } from './web-vitals-reporter';
import { guestBrandContext } from './lib/brand-context';
import { PwaRegistrar } from './pwa-registrar';

export async function generateMetadata(): Promise<Metadata> {
  const context = await guestBrandContext();
  const identity = context?.branding.brandKit;
  const title = identity?.displayName ?? context?.propertyName ?? 'Hotel QR Ordering';
  return {
    title,
    description: identity?.tagline || 'Scan. Order. Enjoy.',
    manifest: '/brand-manifest',
    appleWebApp: { capable: true, title, statusBarStyle: 'black-translucent' },
    ...(context?.branding.iconUrl
      ? { icons: { icon: context.branding.iconUrl, apple: context.branding.iconUrl } }
      : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const context = await guestBrandContext();
  const font = (value?: string) =>
    value === 'cormorant_garamond'
      ? '"Brand Cormorant Garamond", Georgia, serif'
      : value === 'inter'
        ? '"Brand Inter", Inter, system-ui, sans-serif'
        : undefined;
  const style = context
    ? ({
        '--brand': context.branding.primaryColor,
        '--brand-dark': darken(context.branding.primaryColor),
        '--brand-foreground': context.branding.primaryForegroundColor,
        '--gold': context.branding.accentColor,
        '--surface': context.branding.surfaceColor,
        '--brand-heading-font': font(context.branding.brandKit?.headingFont),
        '--brand-body-font': font(context.branding.brandKit?.bodyFont),
      } as CSSProperties)
    : undefined;
  return (
    <html lang={context?.locale ?? 'en'} dir={textDirection(context?.locale ?? 'en')} style={style}>
      <body>
        <PwaRegistrar />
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
