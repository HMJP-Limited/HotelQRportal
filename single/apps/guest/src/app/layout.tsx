import type { Metadata } from 'next';
import type { Viewport } from 'next';
import type { CSSProperties } from 'react';
import { cookies } from 'next/headers';
import { GuestPropertyContextSchema } from '@hotelqr/contracts';
import { textDirection } from '@hotelqr/contracts';
import type { GuestPropertyContext } from '@hotelqr/contracts';
import './globals.css';
import { WebVitalsReporter } from './web-vitals-reporter';
import { guestApi } from './lib/api';
import { PwaRegistrar } from './pwa-registrar';

export const metadata: Metadata = {
  title: 'Hotel QR Ordering',
  description: 'Scan. Order. Enjoy.',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, title: 'Hotel QR', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const sid = (await cookies()).get('sid')?.value;
  let context: GuestPropertyContext | null = null;
  if (sid) {
    try {
      const parsed = GuestPropertyContextSchema.safeParse(
        await guestApi<unknown>('/session/context', sid),
      );
      if (parsed.success) context = parsed.data;
    } catch {
      // An expired session is handled by the destination page; retain the safe default theme here.
    }
  }
  const style = context
    ? ({
        '--brand': context.branding.primaryColor,
        '--brand-dark': darken(context.branding.primaryColor),
        '--brand-foreground': context.branding.primaryForegroundColor,
        '--gold': context.branding.accentColor,
        '--surface': context.branding.surfaceColor,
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
