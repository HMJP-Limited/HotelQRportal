import type { Metadata } from 'next';
import type { Viewport } from 'next';
import './globals.css';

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
