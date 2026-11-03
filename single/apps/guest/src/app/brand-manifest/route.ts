import { guestBrandContext } from '../lib/brand-context';

export async function GET() {
  const context = await guestBrandContext();
  const identity = context?.branding.brandKit;
  return Response.json(
    {
      id: '/',
      name: identity?.displayName ?? context?.propertyName ?? 'Hotel QR Ordering',
      short_name: (identity?.displayName ?? context?.propertyName ?? 'Hotel QR').slice(0, 32),
      description: identity?.tagline || 'Scan. Order. Enjoy.',
      start_url: '/menu',
      scope: '/',
      display: 'standalone',
      theme_color: context?.branding.primaryColor ?? '#155e45',
      background_color: context?.branding.surfaceColor ?? '#f3f1e9',
      icons: context?.branding.iconUrl
        ? [{ src: context.branding.iconUrl, sizes: 'any', type: 'image/png', purpose: 'any' }]
        : [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
        'Content-Type': 'application/manifest+json',
      },
    },
  );
}
